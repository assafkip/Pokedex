/** Find up to nine cards in one photo (loose cards or a nine-pocket binder page), on the device. */

import { loadOpenCv, type RgbaImage } from "@/recognizer/detect";
import { isPlausibleCard, orderCorners, type Point, type Quad } from "@/recognizer/geometry";
import {
  MAX_CARDS, fillGrid, keepSimilarSizes, readingOrder, resolveNesting, type DetectedCard,
} from "@/recognizer/multiLayout";

/* eslint-disable @typescript-eslint/no-explicit-any */
type CV = any;

const MAX_SIDE = 1600;
/** A card on a 3x3 page fills roughly 5-9% of a well-framed photo; allow margin. */
const MIN_AREA_FRACTION = 0.012;
const MAX_CONTOURS = 80;
const EPSILONS = [0.02, 0.04, 0.08];

function quadOf(cv: CV, contour: CV): Point[] | null {
  const perimeter = cv.arcLength(contour, true);
  const hull = new cv.Mat();
  cv.convexHull(contour, hull, false, true);
  try {
    for (const shape of [contour, hull]) {
      for (const epsilon of EPSILONS) {
        const approx = new cv.Mat();
        try {
          cv.approxPolyDP(shape, approx, epsilon * perimeter, true);
          if (approx.rows === 4 && cv.isContourConvex(approx)) {
            const d = approx.data32S;
            return [[d[0], d[1]], [d[2], d[3]], [d[4], d[5]], [d[6], d[7]]];
          }
        } finally {
          approx.delete();
        }
      }
    }
    return null;
  } finally {
    hull.delete();
  }
}

/**
 * Detect cards in reading order.
 *
 * @param binder Treat the photo as a nine-pocket page and infer pockets the detector missed.
 * @returns Card locations in source pixels; empty when nothing card-like was found.
 */
export async function detectCardQuads(image: RgbaImage, binder = false): Promise<DetectedCard[]> {
  const cv = await loadOpenCv();
  const src = cv.matFromArray(image.height, image.width, cv.CV_8UC4, image.data);
  const mats: CV[] = [src];
  const track = <T,>(m: T): T => (mats.push(m), m);
  try {
    const longest = Math.max(image.width, image.height);
    const shrink = longest > MAX_SIDE ? MAX_SIDE / longest : 1;
    const work = track(new cv.Mat());
    if (shrink < 1) {
      cv.resize(src, work, new cv.Size(Math.max(1, Math.round(image.width * shrink)), Math.max(1, Math.round(image.height * shrink))), 0, 0, cv.INTER_AREA);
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
    cv.Canny(blurred, edged, Math.trunc(Math.max(0, 0.66 * median)), Math.trunc(Math.min(255, 1.33 * median)));
    const kernel = track(cv.Mat.ones(3, 3, cv.CV_8U));
    cv.dilate(edged, edged, kernel);
    // RETR_LIST: in a binder the page outline encloses the cards.
    const contours = track(new cv.MatVector());
    const hierarchy = track(new cv.Mat());
    cv.findContours(edged, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);

    const ranked: { index: number; area: number }[] = [];
    for (let i = 0; i < contours.size(); i++) {
      const contour = contours.get(i);
      ranked.push({ index: i, area: cv.contourArea(contour) });
      contour.delete();
    }
    ranked.sort((a, b) => b.area - a.area);
    const frameArea = work.rows * work.cols;
    const found: Quad[] = [];
    for (const { index } of ranked.slice(0, MAX_CONTOURS)) {
      const contour = contours.get(index);
      const quad = quadOf(cv, contour);
      contour.delete();
      if (quad && isPlausibleCard(quad, frameArea, MIN_AREA_FRACTION)) found.push(orderCorners(quad));
    }
    const kept = keepSimilarSizes(resolveNesting(found)).slice(0, MAX_CARDS);
    const cards = binder ? fillGrid(kept) : kept.map((quad) => ({ quad, inferred: false }));
    const scale = image.width / work.cols;
    const scaled = cards.map((c) => ({
      quad: c.quad.map(([x, y]) => [x * scale, y * scale] as Point) as Quad,
      inferred: c.inferred,
    }));
    return readingOrder(scaled).slice(0, MAX_CARDS);
  } finally {
    for (const m of mats) m.delete();
  }
}
