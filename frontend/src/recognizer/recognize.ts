/** Identify the card in a photo, entirely on the device.
 *
 * Detect and straighten the card, fingerprint it, find the nearest cards, read
 * the collector number, then apply the same caution as the server's verdict
 * layer: a result is "exact" only when the picture match is strong, it is (close
 * to) the best picture match, and the number printed on the card agrees with it.
 */

import {
  CARD_HEIGHT, CARD_WIDTH, centreCropToCard, detectCardQuad, rectify, rotate180, type RgbaImage,
} from "@/recognizer/detect";
import type { Embedder } from "@/recognizer/embedder";
import type { Quad } from "@/recognizer/geometry";
import { interpretLines, type OcrObservation } from "@/recognizer/numberText";
import type { TextReader } from "@/recognizer/ocr";
import { cropFraction } from "@/recognizer/resample";
import { scoreAll, topK, type IndexManifest, type IndexedCard } from "@/recognizer/search";

/** Same limits as `app/recognize/verdict.py`. */
export const MIN_VISUAL_FOR_EXACT = 0.85;
export const VISUAL_CONFLICT_MARGIN = 0.1;
/** Two printings this close on the picture cannot be told apart by it. */
const TIE_MARGIN = 0.02;
/** An upright picture match this strong is not re-checked upside down. */
const UPRIGHT_IS_CLEAR = 0.9;
const WEIGHT_FULL = 0.4 / 0.7;
const WEIGHT_ART = 0.3 / 0.7;
const POOL = 60;
const BOTTOM_STRIP: readonly [number, number, number, number] = [0.0, 0.9, 1.0, 1.0];

export type IdentityStatus = "exact" | "needs_confirmation" | "ambiguous" | "not_identified";

export interface Candidate {
  card: IndexedCard;
  /** Picture similarity in [0, 1], independent of any text read. */
  visual: number;
  numberAgrees: boolean;
}

export interface Recognition {
  status: IdentityStatus;
  match: Candidate | null;
  alternates: Candidate[];
  reasons: string[];
  ocr: OcrObservation | null;
  quad: Quad | null;
}

export interface CardIndex {
  manifest: IndexManifest;
  cards: IndexedCard[];
  full: Float32Array;
  art: Float32Array;
}

/** Normalise a collector number for comparison: upper case, no leading zeros. */
export function numberKey(value: string): string {
  const text = value.trim().toUpperCase();
  return /^\d+$/.test(text) ? String(parseInt(text, 10)) : text;
}

function agrees(card: IndexedCard, ocr: OcrObservation | null): boolean {
  if (!ocr?.number || numberKey(card.number) !== ocr.number) return false;
  return !(ocr.total && card.total && ocr.total !== card.total);
}

/**
 * Decide what may be shown as an exact identity. Pure, so it is unit-tested.
 *
 * @param ranked Candidates, best picture match first.
 * @param ocr What was read from the bottom strip, if anything.
 */
export function decide(ranked: Candidate[], ocr: OcrObservation | null): Omit<Recognition, "ocr" | "quad"> {
  if (!ranked.length || ranked[0].visual < 0.5) {
    return { status: "not_identified", match: null, alternates: [], reasons: [] };
  }
  const best = ranked[0];
  // A card whose printed number was read and whose picture is nearly as close as the best.
  const byNumber = ranked.filter((c) => c.numberAgrees && c.visual >= best.visual - VISUAL_CONFLICT_MARGIN);
  const pick = byNumber[0] ?? best;
  const others = ranked.filter((c) => c !== pick).slice(0, 5);
  const reasons: string[] = [];

  if (byNumber.length > 1 && byNumber[0].visual - byNumber[1].visual < TIE_MARGIN) {
    reasons.push("Several printings share this artwork and number and could not be told apart.");
    return { status: "ambiguous", match: pick, alternates: others, reasons };
  }
  if (pick.numberAgrees && pick.visual >= MIN_VISUAL_FOR_EXACT) {
    return { status: "exact", match: pick, alternates: others, reasons };
  }
  if (!ocr?.number) reasons.push("The collector number could not be read.");
  else if (!pick.numberAgrees) reasons.push("The collector number read from the card does not match.");
  if (pick.visual < MIN_VISUAL_FOR_EXACT) reasons.push("The artwork match is too weak to rely on.");
  const twin = others.find((c) => c.card.name === pick.card.name && pick.visual - c.visual < TIE_MARGIN);
  if (twin && !pick.numberAgrees) {
    reasons.unshift("Several printings share this artwork and could not be told apart.");
    return { status: "ambiguous", match: pick, alternates: others, reasons };
  }
  return { status: "needs_confirmation", match: pick, alternates: others, reasons };
}

