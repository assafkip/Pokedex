<script setup lang="ts">
/** Pricing for one exact variant. Completed sales and aggregate estimates are separate blocks. */
import { RefreshCw } from "@lucide/vue";
import { ref, watch } from "vue";

import { age, money, valuation, type Valuation, type Variant } from "@/lib/app";

const props = defineProps<{ cardId: string; variant: Variant }>();
const emit = defineEmits<{ loaded: [value: Valuation] }>();

const data = ref<Valuation | null>(null);
const loading = ref(false);
const error = ref("");

async function load(refresh = false): Promise<void> {
  loading.value = true;
  error.value = "";
  const key = JSON.stringify([props.cardId, props.variant]);
  try {
    const value = await valuation(props.cardId, props.variant, refresh);
    if (key !== JSON.stringify([props.cardId, props.variant])) return;
    data.value = value;
    emit("loaded", value);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Pricing request failed.";
  } finally {
    loading.value = false;
  }
}

watch(() => [props.cardId, props.variant], () => load(), { immediate: true, deep: true });
defineExpose({ reload: load });
</script>

<template>
  <div class="flex flex-col gap-2 rounded-lg border p-3 text-sm">
    <p v-if="!data && loading" class="text-muted-foreground">Loading pricing…</p>
    <p v-if="error" class="text-destructive">{{ error }}</p>
    <template v-if="data">
      <div>
        <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Latest verified sale
        </p>
        <p v-if="data.latest_sale" class="tabular-nums">
          <span class="text-base font-semibold">{{
            money(data.latest_sale.price, data.latest_sale.currency)
          }}</span>
          on {{ data.latest_sale.sold_on }} · {{ data.latest_sale.marketplace }}
          <span v-if="data.latest_sale.condition"> · {{ data.latest_sale.condition }}</span>
        </p>
        <p v-if="data.status === 'verified_sales'" class="text-muted-foreground tabular-nums">
          Median {{ money(data.sales_median, data.sales_currency) }} · range
          {{ money(data.sales_low, data.sales_currency) }}–{{
            money(data.sales_high, data.sales_currency)
          }}
          · {{ data.sales_count }} verified sales (entered by you)
        </p>
        <p v-else-if="data.latest_sale" class="text-muted-foreground">
          Median and range need 3 verified sales ({{ data.sales_count }} recorded).
        </p>
        <p v-else class="font-medium">{{ data.message }}</p>
      </div>

      <div>
        <p class="text-xs font-medium uppercase tracking-wide text-muted-foreground">
          Estimated market value — aggregated price, not a sale
        </p>
        <p v-for="estimate in data.estimates" :key="estimate.metric" class="tabular-nums">
          <span class="text-base font-semibold">{{ money(estimate.amount, estimate.currency) }}</span>
          {{ estimate.metric }} via {{ estimate.source }}
          <span class="block text-xs text-muted-foreground">
            Provider updated {{ age(estimate.provider_updated_at) }} · retrieved
            {{ age(estimate.retrieved_at) }}
            <template v-if="data.from_cache"> · cached</template>
            <strong v-if="data.stale" class="text-destructive"> · stale</strong>
          </span>
        </p>
        <p v-if="!data.estimates.length" class="font-medium">No estimate available.</p>
        <p v-for="note in data.notes" :key="note" class="text-xs text-muted-foreground">
          {{ note }}
        </p>
        <p v-if="data.provider_error" class="text-xs text-destructive">
          {{ data.provider_error }}
          <template v-if="data.estimates.length">Showing the last retrieved figures.</template>
        </p>
      </div>

      <div class="flex flex-wrap items-center gap-3 text-sm">
        <button
          type="button"
          class="inline-flex items-center gap-1 underline underline-offset-2 disabled:opacity-50"
          :disabled="loading"
          @click="load(true)"
        >
          <RefreshCw class="size-3.5" :class="loading ? 'animate-spin' : ''" aria-hidden="true" />
          Refresh price
        </button>
        <slot />
      </div>
    </template>
  </div>
</template>
