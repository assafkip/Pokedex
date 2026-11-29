/** Loads the card data once and identifies photos on the device. */

import type { CandidateOut } from "@/lib/api";
import type { BatchCard, BatchResponse, Identified, Identity } from "@/lib/app";
import { setCatalogue } from "@/local/backend";
import type { Candidate, Recognition, Recognizer } from "@/recognizer/recognize";
import type { DataFile, IndexManifest, LanguagePack } from "@/recognizer/search";

/** Where the card data is downloaded from. Override at build time with VITE_DATA_URL. */
export const DATA_URL: string = ((import.meta.env.VITE_DATA_URL as string | undefined) ?? "./data/").replace(/\/?$/, "/");
// Absolute, because the runtime otherwise resolves it against its own script folder.
const ortPath = () => new URL("ort/", document.baseURI).href;
const CACHE = "card-data-v2";
const MANIFEST_KEY = "app.dataManifest";
const PACKS_KEY = "app.languagePacks";

export interface Progress {
  /** File being fetched. */
  file: string;
  /** Bytes received so far across all files. */
  loaded: number;
  /** Total bytes to fetch. */
  total: number;
}

export interface DataUpdate {
  manifest: IndexManifest;
  /** Bytes that would have to be downloaded (only files that changed). */
  bytes: number;
}

let engine: Recognizer | null = null;
let manifest: IndexManifest | null = null;
let loading: Promise<void> | null = null;

/** Card data shipped inside the app (same origin) needs no download prompt. */
export const dataBundled = !/^https?:\/\//.test(DATA_URL);

export const engineReady = () => engine !== null;
export const dataInfo = () => manifest;

