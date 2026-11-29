<script setup lang="ts">
/** The collection: inventory, honest valuation, search, filter, sort and CSV export. */
import { computed, onMounted, ref } from "vue";

import CardArt from "@/components/CardArt.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCollection } from "@/composables/useCollection";
import {
  age,
  detailHash,
  downloadCsv,
  listCollection,
  money,
  refreshPrices,
  updateItem,
  variantText,
  type CollectionItem,
  type CollectionSummary,
} from "@/lib/app";

type Sort = "added" | "value" | "name";
type Filter = "all" | "valued" | "unvalued";

const shared = useCollection();
const items = ref<CollectionItem[]>([]);
const summary = ref<CollectionSummary | null>(null);
const error = ref("");
const loading = ref(true);
const query = ref("");
const sort = ref<Sort>("added");
const filter = ref<Filter>("all");
const refreshing = ref("");

async function load(): Promise<void> {
  try {
    const data = await listCollection();
    items.value = data.items;
    summary.value = data.summary;
    shared.totalCards.value = data.summary.copies;
    error.value = "";
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Could not load the collection.";
  } finally {
    loading.value = false;
  }
}
onMounted(load);

const shown = computed(() => {
  const needle = query.value.trim().toLowerCase();
  const list = items.value.filter((item) => {
    if (filter.value === "valued" && !item.unit_value) return false;
    if (filter.value === "unvalued" && item.unit_value) return false;
    if (!needle) return true;
    const text = `${item.card?.name ?? ""} ${item.card?.set.name ?? ""} ${item.card?.number ?? ""} ${item.card_id}`;
    return text.toLowerCase().includes(needle);
  });
  if (sort.value === "name") {
    list.sort((a, b) => (a.card?.name ?? "").localeCompare(b.card?.name ?? ""));
  } else if (sort.value === "value") {
    // Unvalued cards sort last; they are unknown, not worth nothing.
    list.sort((a, b) => (b.unit_value?.amount ?? -1) - (a.unit_value?.amount ?? -1));
  } else {
    list.sort((a, b) => b.id - a.id);
  }
  return list;
});

async function patch(item: CollectionItem, change: Parameters<typeof updateItem>[1]): Promise<void> {
  try {
    await updateItem(item.id, change);
    await load();
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Update failed.";
  }
}

function setPaid(item: CollectionItem, event: Event): void {
  const text = (event.target as HTMLInputElement).value.trim();
  const value = text === "" ? null : Number(text);
  if (value !== null && !Number.isFinite(value)) return;
  void patch(item, { purchase_price: value, purchase_currency: value === null ? null : "USD" });
}

async function refreshAll(): Promise<void> {
  let failed = 0;
  refreshing.value = "Refreshing prices…";
  try {
    for (let round = 0; round < 200; round += 1) {
      const result = await refreshPrices();
      failed = result.failed;
      refreshing.value = `Refreshing prices… ${result.remaining} left`;
      if (result.remaining === 0 || result.refreshed === 0) break;
    }
    await load();
    refreshing.value = failed ? `${failed} price(s) could not be refreshed; older figures are kept and dated.` : "";
  } catch (cause) {
    refreshing.value = cause instanceof Error ? cause.message : "Refresh failed.";
  }
}

