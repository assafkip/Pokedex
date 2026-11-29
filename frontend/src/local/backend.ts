/** The app's data layer with no server: catalogue from the downloaded index, the
 * collection and sales in on-device storage, aggregate prices fetched from TCGdex.
 *
 * Every function mirrors a server endpoint and returns the same shapes, so the
 * screens do not know which one they are talking to.
 */

import type {
  CardVariants, CollectionItem, CollectionSummary, Finish, PricePoint, Sale, SaleInput, UnitValue,
  Valuation, Variant,
} from "@/lib/app";
import { AppError } from "@/lib/app";
import { exportAll, getAll, getByIndex, getOne, importAll, put, remove } from "@/local/db";
import { matchTitle, soldSearchUrl } from "@/local/matcher";
import { INSUFFICIENT_MESSAGE, parseCardPricing, summarizeSales, type AggregateResult } from "@/local/pricing";
import type { IndexedCard } from "@/recognizer/search";

const TCGDEX = "https://api.tcgdex.net/v2";
const CACHE_MAX_AGE_MS = 24 * 3600 * 1000;
const STALE_AFTER_MS = 7 * 24 * 3600 * 1000;
const REFRESH_BATCH = 10;

const LANGUAGES: Record<string, string> = { ja: "Japanese", "zh-tw": "Traditional Chinese", "zh-cn": "Simplified Chinese" };

let catalogue: IndexedCard[] = [];
let byId = new Map<string, IndexedCard>();

/** Give the data layer the card catalogue (called once the index has loaded). */
export function setCatalogue(cards: IndexedCard[]): void {
  catalogue = cards;
  byId = new Map(cards.map((c) => [c.id, c]));
}

const nowIso = () => new Date().toISOString();
const variantKey = (cardId: string, v: Variant) => `${cardId}|${v.finish}|${+v.first_edition}|${+v.shadowless}`;

function card(cardId: string): IndexedCard {
  const found = byId.get(cardId);
  if (!found) throw new AppError(404, `unknown card: ${cardId}`);
  return found;
}

function finishOptions(c: IndexedCard): Finish[] {
  const options: Finish[] = [];
  if (c.normal) options.push("normal");
  if (c.holo) options.push("holo");
  if (c.reverse) options.push("reverse_holo");
  return options.length ? options : ["normal"];
}

function checkVariant(c: IndexedCard, v: Variant): void {
  if (!finishOptions(c).includes(v.finish)) throw new AppError(422, `${c.id} has no '${v.finish}' finish`);
  if (v.first_edition && !c.first_edition) throw new AppError(422, `${c.id} has no 1st Edition print`);
}

function describe(c: IndexedCard): CardVariants {
  return {
    card_id: c.id, name: c.name,
    set: { id: c.set_id, name: LANGUAGES[c.lang] ? `${c.set_name} · ${LANGUAGES[c.lang]}` : c.set_name, code: null },
    number: c.total ? `${c.number}/${c.total}` : c.number, rarity: c.rarity, image_url: c.image,
    release_year: c.year, language: c.lang, finish_options: finishOptions(c),
    has_first_edition: c.first_edition, may_be_shadowless: c.set_id === "base1",
  };
}

export async function cardVariants(cardId: string): Promise<CardVariants> {
  return describe(card(cardId));
}

export async function searchCards(q: string): Promise<{ results: CardVariants[]; total: number }> {
  const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);
  const last = tokens[tokens.length - 1];
  const number = tokens.length > 1 && /\d/.test(last) ? tokens.pop()! : null;
  const needle = tokens.join(" ");
  let hits = catalogue.filter((c) => c.name.toLowerCase().includes(needle));
  if (number) {
    const wanted = number.split("/")[0].replace(/^0+/, "") || "0";
    hits = hits.filter((c) => c.number.toLowerCase().replace(/^0+/, "") === wanted);
  }
  hits.sort((a, b) => a.name.localeCompare(b.name) || (b.year ?? 0) - (a.year ?? 0) || a.set_name.localeCompare(b.set_name));
  return { results: hits.slice(0, 30).map(describe), total: hits.length };
}

