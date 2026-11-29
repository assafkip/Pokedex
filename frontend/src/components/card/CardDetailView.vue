<script setup lang="ts">
/** One exact card variant: reference image, metadata, verified sales and the manual verification workflow. */
import { onMounted, ref } from "vue";

import CardArt from "@/components/CardArt.vue";
import ValuationPanel from "@/components/results/ValuationPanel.vue";
import VariantPicker from "@/components/results/VariantPicker.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  AppError,
  addSale,
  cardVariants,
  deleteSale,
  detailHash,
  money,
  priceHistory,
  variantText,
  type CardVariants,
  type PricePoint,
  type Valuation,
  type Variant,
} from "@/lib/app";

const props = defineProps<{ cardId: string; variant: Variant }>();

const card = ref<CardVariants | null>(null);
const error = ref("");
const value = ref<Valuation | null>(null);
const history = ref<PricePoint[]>([]);

async function onValuation(next: Valuation): Promise<void> {
  value.value = next;
  try {
    history.value = (await priceHistory(props.cardId, props.variant)).points;
  } catch {
    history.value = [];
  }
}
const panel = ref<InstanceType<typeof ValuationPanel> | null>(null);
const changing = ref(false);
const other = ref<Variant | null>(null);

const today = new Date().toISOString().slice(0, 10);
const form = ref({ price: "", shipping: "", sold_on: today, condition: "", url: "", title: "", currency: "USD" });
const problems = ref<string[]>([]);
const canConfirm = ref(false);
const saving = ref(false);

onMounted(async () => {
  try {
    card.value = await cardVariants(props.cardId);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Could not load the card.";
  }
});

async function submit(confirm = false): Promise<void> {
  const price = Number(form.value.price);
  if (!Number.isFinite(price) || price <= 0) {
    problems.value = ["Enter the sale price."];
    canConfirm.value = false;
    return;
  }
  saving.value = true;
  problems.value = [];
  try {
    await addSale(props.cardId, {
      ...props.variant,
      price,
      currency: form.value.currency.toUpperCase(),
      shipping: form.value.shipping.trim() === "" ? null : Number(form.value.shipping),
      sold_on: form.value.sold_on,
      condition: form.value.condition || null,
      url: form.value.url.trim() || null,
      title: form.value.title.trim() || null,
      confirm_mismatch: confirm,
    });
    form.value = { ...form.value, price: "", shipping: "", url: "", title: "" };
    canConfirm.value = false;
    await panel.value?.reload();
  } catch (cause) {
    const detail = cause instanceof AppError ? (cause.detail as { problems?: string[]; can_confirm?: boolean } | undefined) : undefined;
    problems.value = detail?.problems ?? [cause instanceof Error ? cause.message : "Could not save the sale."];
    canConfirm.value = detail?.can_confirm ?? false;
  } finally {
    saving.value = false;
  }
}

async function remove(saleId: number | null): Promise<void> {
  if (saleId === null || !window.confirm("Delete this recorded sale?")) return;
  await deleteSale(saleId);
  await panel.value?.reload();
}
</script>