export class Recognizer {
  private byNumber = new Map<string, number[]>();

  constructor(
    private readonly index: CardIndex,
    private readonly embedder: Embedder,
    private readonly reader: TextReader | null,
  ) {
    index.cards.forEach((card, row) => {
      const key = numberKey(card.number);
      const rows = this.byNumber.get(key);
      if (rows) rows.push(row);
      else this.byNumber.set(key, [row]);
    });
  }

  /** Identify the card in an RGBA photo. */
  async identify(image: RgbaImage): Promise<Recognition> {
    const quad = await detectCardQuad(image);
    const upright = quad ? await rectify(image, quad) : await centreCropToCard(image);
    return { ...(await this.identifyCard(upright)), quad };
  }

  /** Identify an already straightened card (interleaved RGB at the canonical size). */
  async identifyCard(upright: Uint8Array): Promise<Omit<Recognition, "quad">> {
    const { manifest, full } = this.index;
    // A straightened card is either upright or upside down. A strong upright match
    // settles it; only a weak one is worth the cost of trying the other way round.
    let card = upright;
    const fullPrint = await this.embedder.embedRgb(card, CARD_WIDTH, CARD_HEIGHT);
    let scores = scoreAll(full, manifest.dim, fullPrint);
    let flippedPrint: Float32Array | null = null;
    if (topK(scores, 1)[0].score < UPRIGHT_IS_CLEAR) {
      const flipped = rotate180(upright);
      flippedPrint = await this.embedder.embedRgb(flipped, CARD_WIDTH, CARD_HEIGHT);
      const flippedScores = scoreAll(full, manifest.dim, flippedPrint);
      if (topK(flippedScores, 1)[0].score > topK(scores, 1)[0].score) {
        card = flipped;
        scores = flippedScores;
      }
    }
    const artwork = cropFraction(card, CARD_WIDTH, CARD_HEIGHT, manifest.artwork_box);
    const prints = { art: await this.embedder.embedRgb(artwork.data, artwork.width, artwork.height) };

    let ocr: OcrObservation | null = null;
    if (this.reader) {
      const strip = cropFraction(card, CARD_WIDTH, CARD_HEIGHT, BOTTOM_STRIP);
      ocr = interpretLines(await this.reader.read(strip.data, strip.width, strip.height));
    }

    // Pool: the nearest pictures, plus every card carrying the number that was read.
    const rows = new Set(topK(scores, POOL).map((m) => m.row));
    if (ocr?.number) for (const row of this.byNumber.get(ocr.number) ?? []) rows.add(row);
    const ranked: Candidate[] = [...rows]
      .map((row) => {
        const entry = this.index.cards[row];
        return {
          card: entry,
          visual: WEIGHT_FULL * scores[row] + WEIGHT_ART * this.dot(this.index.art, row, prints.art),
          numberAgrees: agrees(entry, ocr),
        };
      })
      .sort((a, b) => b.visual - a.visual);
    return { ...decide(ranked, ocr), ocr };
  }

  private dot(matrix: Float32Array, row: number, vector: Float32Array): number {
    const dim = this.index.manifest.dim;
    let sum = 0;
    for (let k = 0, base = row * dim; k < dim; k++) sum += matrix[base + k] * vector[k];
    return sum;
  }
}
