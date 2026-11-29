import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import type { Sale, Variant } from "@/lib/app";
import { matchTitle, soldSearchUrl } from "@/local/matcher";
import { parseCardPricing, summarizeSales } from "@/local/pricing";

const NOW = "2026-11-29T12:00:00+00:00";
const load = (id: string) => JSON.parse(readFileSync(`../tests/fixtures/tcgdex_${id}.json`, "utf8"));
const HOLO: Variant = { finish: "holo", first_edition: false, shadowless: false };
const NORMAL: Variant = { finish: "normal", first_edition: false, shadowless: false };
const REVERSE: Variant = { finish: "reverse_holo", first_edition: false, shadowless: false };
const CHARIZARD = { name: "Charizard", number: "4", total: 102, normal: false, holo: true, reverse: false };
const FURRET = { name: "Furret", number: "136", total: 189, normal: true, holo: false, reverse: true };

describe("matchTitle (same cases as the server tests)", () => {
  it.each([
    "Charizard 4/102 Base Set Holo Rare Unlimited Pokemon Card LP",
    "Pokemon Charizard Holo #4 Base Set 1999 WOTC",
    "CHARIZARD 004/102 holo rare base set",
  ])("accepts %s", (title) => expect(matchTitle(CHARIZARD, HOLO, title).accepted).toBe(true));

  it.each([
    ["PSA 9 Charizard 4/102 Base Set Holo", "graded"],
    ["Charizard 4/102 Base Set Holo CGC 8.5", "graded"],
    ["Charizard 4/102 Holo + Blastoise 2/102 lot", "lot"],
    ["Charizard 4/102 Base Set Holo PROXY", "proxy"],
    ["3x Charizard 4/102 Base Set Holo", "multiple-quantity"],
    ["Charizard 4/102 Base Set Holo Japanese", "language"],
    ["Charizard 4/130 Base Set 2 Holo", "set total"],
    ["Charizard 3/110 Legendary Collection Holo", "collector number"],
    ["Charizard Base Set Holo Rare", "collector number not in title"],
    ["Charizard 4/102 1st Edition Shadowless Holo", "1st edition"],
    ["Charizard 4/102 Shadowless Holo", "shadowless"],
    ["Blastoise 2/102 Base Set Holo", "card name"],
    ["Charizard 4/102 Holo custom art card", "custom"],
    ["Charizard 4/102 Holo signed by artist", "signed"],
    ["Charizard 4/102 Base Set Holo digital code card", "digital"],
  ])("rejects %s", (title, reason) => {
    const decision = matchTitle(CHARIZARD, HOLO, title);
    expect(decision.accepted).toBe(false);
    expect(decision.reasons.some((r) => r.includes(reason))).toBe(true);
  });

  it("separates finishes, editions and graded targets", () => {
    const plain = "Furret 136/189 Darkness Ablaze Pokemon", rev = "Furret 136/189 Darkness Ablaze Reverse Holo";
    expect(matchTitle(FURRET, NORMAL, plain).accepted).toBe(true);
    expect(matchTitle(FURRET, NORMAL, rev).accepted).toBe(false);
    expect(matchTitle(FURRET, REVERSE, rev).accepted).toBe(true);
    expect(matchTitle(FURRET, REVERSE, plain).accepted).toBe(false);
    const first: Variant = { finish: "holo", first_edition: true, shadowless: true };
    expect(matchTitle(CHARIZARD, first, "Charizard 4/102 1st Edition Shadowless Holo").accepted).toBe(true);
    expect(matchTitle(CHARIZARD, HOLO, "Charizard 4/102 holo", true).accepted).toBe(false);
    expect(matchTitle(CHARIZARD, HOLO, "PSA 9 Charizard 4/102 holo", true).accepted).toBe(true);
  });

  it("builds a sold-only search link", () => {
    const url = soldSearchUrl(CHARIZARD, HOLO);
    expect(url).toContain("LH_Sold=1");
    expect(url).toContain("-psa");
    expect(url).toContain("-1st");
  });
});

describe("parseCardPricing (recorded live responses)", () => {
  it("prices the unlimited holo and labels it an aggregate", () => {
    const byMetric = Object.fromEntries(parseCardPricing(load("base1-4"), HOLO, NOW).prices.map((p) => [p.metric, p]));
    expect(byMetric["TCGplayer market price"]).toMatchObject({ amount: 1022.84, currency: "USD", kind: "aggregated_market_price", retrieved_at: NOW });
    expect(byMetric["Cardmarket trend price"].currency).toBe("EUR");
  });

  it("withholds a price shared between editions", () => {
    const out = parseCardPricing(load("base1-4"), { finish: "holo", first_edition: true, shadowless: true }, NOW);
    expect(out.prices).toEqual([]);
    expect(out.notes.some((n) => n.includes("shared with another edition"))).toBe(true);
  });

  it("picks the finish, and handles unknown variants and empty documents", () => {
    const amounts = (v: Variant) => Object.fromEntries(parseCardPricing(load("swsh3-136"), v, NOW).prices.map((p) => [p.metric, p.amount]));
    expect(amounts(NORMAL)).toEqual({ "TCGplayer market price": 0.27, "Cardmarket trend price": 0.14 });
    expect(amounts(REVERSE)).toEqual({ "TCGplayer market price": 0.39, "Cardmarket trend price": 0.34 });
    expect(parseCardPricing(load("swsh3-136"), HOLO, NOW).prices).toEqual([]);
    expect(parseCardPricing({}, NORMAL, NOW).notes.length).toBe(1);
    expect(parseCardPricing(null, NORMAL, NOW).prices).toEqual([]);
  });
});

describe("summarizeSales", () => {
  const sale = (price: number, day: string, extra: Partial<Sale> = {}): Sale => ({
    sale_id: null, price, currency: "USD", shipping: null, sold_on: day, condition: null, grader: null,
    grade: null, marketplace: "ebay", url: null, title: null, provenance: "user_verified", recorded_at: NOW, ...extra,
  });
  it("needs three and never mixes graded or currencies", () => {
    const two = [sale(100, "2026-11-01"), sale(120, "2026-11-10")];
    expect(summarizeSales(two).sufficient).toBe(false);
    const mixed = [...two, sale(110, "2026-11-20"), sale(900, "2026-11-21", { grader: "PSA", grade: "9" }), sale(95, "2026-11-22", { currency: "EUR" })];
    const summary = summarizeSales(mixed);
    expect(summary).toMatchObject({ sufficient: true, count: 3, median: 110, low: 100, high: 120 });
    expect(summary.latest?.sold_on).toBe("2026-11-20");
    expect(summary.excluded.length).toBe(2);
    expect(summarizeSales([]).count).toBe(0);
  });
});