<template>
  <main class="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
    <a href="#collection" class="text-sm underline underline-offset-2">← Collection</a>
    <p v-if="error" class="text-sm text-destructive" role="alert">{{ error }}</p>

    <section v-if="card" class="flex gap-4">
      <CardArt :card="card" class="w-32 shrink-0" />
      <div class="min-w-0">
        <h1 class="text-xl font-semibold">{{ card.name }}</h1>
        <dl class="mt-1 grid grid-cols-[auto_1fr] gap-x-3 text-sm">
          <dt class="text-muted-foreground">Set</dt><dd>{{ card.set.name }} ({{ card.set.id }})</dd>
          <dt class="text-muted-foreground">Number</dt><dd>{{ card.number }}</dd>
          <dt class="text-muted-foreground">Year</dt><dd>{{ card.release_year ?? "Unknown" }}</dd>
          <dt class="text-muted-foreground">Rarity</dt><dd>{{ card.rarity ?? "Unknown" }}</dd>
          <dt class="text-muted-foreground">Language</dt><dd>English</dd>
          <dt class="text-muted-foreground">Variant</dt><dd>{{ variantText(variant) }}</dd>
          <dt class="text-muted-foreground">Condition</dt><dd>Not assessed — a photo cannot establish condition or grade</dd>
        </dl>
        <button type="button" class="mt-1 text-sm underline underline-offset-2" @click="changing = !changing">Wrong variant?</button>
      </div>
    </section>
    <div v-if="changing" class="rounded-lg border p-3">
      <VariantPicker v-model="other" :card-id="cardId" />
      <a v-if="other" :href="detailHash(cardId, other)" class="mt-2 inline-block text-sm underline">View {{ variantText(other) }}</a>
      <p class="mt-1 text-xs text-muted-foreground">Sales and collection entries are kept per variant. To move a collection entry, remove it and add the right variant.</p>
    </div>

    <ValuationPanel ref="panel" :card-id="cardId" :variant="variant" @loaded="onValuation" />

    <section v-if="value" class="flex flex-col gap-2">
      <h2 class="font-semibold">Completed sales history</h2>
      <p class="text-xs text-muted-foreground">
        Sales you looked up and recorded for this exact variant, newest first. Showing the last {{ value.comparable_sales.length }} of {{ value.sales_count }}.
      </p>
      <p v-for="note in value.sales_excluded" :key="note" class="text-xs text-muted-foreground">Not counted: {{ note }}.</p>
      <ul class="flex flex-col divide-y rounded-lg border">
        <li v-for="sale in value.comparable_sales" :key="sale.sale_id ?? sale.recorded_at" class="flex items-start gap-2 p-2 text-sm">
          <div class="min-w-0 flex-1 tabular-nums">
            <span class="font-medium">{{ money(sale.price, sale.currency) }}</span>
            <template v-if="sale.shipping != null"> + {{ money(sale.shipping, sale.currency) }} shipping</template>
            · {{ sale.sold_on }} · {{ sale.marketplace }}
            <template v-if="sale.condition"> · {{ sale.condition }}</template>
            <span v-if="sale.title" class="block truncate text-xs text-muted-foreground">{{ sale.title }}</span>
            <a v-if="sale.url" :href="sale.url" target="_blank" rel="noopener noreferrer" class="text-xs underline">Original listing</a>
            <span class="block text-xs text-muted-foreground">Entered by you on {{ sale.recorded_at.slice(0, 10) }}</span>
          </div>
          <button type="button" class="text-xs underline" @click="remove(sale.sale_id)">Delete</button>
        </li>
        <li v-if="!value.comparable_sales.length" class="p-3 text-sm">Insufficient verified sales data.</li>
      </ul>
    </section>

    <section v-if="value" class="flex flex-col gap-1">
      <h2 class="font-semibold">Price history</h2>
      <p class="text-xs text-muted-foreground">
        Aggregated market prices (not sales), recorded each time this app retrieved a new figure.
      </p>
      <table v-if="history.length" class="w-full text-sm tabular-nums">
        <tr v-for="point in history" :key="point.metric + point.provider_updated_at" class="border-b last:border-0">
          <td class="py-1">{{ point.provider_updated_at.slice(0, 10) }}</td>
          <td>{{ point.metric }}</td>
          <td class="text-right font-medium">{{ money(point.amount, point.currency) }}</td>
        </tr>
      </table>
      <p v-else class="text-sm">No price has been recorded yet.</p>
    </section>

    <section v-if="value" class="flex flex-col gap-2 rounded-lg border p-3">
      <h2 class="font-semibold">Verify a sale</h2>
      <ol class="list-decimal pl-5 text-sm text-muted-foreground">
        <li>
          <a :href="value.search_url" target="_blank" rel="noopener noreferrer" class="text-foreground underline">Open eBay sold listings for this card</a>
          (opens in your browser; this app never reads eBay itself).
        </li>
        <li>Pick sales of this exact card, variant and language. Skip graded cards, lots and anything not marked sold.</li>
        <li>Record each one here. Pasting the listing title lets the app check it against the comparable rules.</li>
      </ol>
      <form class="grid grid-cols-2 gap-2" @submit.prevent="submit()">
        <label class="text-xs text-muted-foreground">Sale price
          <Input v-model="form.price" inputmode="decimal" required />
        </label>
        <label class="text-xs text-muted-foreground">Currency
          <Input v-model="form.currency" maxlength="3" required />
        </label>
        <label class="text-xs text-muted-foreground">Shipping (optional)
          <Input v-model="form.shipping" inputmode="decimal" />
        </label>
        <label class="text-xs text-muted-foreground">Sale date
          <Input v-model="form.sold_on" type="date" :max="today" required />
        </label>
        <label class="col-span-2 text-xs text-muted-foreground">Listing title (recommended)
          <Input v-model="form.title" />
        </label>
        <label class="col-span-2 text-xs text-muted-foreground">Listing URL
          <Input v-model="form.url" type="url" placeholder="https://www.ebay.com/itm/…" />
        </label>
        <label class="col-span-2 text-xs text-muted-foreground">Stated condition (optional)
          <Input v-model="form.condition" />
        </label>
        <ul v-if="problems.length" class="col-span-2 list-disc pl-5 text-sm text-destructive" role="alert">
          <li v-for="problem in problems" :key="problem">{{ problem }}</li>
        </ul>
        <Button type="submit" class="col-span-2" :disabled="saving">Record verified sale</Button>
        <Button v-if="canConfirm" type="button" variant="outline" class="col-span-2" :disabled="saving" @click="submit(true)">
          I checked the listing — record it anyway
        </Button>
      </form>
    </section>
  </main>
</template>
