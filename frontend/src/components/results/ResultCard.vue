<script setup lang="ts">
/** One scanned card: identity, correction, variant confirmation, pricing and add-to-collection. */
import { computed, ref, watch } from "vue";

import CardArt from "@/components/CardArt.vue";
import ValuationPanel from "@/components/results/ValuationPanel.vue";
import VariantPicker from "@/components/results/VariantPicker.vue";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { CandidateOut } from "@/lib/api";
import {
  addToCollection,
  detailHash,
  identifyOne,
  identityLabel,
  searchCards,
  type BatchCard,
  type Identified,
  type Variant,
} from "@/lib/app";
import { cardCode } from "@/lib/copy";
import { downscaleForUpload } from "@/lib/image";

interface CardPick {
  card_id: string;
  name: string;
  set: CandidateOut["set"];
  number: string;
  image_url: string | null;
}

const props = defineProps<{
  entry: BatchCard;
  /** Other slots in this photo showing the same card. */
  duplicateSlots?: number[];
}>();
const emit = defineEmits<{ added: [] }>();

const result = ref<Identified | undefined>(props.entry.result);
const error = ref(props.entry.error ?? "");
/** The card the user settled on; null until the identity is exact or confirmed. */
const chosen = ref<CardPick | null>(null);
const confirmed = ref(false);
const variant = ref<Variant | null>(null);
const searching = ref(false);
const query = ref("");
const hits = ref<CardPick[]>([]);
const quantity = ref(1);
const condition = ref("");
const paid = ref("");
const busy = ref(false);
const added = ref("");
const fileInput = ref<HTMLInputElement | null>(null);

function adopt(next: Identified | undefined): void {
  result.value = next;
  chosen.value = next?.match ?? null;
  // Only an exact identity stands without the user's say-so.
  confirmed.value = next?.identity?.status === "exact";
  added.value = "";
}
watch(() => props.entry, (entry) => { error.value = entry.error ?? ""; adopt(entry.result); }, { immediate: true });

const identity = computed(() => result.value?.identity ?? null);
const options = computed<CardPick[]>(() =>
  result.value?.match ? [result.value.match, ...result.value.alternates].slice(0, 6) : [],
);
const fromScan = computed(() => chosen.value?.card_id === result.value?.match?.card_id);

function choose(card: CardPick): void {
  chosen.value = card;
  confirmed.value = true;
  searching.value = false;
  added.value = "";
}

let timer = 0;
watch(query, (text) => {
  window.clearTimeout(timer);
  if (text.trim().length < 2) { hits.value = []; return; }
  timer = window.setTimeout(async () => {
    try { hits.value = (await searchCards(text.trim())).results; } catch { hits.value = []; }
  }, 250);
});

async function rescan(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file) return;
  busy.value = true;
  error.value = "";
  try {
    adopt(await identifyOne(await downscaleForUpload(file)));
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Rescan failed.";
  } finally {
    busy.value = false;
    if (fileInput.value) fileInput.value.value = "";
  }
}

async function add(): Promise<void> {
  if (!chosen.value || !variant.value) return;
  busy.value = true;
  try {
    const price = paid.value.trim() === "" ? null : Number(paid.value);
    const item = await addToCollection(chosen.value.card_id, variant.value, {
      quantity: quantity.value,
      condition: condition.value,
      purchase_price: price !== null && Number.isFinite(price) ? price : null,
      purchase_currency: price !== null ? "USD" : null,
    });
    added.value = `Added. You now have ${item.quantity}.`;
    emit("added");
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "Could not add the card.";
  } finally {
    busy.value = false;
  }
}

const CONDITIONS = ["", "Near Mint", "Lightly Played", "Moderately Played", "Heavily Played", "Damaged"];
</script>

