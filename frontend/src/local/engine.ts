/** Loads the card data once and identifies photos on the device. */

import type { CandidateOut } from "@/lib/api";
import type { BatchCard, BatchResponse, Identified, Identity } from "@/lib/app";
import { setCatalogue } from "@/local/backend";
import type { Candidate, Recognition, Recognizer } from "@/recognizer/recognize";
import type { IndexManifest } from "@/recognizer/search";

/** Where the card data is downloaded from. Override at build time with VITE_DATA_URL. */
export const DATA_URL: string = ((import.meta.env.VITE_DATA_URL as string | undefined) ?? "./data/").replace(/\/?$/, "/");
// Absolute, because the runtime otherwise resolves it against its own script folder.
const ortPath = () => new URL("ort/", document.baseURI).href;
const CACHE = "card-data-v1";
const FILES = [
  "manifest.json", "cards.json", "emb_full.f16", "emb_art.f16", "model.onnx",
  "ocr_det.onnx", "ocr_rec.onnx", "ocr_keys.json",
] as const;

export interface Progress {
  /** File being fetched. */
  file: string;
  /** Bytes received so far across all files. */
  loaded: number;
  /** Total bytes, when the server reports sizes. */
  total: number | null;
}

let engine: Recognizer | null = null;
let manifest: IndexManifest | null = null;
let loading: Promise<void> | null = null;

/** Card data shipped inside the app (same origin) needs no download prompt. */
export const dataBundled = !/^https?:\/\//.test(DATA_URL);

export const engineReady = () => engine !== null;
export const dataInfo = () => manifest;

/** True when every data file is already stored on the device. */
export async function dataDownloaded(): Promise<boolean> {
  try {
    const cache = await caches.open(CACHE);
    for (const file of FILES) if (!(await cache.match(DATA_URL + file))) return false;
    return true;
  } catch {
    return false;
  }
}

async function fetchFile(file: string, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const url = DATA_URL + file;
  const cache = await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(url);
  if (hit) {
    const bytes = await hit.arrayBuffer();
    onBytes(bytes.byteLength);
    return bytes;
  }
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`Could not download ${file} (HTTP ${response.status}).`);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    onBytes(value.byteLength);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  await cache?.put(url, new Response(bytes, { headers: { "Content-Length": String(size) } })).catch(() => undefined);
  return bytes.buffer;
}

/** Download (or load from device storage) the card data and start the recogniser. */
export function loadEngine(onProgress?: (p: Progress) => void): Promise<void> {
  if (engine) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      let loaded = 0;
      let total: number | null = null;
      try {
        const sizes = await Promise.all(
          FILES.map(async (f) => Number((await fetch(DATA_URL + f, { method: "HEAD" })).headers.get("content-length") ?? NaN)),
        );
        if (sizes.every(Number.isFinite)) total = sizes.reduce((a, b) => a + b, 0);
      } catch {
        total = null;
      }
      const get = async (file: string) =>
        fetchFile(file, (n) => {
          loaded += n;
          onProgress?.({ file, loaded, total });
        });
      const text = async (file: string) => JSON.parse(new TextDecoder().decode(await get(file)));
      const info = (await text("manifest.json")) as IndexManifest;
      const [{ decodeCards, decodeFloat16 }, { Embedder }, { TextReader }, { Recognizer: Engine }] = await Promise.all([
        import("@/recognizer/search"), import("@/recognizer/embedder"), import("@/recognizer/ocr"),
        import("@/recognizer/recognize"),
      ]);
      const cards = decodeCards(await text("cards.json"));
      const index = { manifest: info, cards, full: decodeFloat16(await get("emb_full.f16")), art: decodeFloat16(await get("emb_art.f16")) };
      const embedder = await Embedder.load(await get("model.onnx"), info, ortPath());
      const reader = await TextReader.load(await get("ocr_det.onnx"), await get("ocr_rec.onnx"), await text("ocr_keys.json"));
      setCatalogue(cards);
      manifest = info;
      engine = new Engine(index, embedder, reader);
    })().catch((error) => {
      loading = null;
      throw error;
    });
  }
  return loading;
}

