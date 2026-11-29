/** Reads printed text on the device: locate text lines, then read each one.
 *
 * A port of the two-stage reader the server uses (PP-OCR via RapidOCR, Apache-2.0),
 * run with the same ONNX Runtime that runs the image encoder. Settings mirror
 * the server's: detection at full strip size, map threshold 0.3, box threshold 0.5,
 * boxes grown by 1.6, lines kept at confidence 0.5 or more.
 */

import * as ort from "onnxruntime-web/wasm";

import { loadOpenCv } from "@/recognizer/detect";
import { ctcDecode, type OcrLine } from "@/recognizer/numberText";

/* eslint-disable @typescript-eslint/no-explicit-any */
type CV = any;

const MAP_THRESHOLD = 0.3;
const BOX_THRESHOLD = 0.5;
const UNCLIP_RATIO = 1.6;
const MIN_BOX_SIDE = 3;
const TEXT_SCORE = 0.5;
const REC_HEIGHT = 48;
const REC_MIN_WIDTH = 320;

type Pt = [number, number];

export class TextReader {
  private constructor(
    private readonly detector: ort.InferenceSession,
    private readonly recogniser: ort.InferenceSession,
    /** Index 0 is the CTC blank; the last entry is a space. */
    private readonly characters: string[],
  ) {}

  /**
   * @param detModel Text-detection model bytes or URL.
   * @param recModel Text-recognition model bytes or URL.
   * @param keys The recogniser's character list, in model order.
   */
  static async load(
    detModel: ArrayBuffer | string,
    recModel: ArrayBuffer | string,
    keys: string[],
  ): Promise<TextReader> {
    ort.env.wasm.numThreads = 1;
    const open = (m: ArrayBuffer | string) =>
      ort.InferenceSession.create((typeof m === "string" ? m : new Uint8Array(m)) as never, {
        executionProviders: ["wasm"],
      });
    return new TextReader(await open(detModel), await open(recModel), ["", ...keys, " "]);
  }

  /** Read every text line in interleaved RGB pixels; lines come back top to bottom. */
  async read(rgb: Uint8Array, width: number, height: number): Promise<OcrLine[]> {
    const cv = await loadOpenCv();
    const src = cv.matFromArray(height, width, cv.CV_8UC3, rgb);
    try {
      const boxes = await this.detect(cv, src);
      const lines: OcrLine[] = [];
      for (const box of boxes) {
        const crop = this.cropLine(cv, src, box);
        try {
          const line = await this.recognise(cv, crop);
          if (line.text && line.confidence >= TEXT_SCORE) lines.push(line);
        } finally {
          crop.delete();
        }
      }
      return lines;
    } finally {
      src.delete();
    }
  }

  private async detect(cv: CV, src: CV): Promise<Pt[][]> {
    const h = src.rows, w = src.cols;
    // The reference library picks the cap from the image size (its configured
    // 320 is not applied), so a 630 px strip is fed at full size.
    const longest = Math.max(h, w);
    const cap = longest < 960 ? 960 : longest < 1500 ? 1500 : 2000;
    const ratio = longest > cap ? cap / longest : 1;
    const rh = Math.round(Math.trunc(h * ratio) / 32) * 32;
    const rw = Math.round(Math.trunc(w * ratio) / 32) * 32;
    if (rh <= 0 || rw <= 0) return [];
    const resized = new cv.Mat();
    cv.resize(src, resized, new cv.Size(rw, rh), 0, 0, cv.INTER_LINEAR);
    const plane = rh * rw;
    const input = new Float32Array(3 * plane);
    const px = resized.data as Uint8Array;
    for (let i = 0; i < plane; i++) {
      for (let c = 0; c < 3; c++) input[c * plane + i] = (px[i * 3 + c] / 255 - 0.5) / 0.5;
    }
    resized.delete();
    const out = (await this.detector.run({
      [this.detector.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, rh, rw]),
    }))[this.detector.outputNames[0]];
    const prob = out.data as Float32Array;
    const mh = out.dims[2], mw = out.dims[3];

    const bitmap = new cv.Mat(mh, mw, cv.CV_8UC1);
    for (let i = 0; i < mh * mw; i++) bitmap.data[i] = prob[i] > MAP_THRESHOLD ? 255 : 0;
    const kernel = cv.Mat.ones(2, 2, cv.CV_8U);
    cv.dilate(bitmap, bitmap, kernel);
    const probMat = cv.matFromArray(mh, mw, cv.CV_32FC1, prob);
    const contours = new cv.MatVector();
    const hierarchy = new cv.Mat();
    cv.findContours(bitmap, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
    const boxes: Pt[][] = [];
    try {
      for (let i = 0; i < Math.min(contours.size(), 1000); i++) {
        const contour = contours.get(i);
        const rect = cv.minAreaRect(contour);
        contour.delete();
        if (Math.min(rect.size.width, rect.size.height) < MIN_BOX_SIDE) continue;
        const points = miniBox(cv, rect);
        if (boxScore(cv, probMat, points) < BOX_THRESHOLD) continue;
        // Grow the box as the reference does (offset = area x ratio / perimeter).
        const area = rect.size.width * rect.size.height;
        const distance = (area * UNCLIP_RATIO) / (2 * (rect.size.width + rect.size.height));
        const grown = {
          center: rect.center,
          size: { width: rect.size.width + 2 * distance, height: rect.size.height + 2 * distance },
          angle: rect.angle,
        };
        if (Math.min(grown.size.width, grown.size.height) < MIN_BOX_SIDE + 2) continue;
        const box = miniBox(cv, grown).map(([x, y]) => [
          Math.min(Math.max(Math.round((x / mw) * w), 0), w - 1),
          Math.min(Math.max(Math.round((y / mh) * h), 0), h - 1),
        ]) as Pt[];
        const ordered = orderClockwise(box);
        const bw = Math.trunc(Math.hypot(ordered[0][0] - ordered[1][0], ordered[0][1] - ordered[1][1]));
        const bh = Math.trunc(Math.hypot(ordered[0][0] - ordered[3][0], ordered[0][1] - ordered[3][1]));
        if (bw <= 3 || bh <= 3) continue;
        boxes.push(ordered);
      }
    } finally {
      for (const m of [bitmap, kernel, probMat, contours, hierarchy]) m.delete();
    }
    // Top to bottom; boxes on the same line (within 10 px) left to right.
    return boxes.sort((a, b) => (Math.abs(a[0][1] - b[0][1]) < 10 ? a[0][0] - b[0][0] : a[0][1] - b[0][1]));
  }

