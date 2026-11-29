import { describe, expect, it } from "vitest";

import { age, detailHash, finishLabel, identityLabel, money, variantText } from "@/lib/app";

describe("display helpers", () => {
  it("never renders an unknown amount as zero", () => {
    expect(money(null, "USD")).toBe("—");
    expect(money(undefined, null)).toBe("—");
    expect(money(12.5, "USD")).toContain("12.50");
  });

  it("describes variants", () => {
    expect(finishLabel("reverse_holo")).toBe("Reverse holo");
    expect(variantText({ finish: "holo", first_edition: true, shadowless: true })).toBe(
      "Holo · 1st Edition · Shadowless",
    );
  });

  it("states how old a value is", () => {
    const now = new Date("2026-11-29T12:00:00Z");
    expect(age("2026-11-29T11:59:50Z", now)).toBe("just now");
    expect(age("2026-11-29T09:00:00Z", now)).toBe("3 h ago");
    expect(age("2026-11-19T12:00:00Z", now)).toBe("10 days ago");
    expect(age(null, now)).toBe("unknown time");
  });

  it("labels identity states and builds detail links", () => {
    expect(identityLabel(null)).toBe("Not identified");
    expect(identityLabel({ status: "exact", reasons: [], follow_ups: [], variant: null })).toBe(
      "Exact match",
    );
    expect(detailHash("base1-4", { finish: "holo", first_edition: true, shadowless: false })).toBe(
      "#card/base1-4/holo/1/0",
    );
  });
});