/** Languages the person switched on, beyond the English base. */
export function enabledPacks(): string[] {
  try {
    const stored = JSON.parse(localStorage.getItem(PACKS_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((v) => typeof v === "string") : [];
  } catch {
    return [];
  }
}

/** Every file the device should hold: the base data plus the enabled packs. */
function wantedFiles(info: IndexManifest, packs: string[] = enabledPacks()): DataFile[] {
  const extra = (info.packs ?? []).filter((p) => packs.includes(p.lang)).flatMap((p) => p.files);
  return [...info.files, ...extra];
}

/** A file's address, versioned by its hash so a changed file is a different cache entry. */
const keyOf = (file: { name: string; sha256: string }) => `${DATA_URL}${file.name}?v=${file.sha256.slice(0, 16)}`;

function storedManifest(): IndexManifest | null {
  try {
    const text = localStorage.getItem(MANIFEST_KEY);
    return text ? (JSON.parse(text) as IndexManifest) : null;
  } catch {
    return null;
  }
}

async function remoteManifest(): Promise<IndexManifest> {
  const response = await fetch(`${DATA_URL}manifest.json`, { cache: "no-store" });
  if (!response.ok) throw new Error(`Could not reach the card data (HTTP ${response.status}).`);
  return (await response.json()) as IndexManifest;
}

async function missing(info: IndexManifest, packs?: string[]): Promise<DataFile[]> {
  if (dataBundled) return [];
  const cache = await caches.open(CACHE).catch(() => null);
  const absent = [];
  for (const file of wantedFiles(info, packs)) if (!(await cache?.match(keyOf(file)))) absent.push(file);
  return absent;
}

/** True when a complete set of card data is already stored on the device. */
export async function dataDownloaded(): Promise<boolean> {
  const info = storedManifest();
  return info !== null && (await missing(info)).length === 0;
}

/** What a first download would fetch, for the size shown before asking. */
export async function downloadSize(): Promise<number> {
  return (await remoteManifest()).files.reduce((sum, f) => sum + f.bytes, 0);
}

export interface PackChoice extends LanguagePack {
  enabled: boolean;
  /** Bytes a first download of this pack fetches. */
  bytes: number;
}

/** The language packs on offer, with which are switched on. */
export function languagePacks(): PackChoice[] {
  const on = enabledPacks();
  return (manifest?.packs ?? []).map((p) => ({
    ...p, enabled: on.includes(p.lang), bytes: p.files.reduce((sum, f) => sum + f.bytes, 0),
  }));
}

/**
 * Switch a language pack on (downloading it) or off (removing it from the device).
 * The page must be reloaded afterwards so the recogniser starts with the new set.
 */
export async function setLanguagePack(lang: string, on: boolean, onProgress?: (p: Progress) => void): Promise<void> {
  const info = manifest ?? storedManifest() ?? (await remoteManifest());
  const next = enabledPacks().filter((l) => l !== lang);
  if (on) next.push(lang);
  if (dataBundled) {
    localStorage.setItem(PACKS_KEY, JSON.stringify(next));
    return;
  }
  await downloadData(info, onProgress, next);
}

/**
 * Is newer card data published? Returns what an update would download, or null
 * when the device is up to date, offline, or the data is bundled in the app.
 */
export async function checkForUpdate(): Promise<DataUpdate | null> {
  if (dataBundled) return null;
  const current = storedManifest();
  try {
    const remote = await remoteManifest();
    if (current && remote.built_at === current.built_at) return null;
    const bytes = (await missing(remote)).reduce((sum, f) => sum + f.bytes, 0);
    return { manifest: remote, bytes };
  } catch {
    return null;
  }
}

async function fetchFile(file: DataFile, onBytes: (n: number) => void): Promise<ArrayBuffer> {
  const key = keyOf(file);
  // Data shipped inside the app is read in place; copying it into the cache would store it twice.
  const cache = dataBundled ? null : await caches.open(CACHE).catch(() => null);
  const hit = await cache?.match(key);
  if (hit) return hit.arrayBuffer();
  const response = await fetch(key);
  if (!response.ok || !response.body) throw new Error(`Could not download ${file.name} (HTTP ${response.status}).`);
  const reader = response.body.getReader();
  const bytes = new Uint8Array(file.bytes);
  let offset = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (offset + value.byteLength > bytes.byteLength) throw new Error(`${file.name} is larger than its manifest entry.`);
    bytes.set(value, offset);
    offset += value.byteLength;
    onBytes(value.byteLength);
  }
  if (offset !== file.bytes) throw new Error(`${file.name} arrived incomplete.`);
  await cache?.put(key, new Response(bytes, { headers: { "Content-Length": String(offset) } })).catch(() => undefined);
  return bytes.buffer;
}

/** Download the files of a manifest that are not on the device yet, then make it current. */
export async function downloadData(
  info: IndexManifest,
  onProgress?: (p: Progress) => void,
  packs: string[] = enabledPacks(),
): Promise<void> {
  const todo = await missing(info, packs);
  const total = todo.reduce((sum, f) => sum + f.bytes, 0);
  let loaded = 0;
  for (const file of todo) {
    await fetchFile(file, (n) => {
      loaded += n;
      onProgress?.({ file: file.name, loaded, total });
    });
  }
  localStorage.setItem(MANIFEST_KEY, JSON.stringify(info));
  localStorage.setItem(PACKS_KEY, JSON.stringify(packs));
  // Drop files that belong to older data or to packs that were switched off.
  const cache = await caches.open(CACHE).catch(() => null);
  const keep = new Set(wantedFiles(info, packs).map((f) => new URL(keyOf(f), document.baseURI).href));
  for (const request of (await cache?.keys()) ?? []) if (!keep.has(request.url)) await cache?.delete(request);
}

/** Load the card data (downloading it first if needed) and start the recogniser. */
export function loadEngine(onProgress?: (p: Progress) => void): Promise<void> {
  if (engine) return Promise.resolve();
  if (!loading) {
    loading = (async () => {
      let info = dataBundled ? await remoteManifest() : storedManifest();
      if (dataBundled) {
        // Nothing to download or remember: the files are part of the app.
      } else if (!info || (await missing(info)).length > 0) {
        info = await remoteManifest();
        await downloadData(info, onProgress);
      }
      if (!info) throw new Error("The card data could not be loaded.");
      const byName = new Map(wantedFiles(info).map((f) => [f.name, f]));
      const get = async (name: string) => {
        const file = byName.get(name);
        if (!file) throw new Error(`The card data is missing ${name}.`);
        return fetchFile(file, () => undefined);
      };
      const text = async (name: string) => JSON.parse(new TextDecoder().decode(await get(name)));
      const [{ decodeCards, decodeFloat16 }, { Embedder }, { TextReader }, { Recognizer: Engine }] = await Promise.all([
        import("@/recognizer/search"), import("@/recognizer/embedder"), import("@/recognizer/ocr"),
        import("@/recognizer/recognize"),
      ]);
      // The English base, then each enabled language pack appended in the same row order.
      const sources = ["", ...(info.packs ?? []).filter((p) => enabledPacks().includes(p.lang)).map((p) => `packs/${p.lang}/`)];
      const cards = [];
      const fullParts: Float32Array[] = [];
      const artParts: Uint16Array[] = [];
      for (const prefix of sources) {
        cards.push(...decodeCards(await text(`${prefix}cards.json`)));
        fullParts.push(decodeFloat16(await get(`${prefix}emb_full.f16`)));
        artParts.push(new Uint16Array(await get(`${prefix}emb_art.f16`)));
      }
      const join = <T extends Float32Array | Uint16Array>(parts: T[], make: (n: number) => T): T => {
        if (parts.length === 1) return parts[0];
        const out = make(parts.reduce((n, p) => n + p.length, 0));
        let offset = 0;
        for (const part of parts) {
          out.set(part, offset);
          offset += part.length;
        }
        return out;
      };
      const index = {
        manifest: info, cards,
        full: join(fullParts, (n) => new Float32Array(n)),
        art: join(artParts, (n) => new Uint16Array(n)),
      };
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

const LANGUAGE_NAMES: Record<string, string> = { ja: "Japanese", "zh-tw": "Traditional Chinese", "zh-cn": "Simplified Chinese" };

function candidate(c: Candidate): CandidateOut {
  // Non-English prints say so wherever the set name is shown.
  const language = LANGUAGE_NAMES[c.card.lang];
  const setName = language ? `${c.card.set_name} · ${language}` : c.card.set_name;
  return {
    card_id: c.card.id, name: c.card.name, set: { id: c.card.set_id, name: setName, code: null },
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