// --- pricing ---------------------------------------------------------------

interface CachedPrice extends AggregateResult {
  variant: string;
  retrieved_at: string;
}

async function fetchAggregate(c: IndexedCard, v: Variant, now: string): Promise<AggregateResult | { error: string }> {
  try {
    // Non-English ids carry their language as a prefix ("ja:SV1S-001"); TCGdex wants the bare id.
    const remoteId = c.id.includes(":") ? c.id.slice(c.id.indexOf(":") + 1) : c.id;
    const response = await fetch(`${TCGDEX}/${c.lang}/cards/${encodeURIComponent(remoteId)}`);
    if (!response.ok) return { error: "Pricing provider unavailable." };
    return parseCardPricing(await response.json(), v, now);
  } catch {
    return { error: "Pricing provider unavailable." };
  }
}

export async function valuation(
  cardId: string,
  variant: Variant,
  refresh = false,
  allowFetch = true,
  now: string = nowIso(),
): Promise<Valuation> {
  const c = card(cardId);
  checkVariant(c, variant);
  const key = variantKey(cardId, variant);
  const sales = summarizeSales(await getByIndex<Sale & { variant: string }>("sales", "variant", key));
  const cached = await getOne<CachedPrice>("prices", key);
  const age = cached ? Date.parse(now) - Date.parse(cached.retrieved_at) : Infinity;
  let estimates = cached?.prices ?? [];
  let notes = cached?.notes ?? [];
  let fromCache = Boolean(cached);
  let retrievedAt = cached?.retrieved_at ?? now;
  let providerError: string | null = null;

  if (cached && (!allowFetch || (age < CACHE_MAX_AGE_MS && !refresh))) {
    // use the cached figures as they are, marked as cached
  } else if (!allowFetch) {
    notes = ["No price has been retrieved for this card yet."];
  } else {
    const result = await fetchAggregate(c, variant, now);
    if ("error" in result) {
      providerError = result.error;
    } else {
      ({ prices: estimates, notes } = result);
      fromCache = false;
      retrievedAt = now;
      await put("prices", { variant: key, prices: estimates, notes, retrieved_at: now } satisfies CachedPrice);
      for (const p of estimates) {
        const stamp = p.provider_updated_at ?? now;
        await put("history", { key: `${key}|${p.metric}|${stamp}`, variant: key, metric: p.metric, amount: p.amount,
          currency: p.currency, source: p.source, provider_updated_at: stamp, retrieved_at: now });
      }
    }
  }
  const status = sales.sufficient ? "verified_sales" : estimates.length ? "aggregate_only" : "insufficient_data";
  return {
    status, message: sales.sufficient ? null : INSUFFICIENT_MESSAGE,
    latest_sale: sales.latest, comparable_sales: sales.recent, sales_count: sales.count,
    sales_median: sales.median, sales_low: sales.low, sales_high: sales.high, sales_currency: sales.currency,
    sales_excluded: sales.excluded, estimates, notes, provider_error: providerError, from_cache: fromCache,
    stale: estimates.length > 0 && Date.parse(now) - Date.parse(retrievedAt) > STALE_AFTER_MS,
    retrieved_at: retrievedAt, search_url: soldSearchUrl(c, variant),
  };
}

export async function priceHistory(cardId: string, variant: Variant): Promise<{ points: PricePoint[] }> {
  const points = await getByIndex<PricePoint>("history", "variant", variantKey(cardId, variant));
  points.sort((a, b) => (a.provider_updated_at < b.provider_updated_at ? 1 : -1));
  return { points };
}

