import { describe, expect, it } from "vitest";

import { cropFraction, resizeBicubic } from "@/recognizer/resample";
import cases from "@/recognizer/resample.fixture.json";
import { decodeCards, decodeFloat16, normalise, scoreAll, topK } from "@/recognizer/search";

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
  it("decodes half floats", () => {
    const bytes = new Uint16Array([0x3c00, 0xc000, 0x0000, 0x3555, 0x7c00]).buffer;
    const out = decodeFloat16(bytes);
    expect(out[0]).toBe(1);
    expect(out[1]).toBe(-2);
    expect(out[2]).toBe(0);
    expect(out[3]).toBeCloseTo(1 / 3, 3);
    expect(out[4]).toBe(Infinity);
  });

  it("ranks rows by cosine similarity and honours a filter", () => {
    const matrix = Float32Array.from([1, 0, 0, 1, 0.6, 0.8]);
    const scores = scoreAll(matrix, 2, normalise(Float32Array.from([3, 4])));
    expect(topK(scores, 2).map((m) => m.row)).toEqual([2, 1]);
    expect(topK(scores, 5, (row) => row !== 2).map((m) => m.row)).toEqual([1, 0]);
    expect(topK(scores, 1)[0].score).toBeCloseTo(1, 5);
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
