/** Aggregated market prices parsed from a TCGdex card document, and sales statistics.
 *
 * Ports of `app/pricing/tcgdex_provider.py` and the summary in `service.py`.
 * Aggregates are never individual transactions, and a figure is withheld, with
 * a note, whenever it cannot be tied to the exact variant.
 */

import type { Estimate, Sale, Variant } from "@/lib/app";

export const MIN_COMPARABLE_SALES = 3;
export const RECENT_SALES_SHOWN = 5;
export const INSUFFICIENT_MESSAGE = "Insufficient verified sales data.";

const TYPE_FOR_FINISH = { normal: "normal", holo: "holo", reverse_holo: "reverse" } as const;
const TCGPLAYER_KEY = { normal: "normal", holo: "holofoil", reverse_holo: "reverse-holofoil" } as const;

type Doc = Record<string, unknown>;
const isObject = (v: unknown): v is Doc => typeof v === "object" && v !== null && !Array.isArray(v);
const positive = (v: unknown): number | null => (typeof v === "number" && v > 0 ? v : null);
const ids = (entry: Doc): Doc => (isObject(entry.thirdParty) ? entry.thirdParty : {});

function describe(entry: Doc): [string, boolean, boolean] {
  const stamps = Array.isArray(entry.stamp) ? entry.stamp : [];
  return [
    String(entry.type ?? "").toLowerCase(),
    stamps.some((s) => String(s).toLowerCase().includes("1st")),
    String(entry.subtype ?? "").toLowerCase() === "shadowless",
  ];
}

function label(variant: Variant): string {
  const parts = [variant.finish.replace("_", " ")];
  if (variant.first_edition) parts.push("1st edition");
  if (variant.shadowless) parts.push("shadowless");
  return parts.join(", ");
}

export interface AggregateResult {
  prices: Estimate[];
  notes: string[];
}

/** Extract aggregate prices for one exact variant from a TCGdex card document. */
export function parseCardPricing(raw: unknown, variant: Variant, retrievedAt: string): AggregateResult {
  const notes: string[] = [];
  const doc = isObject(raw) ? raw : {};
  const detailed = (Array.isArray(doc.variants_detailed) ? doc.variants_detailed : []).filter(isObject);
  const wanted: [string, boolean, boolean] = [TYPE_FOR_FINISH[variant.finish], variant.first_edition, variant.shadowless];
  const same = (a: unknown[], b: unknown[]) => a.every((v, i) => v === b[i]);
  const matches = detailed.filter((e) => same(describe(e), wanted));
  if (!matches.length) return { prices: [], notes: [`TCGdex lists no '${label(variant)}' variant for this card.`] };
  const entry = matches.find((e) => isObject(e.pricing));
  if (!entry) return { prices: [], notes: [`TCGdex has no price for the '${label(variant)}' variant.`] };

  const own = ids(entry);
  // A product id shared with a variant of a different edition cannot be attributed to this one.
  const shared = new Set<string>();
  for (const other of detailed) {
    if (other === entry || same(describe(other).slice(1), wanted.slice(1))) continue;
    const theirs = ids(other);
    for (const [key, value] of Object.entries(own)) if (theirs[key] === value) shared.add(key);
  }

  const pricing = entry.pricing as Doc;
  const prices: Estimate[] = [];
  const tcgplayer = pricing.tcgplayer;
  if (isObject(tcgplayer)) {
    if (shared.has("tcgplayer")) {
      notes.push("TCGplayer figure withheld: product id is shared with another edition.");
    } else {
      const block = isObject(tcgplayer[TCGPLAYER_KEY[variant.finish]]) ? (tcgplayer[TCGPLAYER_KEY[variant.finish]] as Doc) : {};
      const market = positive(block.marketPrice);
      if (market === null) notes.push("TCGplayer has no market price for this finish.");
      else {
        prices.push({
          amount: market, currency: String(tcgplayer.unit ?? "USD"), metric: "TCGplayer market price",
          source: "TCGdex", provider_updated_at: (tcgplayer.updated as string) ?? null, retrieved_at: retrievedAt,
          low: positive(block.lowPrice), high: positive(block.highPrice), kind: "aggregated_market_price",
        });
      }
    }
  }
  const cardmarket = pricing.cardmarket;
  if (isObject(cardmarket)) {
    const types = new Set(detailed.map((e) => describe(e)[0]));
    if (shared.has("cardmarket")) {
      notes.push("Cardmarket figure withheld: product id is shared with another edition.");
    } else {
      let suffix: string | null = null;
      if (types.size === 1 || variant.finish === "normal") suffix = "";
      else if (variant.finish === "reverse_holo" && types.size === 2 && types.has("normal") && types.has("reverse")) suffix = "-holo";
      else notes.push("Cardmarket figure withheld: cannot be tied to this finish.");
      if (suffix !== null) {
        const trend = positive(cardmarket[`trend${suffix}`]);
        if (trend === null) notes.push("Cardmarket has no trend price for this finish.");
        else {
          prices.push({
            amount: trend, currency: String(cardmarket.unit ?? "EUR"), metric: "Cardmarket trend price",
            source: "TCGdex", provider_updated_at: (cardmarket.updated as string) ?? null, retrieved_at: retrievedAt,
            low: positive(cardmarket[`low${suffix}`]), high: null, kind: "aggregated_market_price",
          });
        }
      }
    }
  }
  if (!prices.length && !notes.length) notes.push("TCGdex returned no usable price for this variant.");
  return { prices, notes };
}

export interface SalesSummary {
  count: number;
  currency: string | null;
  latest: Sale | null;
  recent: Sale[];
  median: number | null;
  low: number | null;
  high: number | null;
  sufficient: boolean;
  excluded: string[];
}

/** Summarise comparable sales of one currency; graded and ungraded are never mixed. */
export function summarizeSales(sales: Sale[], graded = false): SalesSummary {
  const excluded: string[] = [];
  const pool = sales.filter((s) => Boolean(s.grader) === graded);
  if (pool.length !== sales.length) {
    excluded.push(`${sales.length - pool.length} ${graded ? "ungraded" : "graded"} sale(s) not comparable`);
  }
  const empty = { count: 0, currency: null, latest: null, recent: [], median: null, low: null, high: null, sufficient: false };
  if (!pool.length) return { ...empty, excluded };
  const counts = new Map<string, number>();
  for (const s of pool) counts.set(s.currency, (counts.get(s.currency) ?? 0) + 1);
  const currency = [...counts.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const same = pool.filter((s) => s.currency === currency);
  if (same.length !== pool.length) excluded.push(`${pool.length - same.length} sale(s) in another currency`);
  same.sort((a, b) => (a.sold_on === b.sold_on ? (b.sale_id ?? 0) - (a.sale_id ?? 0) : a.sold_on < b.sold_on ? 1 : -1));
  const prices = same.map((s) => s.price).sort((a, b) => a - b);
  const mid = prices.length >> 1;
  const median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  return {
    count: same.length, currency, latest: same[0], recent: same.slice(0, RECENT_SALES_SHOWN),
    median: Math.round(median * 100) / 100, low: prices[0], high: prices[prices.length - 1],
    sufficient: same.length >= MIN_COMPARABLE_SALES, excluded,
  };
}