export async function addSale(cardId: string, input: SaleInput): Promise<Sale> {
  const c = card(cardId);
  const variant: Variant = { finish: input.finish, first_edition: input.first_edition, shadowless: input.shadowless };
  checkVariant(c, variant);
  const now = nowIso();
  const hard: string[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.sold_on) || Number.isNaN(Date.parse(input.sold_on))) hard.push("sale date must be YYYY-MM-DD");
  else if (input.sold_on > now.slice(0, 10)) hard.push("sale date is in the future");
  if (!(input.price > 0)) hard.push("price must be positive");
  if (!/^[A-Za-z]{3}$/.test(input.currency)) hard.push("currency must be a 3-letter code");
  if (input.url && !/^https?:\/\//.test(input.url)) hard.push("listing URL must start with http(s)://");
  const soft = input.title ? matchTitle(c, variant, input.title, false, c.lang).reasons.map((r) => `title: ${r}`) : [];
  if (hard.length || (soft.length && !input.confirm_mismatch)) {
    throw new AppError(422, "The sale was not recorded.", { problems: [...hard, ...soft], can_confirm: hard.length === 0 });
  }
  const sale = {
    variant: variantKey(cardId, variant), price: input.price, currency: input.currency.toUpperCase(),
    shipping: input.shipping, sold_on: input.sold_on, condition: input.condition, grader: null, grade: null,
    marketplace: "ebay", url: input.url, title: input.title, provenance: "user_verified", recorded_at: now,
  };
  const id = (await put("sales", sale)) as number;
  return { ...sale, sale_id: id };
}

export async function deleteSale(saleId: number): Promise<void> {
  await remove("sales", saleId);
}

// --- collection ------------------------------------------------------------

interface StoredItem extends Variant {
  id?: number;
  key: string;
  card_id: string;
  language: string;
  condition: string;
  quantity: number;
  purchase_price: number | null;
  purchase_currency: string | null;
  notes: string;
  added_at: string;
  updated_at: string;
}

function unitValue(v: Valuation): UnitValue | null {
  if (v.status === "verified_sales" && v.sales_median && v.sales_currency) {
    return { amount: v.sales_median, currency: v.sales_currency, basis: "verified_sales_median", retrieved_at: null, stale: false };
  }
  const first = v.estimates[0];
  if (!first) return null;
  return { amount: first.amount, currency: first.currency, basis: `aggregate: ${first.metric} via ${first.source}`,
    retrieved_at: first.retrieved_at, stale: v.stale };
}

export async function listCollection(): Promise<{ items: CollectionItem[]; summary: CollectionSummary }> {
  const stored = await getAll<StoredItem>("items");
  const totals = new Map<string, { verified: number; aggregate: number }>();
  let copies = 0, unvaluedEntries = 0, unvaluedCopies = 0;
  const items: CollectionItem[] = [];
  for (const item of stored) {
    const c = byId.get(item.card_id);
    const value = c ? unitValue(await valuation(item.card_id, item, false, false)) : null;
    copies += item.quantity;
    if (!value) {
      unvaluedEntries += 1;
      unvaluedCopies += item.quantity;
    } else {
      const bucket = totals.get(value.currency) ?? { verified: 0, aggregate: 0 };
      bucket[value.basis === "verified_sales_median" ? "verified" : "aggregate"] += value.amount * item.quantity;
      totals.set(value.currency, bucket);
    }
    const info = c ? describe(c) : null;
    items.push({ ...item, id: item.id!, card: info && { ...info }, unit_value: value });
  }
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    items,
    summary: {
      entries: stored.length, copies, unvalued_entries: unvaluedEntries, unvalued_copies: unvaluedCopies,
      totals: [...totals.entries()].sort().map(([currency, t]) => ({
        currency, verified: round(t.verified), aggregate: round(t.aggregate), total: round(t.verified + t.aggregate),
      })),
      note: "Totals exclude unvalued cards and are never converted between currencies.",
    },
  };
}