const CONDITIONS = ["", "Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
</script>

<template>
  <main class="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
    <p v-if="error" class="text-sm text-destructive" role="alert">{{ error }}</p>
    <p v-if="loading" class="text-sm text-muted-foreground">Loading…</p>

    <section v-if="summary" class="surface-holo p-5">
      <p class="label-caps">Estimated collection value</p>
      <p v-for="total in summary.totals" :key="total.currency" class="tabular-nums">
        <span class="holo-text text-4xl font-bold tracking-tight">{{ money(total.total, total.currency) }}</span>
        <span class="block text-xs text-muted-foreground">
          {{ money(total.verified, total.currency) }} from verified sales ·
          {{ money(total.aggregate, total.currency) }} from aggregated market prices
        </span>
      </p>
      <p v-if="!summary.totals.length" class="text-2xl font-bold">No valuation yet</p>
      <div class="mt-4 grid grid-cols-3 gap-2 text-center">
        <div class="rounded-xl bg-secondary/60 p-2"><p class="text-xl font-bold tabular-nums">{{ summary.copies }}</p><p class="label-caps">Cards</p></div>
        <div class="rounded-xl bg-secondary/60 p-2"><p class="text-xl font-bold tabular-nums">{{ summary.entries }}</p><p class="label-caps">Unique</p></div>
        <div class="rounded-xl bg-secondary/60 p-2"><p class="text-xl font-bold tabular-nums" :class="summary.unvalued_copies ? 'text-warn' : ''">{{ summary.unvalued_copies }}</p><p class="label-caps">Unvalued</p></div>
      </div>
      <p class="mt-3 text-sm">
        <strong v-if="summary.unvalued_copies" class="text-warn">
          {{ summary.unvalued_copies }} card{{ summary.unvalued_copies === 1 ? "" : "s" }} ({{ summary.unvalued_entries }}
          entr{{ summary.unvalued_entries === 1 ? "y" : "ies" }}) have no reliable valuation and are not in the total.
        </strong>
      </p>
      <p class="text-xs text-muted-foreground">
        {{ summary.note }} Aggregated prices do not reflect each card's condition.
      </p>
      <div class="mt-3 flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" :disabled="refreshing.startsWith('Refreshing')" @click="refreshAll">Refresh prices</Button>
        <Button variant="secondary" size="sm" :disabled="!items.length" @click="downloadCsv()">Export CSV</Button>
      </div>
      <p v-if="refreshing" class="mt-2 text-xs" role="status">{{ refreshing }}</p>
    </section>

    <div v-if="items.length" class="flex flex-wrap gap-2">
      <Input v-model="query" type="search" placeholder="Search name, set or number" class="field min-w-40 flex-1" />
      <select v-model="filter" aria-label="Filter" class="field">
        <option value="all">All</option>
        <option value="valued">Valued</option>
        <option value="unvalued">No valuation</option>
      </select>
      <select v-model="sort" aria-label="Sort" class="field">
        <option value="added">Newest</option>
        <option value="value">Value</option>
        <option value="name">Name</option>
      </select>
    </div>

    <div v-if="!loading && !items.length && !error" class="surface flex flex-col items-center gap-4 p-8 text-center">
      <p class="text-xl font-bold">Your binder is empty</p>
      <p class="text-muted-foreground">Scan a card with the camera, or photograph a whole binder page.</p>
      <a href="#scan" class="btn-holo">Scan a card</a>
      <a href="#upload" class="link">Scan from a photo</a>
    </div>

    <ul class="flex flex-col gap-2">
      <li v-for="item in shown" :key="item.id" class="surface flex gap-4 p-3">
        <a :href="detailHash(item.card_id, item)" class="w-20 shrink-0" :aria-label="`Details for ${item.card?.name ?? item.card_id}`">
          <CardArt v-if="item.card" :card="item.card" lazy />
        </a>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <a :href="detailHash(item.card_id, item)" class="truncate text-lg font-bold">{{ item.card?.name ?? item.card_id }}</a>
          <p class="text-xs text-muted-foreground">
            <template v-if="item.card">{{ item.card.set.name }} · {{ item.card.number }} · </template>{{ variantText(item) }}
          </p>
          <p class="text-sm tabular-nums">
            <template v-if="item.unit_value">
              <span class="holo-text text-lg font-bold">{{ money(item.unit_value.amount, item.unit_value.currency) }}</span> each
              <span class="block text-xs text-muted-foreground">
                {{ item.unit_value.basis === "verified_sales_median" ? "median of your verified sales" : item.unit_value.basis }}
                <template v-if="item.unit_value.retrieved_at"> · retrieved {{ age(item.unit_value.retrieved_at) }}</template>
                <strong v-if="item.unit_value.stale" class="text-destructive"> · stale</strong>
              </span>
            </template>
            <span v-else class="font-medium text-warn">No reliable valuation</span>
          </p>
          <div class="flex flex-wrap items-center gap-2 text-sm">
            <span class="inline-flex items-center rounded-full border bg-secondary/60">
              <button type="button" class="px-2.5 py-1" :aria-label="item.quantity === 1 ? 'Remove' : 'One fewer'" @click="patch(item, { quantity: item.quantity - 1 })">−</button>
              <span class="min-w-6 text-center tabular-nums">{{ item.quantity }}</span>
              <button type="button" class="px-2.5 py-1" aria-label="One more" @click="patch(item, { quantity: item.quantity + 1 })">+</button>
            </span>
            <select :value="item.condition" aria-label="Condition" class="field h-8 px-2" @change="patch(item, { condition: ($event.target as HTMLSelectElement).value })">
              <option v-for="c in CONDITIONS" :key="c" :value="c">{{ c || "Condition not set" }}</option>
            </select>
            <label class="inline-flex items-center gap-1 text-xs text-muted-foreground">Paid $
              <input :value="item.purchase_price ?? ''" inputmode="decimal" class="field h-8 w-16 px-2" @change="setPaid(item, $event)" />
            </label>
          </div>
        </div>
      </li>
    </ul>
  </main>
</template>
