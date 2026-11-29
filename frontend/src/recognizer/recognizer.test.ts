import { describe, expect, it } from "vitest";

import { cropFraction, resizeBicubic } from "@/recognizer/resample";
import cases from "@/recognizer/resample.fixture.json";
import { decodeCards, normalise, rowDot, scoreAll, topK } from "@/recognizer/search";

describe("resizeBicubic", () => {
  it("matches Pillow's resize pixel for pixel (within rounding)", () => {
    for (const c of cases) {
      const out = resizeBicubic(Uint8Array.from(c.src), c.w, c.h, 3, c.ow, c.oh);
      let worst = 0;
      for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i] - c.out[i]));
      expect(worst, `${c.w}x${c.h} -> ${c.ow}x${c.oh}`).toBeLessThanOrEqual(1);
    }
  });

  it("ignores alpha and crops by fraction like the server", () => {
    const rgba = Uint8Array.from([10, 20, 30, 255, 40, 50, 60, 0]);
    expect(Array.from(resizeBicubic(rgba, 2, 1, 4, 2, 1))).toEqual([10, 20, 30, 40, 50, 60]);
    const rgb = new Uint8Array(10 * 10 * 3).map((_, i) => i % 251);
    const crop = cropFraction(rgb, 10, 10, [0.06, 0.1, 0.94, 0.56]);
    expect([crop.width, crop.height]).toEqual([8, 5]);
    expect(crop.data[0]).toBe(rgb[(1 * 10 + 1) * 3]);
  });
});

describe("index search", () => {
  it("ranks rows by cosine similarity and honours a filter", () => {
    // Rows (1,0), (0,1), (0.6,0.8) stored as signed bytes at scale 100.
    const matrix = Int8Array.from([100, 0, 0, 100, 60, 80]);
    const query = normalise(Float32Array.from([3, 4]));
    const scores = scoreAll(matrix, 2, query, 100);
    expect(topK(scores, 2).map((m) => m.row)).toEqual([2, 1]);
    expect(topK(scores, 5, (row) => row !== 2).map((m) => m.row)).toEqual([1, 0]);
    expect(topK(scores, 1)[0].score).toBeCloseTo(1, 5);
    expect(rowDot(matrix, 2, 2, query, 100)).toBeCloseTo(scores[2], 6);
  });

  it("decodes compact card rows", () => {
    const [card] = decodeCards({
      fields: ["id", "lang", "name", "set_id", "set_name", "number", "total", "year", "rarity",
        "normal", "holo", "reverse", "first_edition", "image"],
      rows: [["base1-4", "en", "Charizard", "base1", "Base Set", "4", 102, 1999, "Rare", 0, 1, 0, 1, null]],
    });
    expect(card).toMatchObject({ id: "base1-4", lang: "en", holo: true, normal: false, first_edition: true, total: 102 });
  });
});