  private cropLine(cv: CV, src: CV, box: Pt[]): CV {
    const cw = Math.trunc(Math.max(dist(box[0], box[1]), dist(box[2], box[3])));
    const ch = Math.trunc(Math.max(dist(box[0], box[3]), dist(box[1], box[2])));
    const from = cv.matFromArray(4, 1, cv.CV_32FC2, box.flat());
    const to = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, cw, 0, cw, ch, 0, ch]);
    const matrix = cv.getPerspectiveTransform(from, to);
    const out = new cv.Mat();
    cv.warpPerspective(src, out, matrix, new cv.Size(cw, ch), cv.INTER_CUBIC, cv.BORDER_REPLICATE);
    for (const m of [from, to, matrix]) m.delete();
    if (out.rows / out.cols >= 1.5) cv.rotate(out, out, cv.ROTATE_90_COUNTERCLOCKWISE);
    return out;
  }

  private async recognise(cv: CV, line: CV): Promise<OcrLine> {
    const ratio = line.cols / line.rows;
    const paddedWidth = Math.trunc(REC_HEIGHT * Math.max(REC_MIN_WIDTH / REC_HEIGHT, ratio));
    const resizedWidth = Math.min(paddedWidth, Math.ceil(REC_HEIGHT * ratio));
    const resized = new cv.Mat();
    cv.resize(line, resized, new cv.Size(resizedWidth, REC_HEIGHT), 0, 0, cv.INTER_LINEAR);
    const plane = REC_HEIGHT * paddedWidth;
    const input = new Float32Array(3 * plane); // zero padding on the right
    const px = resized.data as Uint8Array;
    for (let y = 0; y < REC_HEIGHT; y++) {
      for (let x = 0; x < resizedWidth; x++) {
        const s = (y * resizedWidth + x) * 3;
        for (let c = 0; c < 3; c++) input[c * plane + y * paddedWidth + x] = (px[s + c] / 255 - 0.5) / 0.5;
      }
    }
    resized.delete();
    const out = (await this.recogniser.run({
      [this.recogniser.inputNames[0]]: new ort.Tensor("float32", input, [1, 3, REC_HEIGHT, paddedWidth]),
    }))[this.recogniser.outputNames[0]];
    return ctcDecode(out.data as Float32Array, out.dims[1], out.dims[2], this.characters);
  }
}

const dist = (a: Pt, b: Pt) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Corner points of a rotated rectangle in the reference's TL, TR, BR, BL order. */
function miniBox(cv: CV, rect: any): Pt[] {
  const raw: Pt[] = (cv.boxPoints ? cv.boxPoints(rect) : cv.RotatedRect.points(rect)).map(
    (p: any) => [p.x, p.y] as Pt,
  );
  const pts = raw.sort((a, b) => a[0] - b[0]);
  const [i1, i4] = pts[1][1] > pts[0][1] ? [0, 1] : [1, 0];
  const [i2, i3] = pts[3][1] > pts[2][1] ? [2, 3] : [3, 2];
  return [pts[i1], pts[i2], pts[i3], pts[i4]];
}

/** Mean of the probability map inside a box. */
function boxScore(cv: CV, prob: CV, box: Pt[]): number {
  const h = prob.rows, w = prob.cols;
  const clamp = (v: number, hi: number) => Math.min(Math.max(v, 0), hi);
  const xmin = clamp(Math.floor(Math.min(...box.map((p) => p[0]))), w - 1);
  const xmax = clamp(Math.ceil(Math.max(...box.map((p) => p[0]))), w - 1);
  const ymin = clamp(Math.floor(Math.min(...box.map((p) => p[1]))), h - 1);
  const ymax = clamp(Math.ceil(Math.max(...box.map((p) => p[1]))), h - 1);
  const mask = cv.Mat.zeros(ymax - ymin + 1, xmax - xmin + 1, cv.CV_8UC1);
  const poly = cv.matFromArray(4, 1, cv.CV_32SC2, box.flatMap(([x, y]) => [Math.trunc(x - xmin), Math.trunc(y - ymin)]));
  const polys = new cv.MatVector();
  polys.push_back(poly);
  cv.fillPoly(mask, polys, new cv.Scalar(1));
  const roi = prob.roi(new cv.Rect(xmin, ymin, xmax - xmin + 1, ymax - ymin + 1));
  const score = cv.mean(roi, mask)[0];
  for (const m of [mask, poly, polys, roi]) m.delete();
  return score;
}

function orderClockwise(pts: Pt[]): Pt[] {
  const byX = [...pts].sort((a, b) => a[0] - b[0]);
  const [tl, bl] = byX.slice(0, 2).sort((a, b) => a[1] - b[1]);
  const [tr, br] = byX.slice(2).sort((a, b) => a[1] - b[1]);
  return [tl, tr, br, bl];
}
