/** Interpreting text read from a card's bottom strip. Mirrors `app/signals/ocr.py`. */

export interface OcrLine {
  text: string;
  confidence: number;
}

export interface OcrObservation {
  rawText: string;
  /** Collector number with leading zeros stripped, e.g. "25". */
  number: string | null;
  /** The printed set total after the slash, if read. */
  total: number | null;
  setCode: string | null;
  confidence: number;
}

const LOOKALIKES: Record<string, string> = { O: "0", o: "0", I: "1", l: "1", "|": "1" };
const NUMBER = /(\d{1,4})\s*\/\s*(\d{1,4})/;
const SET_CODE = /\b([A-Z]{2,4})\b/g;
const STOPWORDS = new Set(["EN", "HP", "LV", "NO", "GX", "EX", "GG", "TG"]);

/** Parse "025/193" (tolerating O-for-0 style misreads) into number and total. */
export function parseCollectorNumber(text: string): { number: string | null; total: number | null } {
  const digitized = text.replace(/[OoIl|]/g, (c) => LOOKALIKES[c]);
  const match = NUMBER.exec(digitized);
  if (!match) return { number: null, total: null };
  return { number: String(parseInt(match[1], 10)), total: parseInt(match[2], 10) };
}

/** The first plausible 2-4 letter set code that is not a common card abbreviation. */
export function parseSetCode(text: string): string | null {
  for (const match of text.matchAll(SET_CODE)) {
    if (!STOPWORDS.has(match[1])) return match[1];
  }
  return null;
}

/** Combine text lines into one observation, preferring the most confident line with a number. */
export function interpretLines(lines: OcrLine[]): OcrObservation {
  const rawText = lines.map((l) => l.text).join(" ").trim();
  let number: string | null = null;
  let total: number | null = null;
  let confidence = 0;
  for (const line of [...lines].sort((a, b) => b.confidence - a.confidence)) {
    const parsed = parseCollectorNumber(line.text);
    if (parsed.number !== null) {
      ({ number, total } = parsed);
      confidence = line.confidence;
      break;
    }
  }
  if (number === null) {
    ({ number, total } = parseCollectorNumber(rawText));
    confidence = lines.reduce((m, l) => Math.max(m, l.confidence), 0);
  }
  return { rawText, number, total, setCode: parseSetCode(rawText), confidence };
}

/** Greedy CTC decoding: best class per step, repeats collapsed, blanks dropped. */
export function ctcDecode(
  logits: Float32Array,
  steps: number,
  classes: number,
  characters: string[],
): OcrLine {
  let text = "";
  let total = 0;
  let kept = 0;
  let previous = -1;
  for (let t = 0; t < steps; t++) {
    let best = 0;
    let bestValue = -Infinity;
    const base = t * classes;
    for (let c = 0; c < classes; c++) {
      if (logits[base + c] > bestValue) {
        bestValue = logits[base + c];
        best = c;
      }
    }
    if (best !== 0 && best !== previous) {
      text += characters[best] ?? "";
      total += bestValue;
      kept += 1;
    }
    previous = best;
  }
  return { text, confidence: kept ? total / kept : 0 };
}
