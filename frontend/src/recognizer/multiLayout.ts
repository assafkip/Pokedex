/** Sorting out several card outlines in one photo. Pure maths; mirrors `app/vision/multi.py`. */

import { polygonArea, type Point, type Quad } from "@/recognizer/geometry";

export const MAX_CARDS = 9;
/** Quads inside a container (page, mat) are at most this fraction of its area. */
const CONTAINER_CHILD_MAX = 0.25;
/** Accepted cards must be within this ratio of the median area. */
const SIZE_TOLERANCE = 0.55;

export interface DetectedCard {
  quad: Quad;
  /** True when the position was predicted from the binder grid, not found by edge detection. */
  inferred: boolean;
}

const centre = (q: Point[]): Point => [
  q.reduce((s, p) => s + p[0], 0) / q.length,
  q.reduce((s, p) => s + p[1], 0) / q.length,
];
const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};
const span = (q: Quad, axis: 0 | 1) => Math.max(...q.map((p) => p[axis])) - Math.min(...q.map((p) => p[axis]));

/** Is a point inside (or on the edge of) a convex quad? */
export function inside(point: Point, quad: Quad): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const [x0, y0] = quad[i];
    const [x1, y1] = quad[(i + 1) % 4];
    const cross = (x1 - x0) * (point[1] - y0) - (y1 - y0) * (point[0] - x0);
    if (cross !== 0) {
      if (sign !== 0 && Math.sign(cross) !== sign) return false;
      sign = Math.sign(cross);
    }
  }
  return true;
}

/**
 * Reduce nested outlines to cards. Largest first, each outline either is a card
 * or holds cards (a binder page, a play mat). It holds cards when two or more
 * separate, much smaller outlines sit inside it; then it is dropped. Otherwise
 * it is a card and everything inside it (inner border, artwork window) goes.
 */
export function resolveNesting(quads: Quad[]): Quad[] {
  let remaining = [...quads].sort((a, b) => polygonArea(b) - polygonArea(a));
  const cards: Quad[] = [];
  while (remaining.length) {
    const outer = remaining.shift()!;
    const area = polygonArea(outer);
    const within = remaining.filter((q) => inside(centre(q), outer));
    const small = within.filter((q) => polygonArea(q) <= CONTAINER_CHILD_MAX * area);
    const separate = small.filter(
      (q) => !small.some((o) => o !== q && inside(centre(q), o) && polygonArea(o) > polygonArea(q)),
    );
    if (separate.length >= 2) continue;
    cards.push(outer);
    remaining = remaining.filter((q) => !within.includes(q));
  }
  return cards;
}

/** Drop outlines far larger or smaller than the typical one. */
export function keepSimilarSizes(quads: Quad[]): Quad[] {
  if (quads.length <= 1) return quads;
  const typical = median(quads.map(polygonArea));
  return quads.filter((q) => {
    const ratio = polygonArea(q) / typical;
    return SIZE_TOLERANCE <= ratio && ratio <= 1 / SIZE_TOLERANCE;
  });
}

function cluster(values: number[], gap: number): number[] {
  const groups: number[][] = [];
  for (const value of [...values].sort((a, b) => a - b)) {
    const last = groups[groups.length - 1];
    if (last && value - last[last.length - 1] <= gap) last.push(value);
    else groups.push([value]);
  }
  return groups.map((g) => g.reduce((a, b) => a + b, 0) / g.length);
}

/** Predict binder pockets the edge detector missed, when a full 3x3 grid is evident. */
export function fillGrid(found: Quad[]): DetectedCard[] {
  const cards: DetectedCard[] = found.map((quad) => ({ quad, inferred: false }));
  if (found.length < 4 || found.length >= MAX_CARDS) return cards;
  const centres = found.map(centre);
  const width = median(found.map((q) => span(q, 0)));
  const height = median(found.map((q) => span(q, 1)));
  const columns = cluster(centres.map((c) => c[0]), width * 0.5);
  const rows = cluster(centres.map((c) => c[1]), height * 0.5);
  if (columns.length !== 3 || rows.length !== 3) return cards;
  for (const y of rows) {
    for (const x of columns) {
      if (centres.some((c) => Math.abs(c[0] - x) < width * 0.5 && Math.abs(c[1] - y) < height * 0.5)) continue;
      const w = width / 2, h = height / 2;
      cards.push({ quad: [[x - w, y - h], [x + w, y - h], [x + w, y + h], [x - w, y + h]], inferred: true });
    }
  }
  return cards;
}

/** Top to bottom, then left to right, grouping rows by card height. */
export function readingOrder(cards: DetectedCard[]): DetectedCard[] {
  if (!cards.length) return [];
  const rowHeight = median(cards.map((c) => span(c.quad, 1))) * 0.5;
  const y = (c: DetectedCard) => centre(c.quad)[1];
  const x = (c: DetectedCard) => centre(c.quad)[0];
  const ordered = [...cards].sort((a, b) => y(a) - y(b));
  const rows: DetectedCard[][] = [[ordered[0]]];
  for (const item of ordered.slice(1)) {
    const row = rows[rows.length - 1];
    if (y(item) - y(row[row.length - 1]) > rowHeight) rows.push([item]);
    else row.push(item);
  }
  return rows.flatMap((row) => row.sort((a, b) => x(a) - x(b)));
}
