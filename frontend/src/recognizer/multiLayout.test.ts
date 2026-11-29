import { describe, expect, it } from "vitest";

import type { Quad } from "@/recognizer/geometry";
import { fillGrid, inside, keepSimilarSizes, readingOrder, resolveNesting } from "@/recognizer/multiLayout";

const rect = (x: number, y: number, w = 126, h = 176): Quad => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
const grid = (skip: [number, number][] = []) =>
  [0, 1, 2].flatMap((r) => [0, 1, 2].filter((c) => !skip.some(([sr, sc]) => sr === r && sc === c)).map((c) => rect(50 + c * 180, 50 + r * 230)));

describe("multi-card layout", () => {
  it("tests points against a quad", () => {
    expect(inside([60, 60], rect(50, 50))).toBe(true);
    expect(inside([10, 60], rect(50, 50))).toBe(false);
  });

  it("drops a page that holds cards, and a card's own inner shapes", () => {
    const page = rect(20, 20, 560, 720);
    expect(resolveNesting([page, ...grid()]).length).toBe(9);
    const artwork = rect(62, 72, 102, 68);
    expect(resolveNesting([rect(50, 50), artwork])).toEqual([rect(50, 50)]);
  });

  it("drops outliers by size", () => {
    expect(keepSimilarSizes([...grid(), rect(0, 0, 20, 28)]).length).toBe(9);
  });

  it("infers a missing binder pocket and returns reading order", () => {
    const cards = readingOrder(fillGrid(grid([[1, 1]])));
    expect(cards.length).toBe(9);
    expect(cards.map((c) => c.inferred)).toEqual([false, false, false, false, true, false, false, false, false]);
    expect(cards[0].quad[0]).toEqual([50, 50]);
    expect(cards[8].quad[0]).toEqual([410, 510]);
  });

  it("does not invent pockets without a full grid", () => {
    const two = fillGrid([rect(50, 50), rect(230, 50)]);
    expect(two.length).toBe(2);
    expect(fillGrid(grid([[0, 0], [0, 1], [0, 2]])).every((c) => !c.inferred)).toBe(true);
    expect(readingOrder([])).toEqual([]);
  });
});