function candidate(c: Candidate): CandidateOut {
  return {
    card_id: c.card.id, name: c.card.name, set: { id: c.card.set_id, name: c.card.set_name, code: null },
    number: c.card.total ? `${c.card.number}/${c.card.total}` : c.card.number, rarity: c.card.rarity,
    image_url: c.card.image, confidence: Math.round(c.visual * 1000) / 1000, signals: { visual: c.visual },
  };
}

const STATUS = { exact: "confident", needs_confirmation: "uncertain", ambiguous: "ambiguous", not_identified: "no_match" } as const;

/** Convert a recognition into the shape the screens already understand. */
export function toIdentified(out: Omit<Recognition, "quad">): Identified {
  const followUps: string[] = [];
  if (out.status === "ambiguous") followUps.push("Choose the printing, or take a close-up of the collector number.");
  else if (out.status === "needs_confirmation") followUps.push("Confirm the card, or take a close-up of the collector number.");
  else if (out.status === "not_identified") followUps.push("No match. Retake with less glare, or search for the card manually.");
  const identity: Identity = { status: out.status, reasons: out.reasons, follow_ups: followUps, variant: null };
  return {
    status: STATUS[out.status],
    match: out.match ? { ...candidate(out.match), variants: [] } : null,
    alternates: out.alternates.map(candidate),
    ocr: out.ocr && { number: out.ocr.number, number_total: out.ocr.total, set_code: out.ocr.setCode, confidence: out.ocr.confidence },
    name: null,
    identity,
  };
}

async function pixels(blob: Blob, maxSide: number): Promise<ImageData> {
  const bitmap = await createImageBitmap(blob);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("This device cannot read image pixels.");
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  return context.getImageData(0, 0, width, height);
}

/** Identify the card in a photo file or camera frame. */
export async function identifyBlob(blob: Blob): Promise<Identified> {
  await loadEngine();
  // Detection and straightening need no more than this; bigger only costs time and memory.
  return toIdentified(await engine!.identify(await pixels(blob, 1600)));
}

/** A pocket whose position was only estimated and that shows no convincing card. */
const EMPTY_POCKET: Identified = {
  status: "no_match", match: null, alternates: [], ocr: null, name: null,
  identity: {
    status: "not_identified",
    reasons: ["This pocket looks empty, or its card could not be seen."],
    follow_ups: ["If the pocket holds a card, rescan that card on its own."],
    variant: null,
  },
};

/** Detect and identify up to nine cards in one photo. One failed card never fails the batch. */
export async function identifyBatchBlob(blob: Blob, mode: "multi" | "binder"): Promise<BatchResponse> {
  await loadEngine();
  const [{ detectCardQuads }, { rectify }, { MIN_VISUAL_FOR_EXACT }] = await Promise.all([
    import("@/recognizer/detectMulti"), import("@/recognizer/detect"), import("@/recognizer/recognize"),
  ]);
  // Nine cards share the photo, so keep more pixels than a single card needs.
  const image = await pixels(blob, 3200);
  const found = await detectCardQuads(image, mode === "binder");
  const cards: BatchCard[] = [];
  for (const [index, item] of found.entries()) {
    const box = item.quad.map(([x, y]) => [
      Math.round((x / image.width) * 1e4) / 1e4, Math.round((y / image.height) * 1e4) / 1e4,
    ]) as [number, number][];
    const entry: BatchCard = { slot: index + 1, box, inferred: item.inferred };
    try {
      const out = await engine!.identifyCard(await rectify(image, item.quad));
      const weak = !out.match || out.match.visual < MIN_VISUAL_FOR_EXACT;
      entry.result = item.inferred && weak ? EMPTY_POCKET : toIdentified(out);
    } catch (cause) {
      entry.error = `Identification failed: ${cause instanceof Error ? cause.name : "error"}`;
    }
    cards.push(entry);
  }
  const groups = new Map<string, number[]>();
  for (const card of cards) {
    const id = card.result?.match?.card_id;
    if (id) groups.set(id, [...(groups.get(id) ?? []), card.slot]);
  }
  return {
    mode, detected: cards.length, expected: mode === "binder" ? 9 : null,
    complete: mode === "binder" ? cards.length === 9 : null, cards,
    duplicates: [...groups.entries()].filter(([, slots]) => slots.length > 1).map(([card_id, slots]) => ({ card_id, slots })),
    note: cards.length ? null : "No cards detected. Use a plain contrasting background and avoid glare.",
  };
}
