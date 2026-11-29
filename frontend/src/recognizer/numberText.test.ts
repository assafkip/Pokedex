import { describe, expect, it } from "vitest";

import { ctcDecode, interpretLines, parseCollectorNumber, parseSetCode } from "@/recognizer/numberText";

describe("collector number parsing", () => {
  it("reads number and total, fixing look-alike letters", () => {
    expect(parseCollectorNumber("PAL EN 025/193")).toEqual({ number: "25", total: 193 });
    expect(parseCollectorNumber("O25 / l93")).toEqual({ number: "25", total: 193 });
    expect(parseCollectorNumber("Illus. Ken Sugimori")).toEqual({ number: null, total: null });
  });

  it("finds a set code but skips common abbreviations", () => {
    expect(parseSetCode("EN PAL 025/193")).toBe("PAL");
    expect(parseSetCode("HP EX")).toBeNull();
  });

  it("prefers the most confident line that holds a number", () => {
    const seen = interpretLines([
      { text: "Illus. Someone", confidence: 0.99 },
      { text: "014/193", confidence: 0.8 },
      { text: "999/999", confidence: 0.6 },
    ]);
    expect(seen).toMatchObject({ number: "14", total: 193, confidence: 0.8 });
    expect(interpretLines([]).number).toBeNull();
  });
});

describe("ctcDecode", () => {
  it("collapses repeats and drops blanks", () => {
    const chars = ["", "4", "/", "1"];
    // steps: 4 4 blank / 1 1 -> "4/1"
    const steps = [1, 1, 0, 2, 3, 3];
    const logits = new Float32Array(steps.length * 4);
    steps.forEach((c, t) => (logits[t * 4 + c] = 0.9));
    const line = ctcDecode(logits, steps.length, 4, chars);
    expect(line.text).toBe("4/1");
    expect(line.confidence).toBeCloseTo(0.9, 5);
  });
});
