/** Find a card in a photo and straighten it, on the device.
 *
 * A port of the server's classic detector (`app/vision/detect.py`): blur, edge
 * detection with thresholds that follow the scene's brightness, contours, then
 * the largest convex four-sided outline that passes the card checks. The
 * server's sub-pixel corner refit is not ported yet.
 */

import cvImport from "@techstark/opencv-js";

import { isPlausibleCard, orderCorners, type Point, type Quad } from "@/recognizer/geometry";

/* eslint-disable @typescript-eslint/no-explicit-any */
type CV = any;

export const DETECT_MAX_SIDE = 960;
export const CARD_WIDTH = 630;
export const CARD_HEIGHT = 880;
const CANNY_LO = 0.66;
const CANNY_HI = 1.33;
const MAX_CONTOURS = 10;
const HULL_EPSILONS = [0.02, 0.04, 0.08];

let ready: Promise<CV> | null = null;

/** Load OpenCV once; resolves when its WebAssembly runtime is initialised. */
export function loadOpenCv(): Promise<CV> {
  if (!ready) {
    ready = (async () => {
      const mod: CV = await (cvImport as CV);
      if (mod.Mat) return mod;
      await new Promise<void>((resolve) => {
        mod.onRuntimeInitialized = () => resolve();
      });
      return mod;
    })();
  }
  return ready;
}

export interface RgbaImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

function quadFromContour(cv: CV, contour: CV): Point[] | null {
  const attempt = (shape: CV, epsilon: number): Point[] | null => {
    const approx = new cv.Mat();
    try {
      cv.approxPolyDP(shape, approx, epsilon, true);
      if (approx.rows !== 4 || !cv.isContourConvex(approx)) return null;
      const d = approx.data32S;
      return [[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]];
    } finally {
      approx.delete();
    }
  };
  const direct = attempt(contour, 0.02 * cv.arcLength(contour, true));
  if (direct) return direct;
  // Rounded corners, glare nicks or a finger over an edge: fit the hull instead.
  const hull = new cv.Mat();
  try {
    cv.convexHull(contour, hull, false, true);
    const perimeter = cv.arcLength(hull, true);
    for (const epsilon of HULL_EPSILONS) {
      const quad = attempt(hull, epsilon * perimeter);
      if (quad) return quad;
    }
    return null;
  } finally {
    hull.delete();
  }
}

/**
 * Detect the most card-like quadrilateral in a photo.
 *
 * @returns Corners TL, TR, BR, BL in source pixels, or null when none is found.
 */
export async function detectCardQuad(image: RgbaImage): Promise<Quad | null> {
  const cv = await loadOpenCv();
  const src = cv.matFromArray(image.height, image.width, cv.CV_8UC4, image.data);
  const mats: CV[] = [src];
  const track = <T,>(m: T): T => (mats.push(m), m);
  try {
    // Edges need contrast, not resolution: work on a capped copy, scale the quad back.
    const longest = Math.max(image.width, image.height);
    const scale = longest > DETECT_MAX_SIDE ? DETECT_MAX_SIDE / longest : 1;
    const work = track(new cv.Mat());
    if (scale < 1) {
      const size = new cv.Size(
        Math.max(1, Math.round(image.width * scale)),
        Math.max(1, Math.round(image.height * scale)),
      );
      cv.resize(src, work, size, 0, 0, cv.INTER_AREA);
    } else {
      src.copyTo(work);
    }
    const gray = track(new cv.Mat());
    cv.cvtColor(work, gray, cv.COLOR_RGBA2GRAY);
    const blurred = track(new cv.Mat());
    cv.bilateralFilter(gray, blurred, 9, 75, 75, cv.BORDER_DEFAULT);
    const sorted = Uint8Array.from(blurred.data).sort();
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    const edged = track(new cv.Mat());
    cv.Canny(
      blurred,
      edged,
      Math.trunc(Math.max(0, CANNY_LO * median)),
      Math.trunc(Math.min(255, CANNY_HI * median)),
    );
    const kernel = track(cv.Mat.ones(3, 3, cv.CV_8U));
    cv.dilate(edged, edged, kernel);
    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(edged, contours, hierarchy, cv.RETR_EXTERNAL, cv.CHAIN_APPROX_SIMPLE);

    const ranked: { index: number; area: number }[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      ranked.push({ index: i, area: cv.contourArea(contour) });
      contour.delete();
    }
    ranked.sort((a, b) => b.area - a.area);
    const frameArea = work.rows * work.cols;
    const sourceScale = image.width / work.cols;
    for (const { index } of ranked.slice(0, MAX_CONTOURS)) {
      const contour = contours.get(index);
      const quad = quadFromContour(cv, contour);
      contour.delete();
      if (quad && isPlausibleCard(quad, frameArea)) {
        return orderCorners(quad.map(([x, y]) => [x * sourceScale, y * sourceScale] as Point));
      }
    }
    return null;
  } finally {
    for (const m of mats) m.delete();
  }
}

function warp(cv: CV, src: CV, quad: Quad): Uint8Array {
  const from = cv.matFromArray(4, 1, cv.CV_32FC2, quad.flat());
  const to = cv.matFromArray(4, 1, cv.CV_32FC2, [
    0, 0, CARD_WIDTH - 1, 0, CARD_WIDTH - 1, CARD_HEIGHT - 1, 0, CARD_HEIGHT - 1,
  ]);
  const matrix = cv.getPerspectiveTransform(from, to);
  const out = new cv.Mat();
  const rgb = new cv.Mat();
  try {
    cv.warpPerspective(src, out, matrix, new cv.Size(CARD_WIDTH, CARD_HEIGHT));
    cv.cvtColor(out, rgb, cv.COLOR_RGBA2RGB);
    return Uint8Array.from(rgb.data);
  } finally {
    for (const m of [from, to, matrix, out, rgb]) m.delete();
  }
}

/** Warp a quad to the canonical upright card; returns interleaved RGB pixels. */
export async function rectify(image: RgbaImage, quad: Quad): Promise<Uint8Array> {
  const cv = await loadOpenCv();
  const src = cv.matFromArray(image.height, image.width, cv.CV_8UC4, image.data);
  try {
    return warp(cv, src, orderCorners(quad));
  } finally {
    src.delete();
  }
}

/** The whole frame cropped from its centre to card proportions, for photos with no outline. */
export async function centreCropToCard(image: RgbaImage): Promise<Uint8Array> {
  const target = CARD_WIDTH / CARD_HEIGHT;
  let w = image.width, h = image.height;
  if (w / h > target) w = Math.round(h * target);
  else h = Math.round(w / target);
  const x0 = Math.trunc((image.width - w) / 2), y0 = Math.trunc((image.height - h) / 2);
  return rectify(image, [[x0, y0], [x0 + w - 1, y0], [x0 + w - 1, y0 + h - 1], [x0, y0 + h - 1]]);
}

/** Rotate interleaved RGB card pixels by 180 degrees. */
export function rotate180(rgb: Uint8Array): Uint8Array {
  const out = new Uint8Array(rgb.length);
  const pixels = rgb.length / 3;
  for (let i = 0; i < pixels; i++) {
    const j = (pixels - 1 - i) * 3;
    out[j] = rgb[i * 3];
    out[j + 1] = rgb[i * 3 + 1];
    out[j + 2] = rgb[i * 3 + 2];
  }
  return out;
}