export async function addToCollection(
  cardId: string,
  variant: Variant,
  extra: { quantity: number; condition: string; purchase_price: number | null; purchase_currency: string | null },
): Promise<CollectionItem> {
  const c = card(cardId);
  checkVariant(c, variant);
  if (extra.quantity < 1) throw new AppError(422, "quantity must be at least 1");
  const key = `${variantKey(cardId, variant)}|${c.lang}|${extra.condition}`;
  const existing = (await getByIndex<StoredItem>("items", "key", key))[0];
  const now = nowIso();
  const item: StoredItem = existing
    ? { ...existing, quantity: existing.quantity + extra.quantity, updated_at: now }
    : { key, card_id: cardId, finish: variant.finish, first_edition: variant.first_edition, shadowless: variant.shadowless,
        language: c.lang, condition: extra.condition, quantity: extra.quantity, purchase_price: extra.purchase_price,
        purchase_currency: extra.purchase_currency, notes: "", added_at: now, updated_at: now };
  const id = (await put("items", item)) as number;
  return { ...item, id, card: describe(c), unit_value: null };
}

export async function updateItem(
  id: number,
  patch: Partial<Pick<CollectionItem, "quantity" | "condition" | "purchase_price" | "purchase_currency" | "notes">>,
): Promise<{ deleted: boolean }> {
  const item = await getOne<StoredItem>("items", id);
  if (!item) return { deleted: true };
  if (patch.quantity !== undefined && patch.quantity <= 0) {
    await remove("items", id);
    return { deleted: true };
  }
  const next = { ...item, ...patch, updated_at: nowIso() };
  // The condition is part of what makes an entry distinct.
  next.key = `${variantKey(item.card_id, item)}|${item.language}|${next.condition}`;
  await put("items", next);
  return { deleted: false };
}

export async function refreshPrices(): Promise<{ refreshed: number; failed: number; remaining: number }> {
  const today = nowIso().slice(0, 10);
  const pending: StoredItem[] = [];
  for (const item of await getAll<StoredItem>("items")) {
    const cached = await getOne<CachedPrice>("prices", variantKey(item.card_id, item));
    if (!cached || cached.retrieved_at.slice(0, 10) !== today) pending.push(item);
  }
  let refreshed = 0, failed = 0;
  for (const item of pending.slice(0, REFRESH_BATCH)) {
    if (!byId.has(item.card_id)) { failed += 1; continue; }
    const result = await valuation(item.card_id, item, true);
    if (result.provider_error) failed += 1;
    else refreshed += 1;
  }
  return { refreshed, failed, remaining: Math.max(0, pending.length - REFRESH_BATCH) + failed };
}

export async function collectionCsv(): Promise<string> {
  const header = ["card_id", "name", "set", "number", "release_year", "rarity", "finish", "first_edition", "shadowless",
    "language", "condition", "quantity", "purchase_price", "purchase_currency", "unit_value", "value_currency",
    "value_basis", "value_retrieved_at", "notes"];
  const cell = (v: unknown) => {
    const text = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
  };
  const rows = (await listCollection()).items.map((i) => {
    const c = byId.get(i.card_id);
    return [i.card_id, c?.name, c?.set_name, i.card?.number, c?.year, c?.rarity, i.finish, i.first_edition, i.shadowless,
      i.language, i.condition, i.quantity, i.purchase_price, i.purchase_currency, i.unit_value?.amount,
      i.unit_value?.currency, i.unit_value?.basis, i.unit_value?.retrieved_at, i.notes].map(cell).join(",");
  });
  return [header.join(","), ...rows].join("\n") + "\n";
}

/** A complete backup of the person's data, and its restore. */
export async function backupJson(): Promise<string> {
  return JSON.stringify({ app: "holofolio", version: 1, exported_at: nowIso(), data: await exportAll() });
}

export async function restoreJson(text: string): Promise<void> {
  const parsed = JSON.parse(text) as { app?: string; data?: Record<string, unknown[]> };
  if (parsed.app !== "holofolio" || !parsed.data) throw new AppError(422, "That file is not a Holofolio backup.");
  await importAll(parsed.data);
}
