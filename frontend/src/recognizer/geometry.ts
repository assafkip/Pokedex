/** Pure quad maths for card detection. Mirrors `app/vision/geometry.py` rule for rule. */

export type Point = [number, number];
export type Quad = [Point, Point, Point, Point];

/** Detection limits, identical to the server's constants. */
export const LIMITS = {
  minAreaFraction: 0.05,
  aspectMin: 0.55,
  aspectMax: 0.85,
  maxCornerCosine: 0.57,
  minSideRatio: 0.6,
} as const;

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Order four corners TL, TR, BR, BL of a portrait card.
 *
 * Corners are walked clockwise about their centroid and the walk starts at a
 * short side, so a card lying sideways is straightened to portrait. Of the two
 * short sides the higher one becomes the top; a card that is upside down comes
 * out rotated 180 degrees, which the matcher resolves by trying both ways.
 */
export function orderCorners(points: Point[]): Quad {
  const cx = points.reduce((s, p) => s + p[0], 0) / 4;
  const cy = points.reduce((s, p) => s + p[1], 0) / 4;
  const clockwise = [...points].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx),
  );
  const edges = clockwise.map((p, i) => dist(p, clockwise[(i + 1) % 4]));
  let start = edges[0] + edges[2] <= edges[1] + edges[3] ? 0 : 1;
  const topY = (clockwise[start][1] + clockwise[(start + 1) % 4][1]) / 2;
  const bottomY = (clockwise[(start + 2) % 4][1] + clockwise[(start + 3) % 4][1]) / 2;
  if (bottomY < topY) start += 2;
  return [0, 1, 2, 3].map((i) => clockwise[(start + i) % 4]) as Quad;
}

export function polygonArea(points: Point[]): number {
  let sum = 0;
  for (let i = 0; i < points.length; i++) {
    const [x0, y0] = points[i];
    const [x1, y1] = points[(i + 1) % points.length];
    sum += x0 * y1 - y0 * x1;
  }
  return Math.abs(sum) / 2;
}

/** Width over height of the portrait-normalised quad (a card is about 0.716). */
export function aspectRatio(points: Point[]): number {
  const [tl, tr, br, bl] = orderCorners(points);
  const height = (dist(bl, tl) + dist(br, tr)) / 2;
  return height <= 0 ? 0 : (dist(tr, tl) + dist(br, bl)) / 2 / height;
}

function isRectangleLike(ordered: Quad): boolean {
  const sides = ordered.map((p, i) => {
    const next = ordered[(i + 1) % 4];
    return [next[0] - p[0], next[1] - p[1]] as Point;
  });
  const lengths = sides.map((s) => Math.hypot(s[0], s[1]));
  if (lengths.some((l) => l <= 0)) return false;
  for (let i = 0; i < 4; i++) {
    const prev = (i + 3) % 4;
    const cosine =
      (-sides[prev][0] * sides[i][0] - sides[prev][1] * sides[i][1]) / (lengths[prev] * lengths[i]);
    if (Math.abs(cosine) > LIMITS.maxCornerCosine) return false;
  }
  const ratio = (a: number, b: number) => Math.min(a, b) / Math.max(a, b);
  return (
    ratio(lengths[0], lengths[2]) >= LIMITS.minSideRatio &&
    ratio(lengths[1], lengths[3]) >= LIMITS.minSideRatio
  );
}

/** Whether a quad could be a card: big enough, rectangle-like, card-shaped. */
export function isPlausibleCard(
  points: Point[],
  frameArea: number,
  minAreaFraction: number = LIMITS.minAreaFraction,
): boolean {
  if (frameArea <= 0) return false;
  if (polygonArea(points) / frameArea < minAreaFraction) return false;
  if (!isRectangleLike(orderCorners(points))) return false;
  const ratio = aspectRatio(points);
  return LIMITS.aspectMin <= ratio && ratio <= LIMITS.aspectMax;
}

/** True when an ordered quad's top edge runs closer to vertical. */
export function isSideways(quad: Quad): boolean {
  return Math.abs(quad[1][1] - quad[0][1]) > Math.abs(quad[1][0] - quad[0][0]);
}
