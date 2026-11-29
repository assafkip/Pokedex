/** Typed client for batch scanning, pricing and the server-side collection. */

import type { CandidateOut, IdentifyResponse } from "@/lib/api";

const API_BASE: string =
  (import.meta.env.VITE_API_BASE as string | undefined) ?? "/api";
const TOKEN_KEY = "pokedex.token";

export type Finish = "normal" | "holo" | "reverse_holo";

export interface Variant {
  finish: Finish;
  first_edition: boolean;
  shadowless: boolean;
}

export interface Identity {
  status: "exact" | "needs_confirmation" | "ambiguous" | "not_identified";
  reasons: string[];
  follow_ups: string[];
  variant: {
    finish: Finish | null;
    finish_options: Finish[];
    finish_suggestion: Finish | null;
    first_edition: boolean | null;
    first_edition_suggestion: boolean | null;
    shadowless: boolean | null;
    shadowless_suggestion: boolean | null;
  } | null;
}

export type Identified = IdentifyResponse & { identity?: Identity | null };

export interface BatchCard {
  slot: number;
  /** Four corner points, each [x, y] as a fraction of the photo. */
  box: [number, number][];
  inferred: boolean;
  result?: Identified;
  error?: string;
}

export interface BatchResponse {
  mode: "multi" | "binder";
  detected: number;
  expected: number | null;
  complete: boolean | null;
  cards: BatchCard[];
  duplicates: { card_id: string; slots: number[] }[];
  note: string | null;
}

export interface CardVariants extends Omit<CandidateOut, "confidence" | "signals"> {
  release_year: number | null;
  language: string;
  finish_options: Finish[];
  has_first_edition: boolean;
  may_be_shadowless: boolean;
}

export interface Sale {
  sale_id: number | null;
  price: number;
  currency: string;
  shipping: number | null;
  sold_on: string;
  condition: string | null;
  grader: string | null;
  grade: string | null;
  marketplace: string;
  url: string | null;
  title: string | null;
  provenance: string;
  recorded_at: string;
}

export interface Estimate {
  amount: number;
  currency: string;
  metric: string;
  source: string;
  provider_updated_at: string | null;
  retrieved_at: string;
  low: number | null;
  high: number | null;
  kind: "aggregated_market_price";
}

export interface Valuation {
  status: "verified_sales" | "aggregate_only" | "insufficient_data";
  message: string | null;
  latest_sale: Sale | null;
  comparable_sales: Sale[];
  sales_count: number;
  sales_median: number | null;
  sales_low: number | null;
  sales_high: number | null;
  sales_currency: string | null;
  sales_excluded: string[];
  estimates: Estimate[];
  notes: string[];
  provider_error: string | null;
  from_cache: boolean;
  stale: boolean;
  retrieved_at: string;
  search_url: string;
}

export interface UnitValue {
  amount: number;
  currency: string;
  basis: string;
  retrieved_at: string | null;
  stale: boolean;
}

export interface CollectionItem extends Variant {
  id: number;
  card_id: string;
  language: string;
  condition: string;
  quantity: number;
  purchase_price: number | null;
  purchase_currency: string | null;
  notes: string;
  card: (Omit<CandidateOut, "confidence" | "signals"> & {
    release_year: number | null;
  }) | null;
  unit_value: UnitValue | null;
}

export interface CollectionSummary {
  entries: number;
  copies: number;
  unvalued_entries: number;
  unvalued_copies: number;
  totals: { currency: string; verified: number; aggregate: number; total: number }[];
  note: string;
}

/** An API failure; `detail` carries the server's structured explanation, if any. */
export class AppError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly detail?: unknown,
  ) {
    super(message);
  }
}

function token(): string {
  try {
    return localStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (token()) headers.set("X-API-Token", token());
  if (typeof init.body === "string") headers.set("Content-Type", "application/json");
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...init, headers });
  } catch {
    throw new AppError(0, "Cannot reach the server.");
  }
  if (response.status === 401) {
    const entered = window.prompt("API token for this server:");
    if (entered) {
      localStorage.setItem(TOKEN_KEY, entered.trim());
      return request<T>(path, init);
    }
  }
  if (!response.ok) {
    let detail: unknown;
    try {
      detail = (await response.json()).detail;
    } catch {
      detail = undefined;
    }
    const message =
      typeof detail === "string" ? detail : `Request failed (HTTP ${response.status}).`;
    throw new AppError(response.status, message, detail);
  }
  return (response.status === 204 ? undefined : await response.json()) as T;
}

function variantQuery(variant: Variant): string {
  return new URLSearchParams({
    finish: variant.finish,
    first_edition: String(variant.first_edition),
    shadowless: String(variant.shadowless),
  }).toString();
}

