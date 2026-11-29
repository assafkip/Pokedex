import "fake-indexeddb/auto";
import { IDBFactory } from "fake-indexeddb";
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

import * as backend from "@/local/backend";
import { resetDbForTests } from "@/local/db";
import type { IndexedCard } from "@/recognizer/search";

const card = (id: string, name: string, number: string, extra: Partial<IndexedCard> = {}): IndexedCard => ({
  id, lang: "en", name, set_id: id.split("-")[0], set_name: "Darkness Ablaze", number, total: 189, year: 2020,
  rarity: "Common", normal: true, holo: false, reverse: true, first_edition: false, image: null, ...extra,
});
const NORMAL = { finish: "normal" as const, first_edition: false, shadowless: false };
const doc = JSON.parse(readFileSync("../tests/fixtures/tcgdex_swsh3-136.json", "utf8"));
const extra = { quantity: 1, condition: "", purchase_price: null, purchase_currency: null };

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  resetDbForTests();
  backend.setCatalogue([card("swsh3-136", "Furret", "136"), card("swsh3-9", "Vileplume", "9")]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify(doc))));
});

describe("on-device data layer", () => {
  it("searches the catalogue and validates variants", async () => {
    expect((await backend.searchCards("furr")).results[0].card_id).toBe("swsh3-136");
    expect((await backend.searchCards("vile 9")).total).toBe(1);
    await expect(backend.valuation("swsh3-136", { ...NORMAL, finish: "holo" })).rejects.toMatchObject({ status: 422 });
    await expect(backend.cardVariants("nope")).rejects.toMatchObject({ status: 404 });
  });

  it("labels aggregates, caches them with their age, and survives a provider failure", async () => {
    const first = await backend.valuation("swsh3-136", NORMAL, false, true, "2026-11-29T12:00:00.000Z");
    expect(first.status).toBe("aggregate_only");
    expect(first.message).toBe("Insufficient verified sales data.");
    expect(first.estimates[0]).toMatchObject({ amount: 0.27, kind: "aggregated_market_price" });
    expect(first.from_cache).toBe(false);

    const later = await backend.valuation("swsh3-136", NORMAL, false, true, "2026-11-29T18:00:00.000Z");
    expect(later.from_cache).toBe(true);
    expect(later.retrieved_at).toBe("2026-11-29T12:00:00.000Z");
    expect(fetch).toHaveBeenCalledTimes(1);

    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("offline"); }));
    const failed = await backend.valuation("swsh3-136", NORMAL, true, true, "2026-11-29T19:00:00.000Z");
    expect(failed.provider_error).toBeTruthy();
    expect(failed.estimates).toEqual(first.estimates);
    expect((await backend.valuation("swsh3-136", NORMAL, false, true, "2026-12-20T12:00:00.000Z")).stale).toBe(true);
    expect((await backend.priceHistory("swsh3-136", NORMAL)).points.length).toBe(2);
  });

  it("records verified sales, rejects mismatched titles, and switches to verified status at three", async () => {
    const sale = { ...NORMAL, price: 3, currency: "USD", shipping: null, sold_on: "2026-11-01", condition: null,
      url: "https://www.ebay.com/itm/1", title: "PSA 10 Furret 136/189", confirm_mismatch: false };
    await expect(backend.addSale("swsh3-136", sale)).rejects.toMatchObject({ detail: { can_confirm: true } });
    await expect(backend.addSale("swsh3-136", { ...sale, title: null, sold_on: "2999-01-01" }))
      .rejects.toMatchObject({ detail: { can_confirm: false } });
    for (const [day, price] of [["2026-11-01", 3], ["2026-11-02", 5], ["2026-11-03", 4]] as const) {
      await backend.addSale("swsh3-136", { ...sale, title: "Furret 136/189 Darkness Ablaze", sold_on: day, price });
    }
    const value = await backend.valuation("swsh3-136", NORMAL);
    expect(value).toMatchObject({ status: "verified_sales", sales_median: 4, sales_count: 3 });
    expect(value.latest_sale?.sold_on).toBe("2026-11-03");
    expect((await backend.valuation("swsh3-136", { ...NORMAL, finish: "reverse_holo" })).sales_count).toBe(0);
    await backend.deleteSale(value.latest_sale!.sale_id!);
    expect((await backend.valuation("swsh3-136", NORMAL)).status).toBe("aggregate_only");
  });

  it("keeps the collection, never counts unknown as zero, and backs up and restores", async () => {
    await backend.addToCollection("swsh3-136", NORMAL, { ...extra, quantity: 2 });
    expect((await backend.addToCollection("swsh3-136", NORMAL, { ...extra, quantity: 2 })).quantity).toBe(4);
    await backend.addToCollection("swsh3-9", NORMAL, extra);
    let { summary, items } = await backend.listCollection();
    expect(summary).toMatchObject({ entries: 2, copies: 5, unvalued_copies: 5, totals: [] });

    expect(await backend.refreshPrices()).toEqual({ refreshed: 2, failed: 0, remaining: 0 });
    ({ summary, items } = await backend.listCollection());
    expect(summary.unvalued_entries).toBe(0);
    expect(summary.totals).toEqual([{ currency: "USD", verified: 0, aggregate: 1.35, total: 1.35 }]);
    expect((await backend.collectionCsv()).split("\n").length).toBe(4);

    const backup = await backend.backupJson();
    expect((await backend.updateItem(items[0].id, { quantity: 0 })).deleted).toBe(true);
    expect((await backend.listCollection()).items.length).toBe(1);
    await backend.restoreJson(backup);
    expect((await backend.listCollection()).summary.copies).toBe(5);
    await expect(backend.restoreJson("{}")).rejects.toMatchObject({ status: 422 });
  });
});
