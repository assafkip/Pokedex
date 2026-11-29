<script setup lang="ts">
/** Photo scanning: one card, several loose cards, or a nine-pocket binder page. */
import { computed, onBeforeUnmount, ref } from "vue";

import ResultCard from "@/components/results/ResultCard.vue";
import { useCollection } from "@/composables/useCollection";
import { identifyBatch, identifyOne, type BatchCard, type BatchResponse } from "@/lib/app";
import { downscaleForUpload } from "@/lib/image";
import { deviceMode } from "@/lib/server";

type Mode = "single" | "multi" | "binder";
const MODES: { id: Mode; label: string; hint: string }[] = [
  { id: "single", label: "Single card", hint: "One card, filling most of the photo." },
  { id: "multi", label: "Multiple cards", hint: "Up to nine cards, not overlapping, on a plain contrasting surface." },
  { id: "binder", label: "Binder page", hint: "One nine-pocket page, square-on, with as little glare as possible." },
];
/** Nine cards share one photo, so batch uploads keep more pixels than a single card needs. */
const BATCH_MAX_SIDE = 3200;

const collection = useCollection();
const mode = ref<Mode>("single");
/** On-device scanning handles one card per photo for now. */
const singleOnly = deviceMode();
const busy = ref(false);
const error = ref("");
const photoUrl = ref("");
const batch = ref<BatchResponse | null>(null);
const cards = ref<BatchCard[]>([]);

const hint = computed(() => MODES.find((m) => m.id === mode.value)?.hint ?? "");

function duplicatesOf(slot: number): number[] {
  const group = batch.value?.duplicates.find((d) => d.slots.includes(slot));
  return group ? group.slots.filter((s) => s !== slot) : [];
}

function points(card: BatchCard): string {
  return card.box.map(([x, y]) => `${x * 100},${y * 100}`).join(" ");
}

async function onFile(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  busy.value = true;
  error.value = "";
  batch.value = null;
  cards.value = [];
  if (photoUrl.value) URL.revokeObjectURL(photoUrl.value);
  photoUrl.value = URL.createObjectURL(file);
  try {
    if (mode.value === "single") {
      const result = await identifyOne(await downscaleForUpload(file));
      cards.value = [{ slot: 1, box: [], inferred: false, result }];
    } else {
      const data = await identifyBatch(await downscaleForUpload(file, BATCH_MAX_SIDE), mode.value);
      batch.value = data;
      cards.value = data.cards;
    }
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "The scan failed.";
  } finally {
    busy.value = false;
  }
}

onBeforeUnmount(() => photoUrl.value && URL.revokeObjectURL(photoUrl.value));
</script>

<template>
  <main class="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
    <h1 class="text-2xl font-bold tracking-tight">Scan from a photo</h1>
    <div class="grid grid-cols-3 gap-2" role="tablist" aria-label="Scan mode">
      <button
        v-for="option in MODES"
        :key="option.id"
        type="button"
        role="tab"
        :aria-selected="mode === option.id"
        class="chip px-2 disabled:opacity-40"
        :disabled="singleOnly && option.id !== 'single'"
        @click="mode = option.id"
      >
        {{ option.label }}
      </button>
    </div>
    <p class="text-sm text-muted-foreground">{{ hint }}</p>
    <p v-if="singleOnly" class="text-xs text-muted-foreground">
      Multi-card and binder-page scanning are not available on this device yet.
    </p>

    <div class="grid grid-cols-2 gap-3">
      <label class="btn-holo cursor-pointer" :aria-disabled="busy">
        Take photo
        <input type="file" accept="image/*" capture="environment" class="sr-only" :disabled="busy" @change="onFile" />
      </label>
      <label class="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full border bg-secondary/70 px-6 font-semibold" :class="busy ? 'opacity-50' : ''">
        Choose image
        <input type="file" accept="image/*" class="sr-only" :disabled="busy" @change="onFile" />
      </label>
    </div>

    <p v-if="busy" class="text-sm" role="status">Scanning…</p>
    <p v-if="error" class="text-sm text-destructive" role="alert">{{ error }}</p>

    <div v-if="photoUrl && (batch || busy)" class="relative overflow-hidden rounded-2xl border">
      <img :src="photoUrl" alt="The scanned photo" class="block w-full" />
      <svg v-if="batch" viewBox="0 0 100 100" preserveAspectRatio="none" class="absolute inset-0 size-full">
        <polygon
          v-for="card in batch.cards"
          :key="card.slot"
          :points="points(card)"
          fill="none"
          :stroke="card.inferred ? '#ffd166' : '#4fd8e8'"
          :stroke-dasharray="card.inferred ? '1.5 1' : undefined"
          stroke-width="0.6"
          vector-effect="non-scaling-stroke"
          style="stroke-width: 3px"
        />
      </svg>
      <template v-if="batch">
        <span
          v-for="card in batch.cards"
          :key="card.slot"
          class="absolute grid size-7 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-[image:var(--holo)] text-sm font-bold text-[oklch(0.18_0.05_285)] shadow-lg"
          :style="{ left: `${card.box[0][0] * 100}%`, top: `${card.box[0][1] * 100}%` }"
        >
          {{ card.slot }}
        </span>
      </template>
    </div>

    <div v-if="batch" class="surface p-4 text-sm" role="status">
      <p class="font-medium">
        {{ batch.detected }} card{{ batch.detected === 1 ? "" : "s" }} detected<template v-if="batch.expected">
          of {{ batch.expected }} pockets</template>.
      </p>
      <p v-if="batch.complete === false" class="text-warn">
        Not every pocket could be located. Empty pockets are normal; if a card is missing below, retake the photo or scan that card on its own.
      </p>
      <p v-if="batch.cards.some((c) => c.inferred)" class="text-muted-foreground">
        Dashed boxes are pockets whose position was estimated from the grid.
      </p>
      <p v-if="batch.note" class="text-destructive">{{ batch.note }}</p>
      <p v-if="batch.mode === 'multi' && batch.detected" class="text-muted-foreground">
        Count the boxes against your cards: a card the detector missed is not listed.
      </p>
    </div>

    <ResultCard
      v-for="card in cards"
      :key="card.slot"
      :entry="card"
      :duplicate-slots="duplicatesOf(card.slot)"
      @added="collection.refresh()"
    />
  </main>
</template>