<template>
  <article class="flex flex-col gap-3 rounded-xl border p-3">
    <header class="flex items-center gap-2">
      <span class="grid size-7 shrink-0 place-items-center rounded-full bg-foreground text-sm font-semibold text-background">
        {{ entry.slot }}
      </span>
      <span
        class="rounded-full px-2 py-0.5 text-xs font-medium"
        :class="identity?.status === 'exact' ? 'bg-emerald-600 text-white' : identity?.status === 'not_identified' || !identity ? 'bg-destructive text-white' : 'bg-amber-500 text-black'"
      >
        {{ error && !result ? "Failed" : identityLabel(identity) }}
      </span>
      <span v-if="entry.inferred" class="text-xs text-muted-foreground">pocket position estimated</span>
      <span v-if="duplicateSlots?.length" class="ml-auto text-xs text-muted-foreground">
        same card as slot {{ duplicateSlots.join(", ") }}
      </span>
    </header>

    <p v-if="error" class="text-sm text-destructive">{{ error }}</p>

    <div v-if="chosen" class="flex gap-3">
      <CardArt :card="chosen" class="w-20 shrink-0" />
      <div class="min-w-0 flex-1">
        <p class="truncate text-base font-semibold">{{ chosen.name }}</p>
        <p class="text-sm text-muted-foreground">{{ chosen.set.name }} · {{ cardCode(chosen) }}</p>
        <p v-if="!fromScan" class="text-xs text-muted-foreground">Chosen by you</p>
        <template v-if="fromScan">
          <p v-for="reason in identity?.reasons" :key="reason" class="text-xs text-amber-700 dark:text-amber-400">
            {{ reason }}
          </p>
        </template>
      </div>
    </div>
    <ul v-if="fromScan || !chosen" class="list-disc pl-5 text-xs text-muted-foreground">
      <li v-for="step in identity?.follow_ups" :key="step">{{ step }}</li>
    </ul>

    <!-- Identity not yet settled: the user confirms or picks; nothing is chosen for them. -->
    <div v-if="chosen && !confirmed" class="flex flex-col gap-2">
      <p class="text-sm font-medium">Is this the card?</p>
      <div class="flex flex-wrap gap-2">
        <button
          v-for="option in options"
          :key="option.card_id"
          type="button"
          class="flex items-center gap-2 rounded-lg border p-1.5 pr-3 text-left text-sm hover:bg-accent"
          @click="choose(option)"
        >
          <CardArt :card="option" lazy class="w-8" />
          <span>{{ option.name }}<br /><span class="text-xs text-muted-foreground">{{ option.set.name }} · {{ cardCode(option) }}</span></span>
        </button>
      </div>
    </div>

    <template v-if="chosen && confirmed">
      <VariantPicker :key="chosen.card_id" v-model="variant" :card-id="chosen.card_id" :hints="fromScan ? identity?.variant : undefined" />
      <ValuationPanel v-if="variant" :card-id="chosen.card_id" :variant="variant">
        <a :href="detailHash(chosen.card_id, variant)" class="underline underline-offset-2">Sales &amp; details</a>
      </ValuationPanel>
      <div class="flex flex-wrap items-end gap-2">
        <label class="text-xs text-muted-foreground">Qty
          <Input v-model.number="quantity" type="number" min="1" max="999" class="w-16" />
        </label>
        <label class="text-xs text-muted-foreground">Condition (your judgement)
          <select v-model="condition" class="block h-9 rounded-md border bg-background px-2 text-sm text-foreground">
            <option v-for="c in CONDITIONS" :key="c" :value="c">{{ c || "Not set" }}</option>
          </select>
        </label>
        <label class="text-xs text-muted-foreground">Paid (USD)
          <Input v-model="paid" inputmode="decimal" placeholder="optional" class="w-24" />
        </label>
        <Button :disabled="!variant || busy" @click="add">Add to collection</Button>
      </div>
      <p v-if="!variant" class="text-xs text-muted-foreground">Confirm the variant above to see pricing and add the card.</p>
      <p v-if="added" class="text-sm text-emerald-700 dark:text-emerald-400">{{ added }}</p>
    </template>

    <footer class="flex flex-wrap gap-3 text-sm">
      <button type="button" class="underline underline-offset-2" @click="searching = !searching">
        {{ chosen ? "Wrong card? Search" : "Search manually" }}
      </button>
      <button v-if="chosen && confirmed && !fromScan || (confirmed && identity?.status !== 'exact' && options.length > 1)" type="button" class="underline underline-offset-2" @click="confirmed = false">
        Show candidates
      </button>
      <label class="cursor-pointer underline underline-offset-2">
        {{ busy ? "Working…" : "Rescan this card" }}
        <input ref="fileInput" type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @change="rescan" />
      </label>
    </footer>

    <div v-if="searching" class="flex flex-col gap-2">
      <Input v-model="query" placeholder="Name, optionally a number: charizard 4" autofocus />
      <button
        v-for="hit in hits"
        :key="hit.card_id"
        type="button"
        class="flex items-center gap-2 rounded-lg border p-1.5 text-left text-sm hover:bg-accent"
        @click="choose(hit)"
      >
        <CardArt :card="hit" lazy class="w-8" />
        <span>{{ hit.name }} <span class="text-xs text-muted-foreground">{{ hit.set.name }} · {{ cardCode(hit) }}</span></span>
      </button>
      <p v-if="query.trim().length >= 2 && !hits.length" class="text-xs text-muted-foreground">No cards found.</p>
    </div>
  </article>
</template>