export function identifyOne(blob: Blob): Promise<Identified> {
  const form = new FormData();
  form.append("file", blob, "card.jpg");
  return request<Identified>("/identify?top_k=5", { method: "POST", body: form });
}

export function identifyBatch(blob: Blob, mode: "multi" | "binder"): Promise<BatchResponse> {
  const form = new FormData();
  form.append("file", blob, "photo.jpg");
  return request<BatchResponse>(`/identify/batch?mode=${mode}`, { method: "POST", body: form });
}

export function cardVariants(cardId: string): Promise<CardVariants> {
  return request<CardVariants>(`/cards/${encodeURIComponent(cardId)}/variants`);
}

export function searchCards(q: string): Promise<{ results: CardVariants[]; total: number }> {
  return request(`/search?q=${encodeURIComponent(q)}`);
}

export function valuation(cardId: string, variant: Variant, refresh = false): Promise<Valuation> {
  const query = `${variantQuery(variant)}&refresh=${refresh}`;
  return request<Valuation>(`/cards/${encodeURIComponent(cardId)}/valuation?${query}`);
}

export interface PricePoint {
  metric: string;
  amount: number;
  currency: string;
  source: string;
  provider_updated_at: string;
  retrieved_at: string;
}

export function priceHistory(cardId: string, variant: Variant): Promise<{ points: PricePoint[] }> {
  return request(`/cards/${encodeURIComponent(cardId)}/price-history?${variantQuery(variant)}`);
}

export interface SaleInput extends Variant {
  price: number;
  currency: string;
  shipping: number | null;
  sold_on: string;
  condition: string | null;
  url: string | null;
  title: string | null;
  confirm_mismatch: boolean;
}

export function addSale(cardId: string, sale: SaleInput): Promise<Sale> {
  return request<Sale>(`/cards/${encodeURIComponent(cardId)}/sales`, {
    method: "POST",
    body: JSON.stringify(sale),
  });
}

export function deleteSale(saleId: number): Promise<void> {
  return request<void>(`/sales/${saleId}`, { method: "DELETE" });
}

export function listCollection(): Promise<{ items: CollectionItem[]; summary: CollectionSummary }> {
  return request("/collection");
}

export function addToCollection(
  cardId: string,
  variant: Variant,
  extra: { quantity: number; condition: string; purchase_price: number | null; purchase_currency: string | null },
): Promise<CollectionItem> {
  return request<CollectionItem>("/collection", {
    method: "POST",
    body: JSON.stringify({ card_id: cardId, ...variant, ...extra }),
  });
}

export function updateItem(
  id: number,
  patch: Partial<Pick<CollectionItem, "quantity" | "condition" | "purchase_price" | "purchase_currency" | "notes">>,
): Promise<{ deleted: boolean }> {
  return request(`/collection/${id}`, { method: "PATCH", body: JSON.stringify(patch) });
}

export function refreshPrices(): Promise<{ refreshed: number; failed: number; remaining: number }> {
  return request("/collection/refresh-prices", { method: "POST" });
}

/** Fetch the CSV export (through `request`, so the token header is sent). */
export async function downloadCsv(): Promise<void> {
  const headers = new Headers();
  if (token()) headers.set("X-API-Token", token());
  const response = await fetch(`${API_BASE}/collection/export.csv`, { headers });
  if (!response.ok) throw new AppError(response.status, "Export failed.");
  const url = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = url;
  link.download = "collection.csv";
  link.click();
  URL.revokeObjectURL(url);
}

// --- display helpers (pure) --------------------------------------------------

export function money(amount: number | null | undefined, currency: string | null | undefined): string {
  if (amount == null || !currency) return "—";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

export function finishLabel(finish: Finish): string {
  return { normal: "Non-holo", holo: "Holo", reverse_holo: "Reverse holo" }[finish];
}

export function variantText(variant: Variant): string {
  const parts = [finishLabel(variant.finish)];
  if (variant.first_edition) parts.push("1st Edition");
  if (variant.shadowless) parts.push("Shadowless");
  return parts.join(" · ");
}

/** "3 hours ago" style age of an ISO timestamp, relative to `now`. */
export function age(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return "unknown time";
  const minutes = Math.max(0, Math.round((now.getTime() - new Date(iso).getTime()) / 60000));
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 60 * 48) return `${Math.round(minutes / 60)} h ago`;
  return `${Math.round(minutes / 1440)} days ago`;
}

export function identityLabel(identity: Identity | null | undefined): string {
  switch (identity?.status) {
    case "exact":
      return "Exact match";
    case "ambiguous":
      return "Ambiguous — choose the printing";
    case "needs_confirmation":
      return "Needs your confirmation";
    default:
      return "Not identified";
  }
}

export function detailHash(cardId: string, variant: Variant): string {
  return `#card/${encodeURIComponent(cardId)}/${variant.finish}/${+variant.first_edition}/${+variant.shadowless}`;
}
