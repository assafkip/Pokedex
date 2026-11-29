<script setup lang="ts">
/** Lets the user state the exact print variant. Nothing the catalogue leaves open is pre-selected. */
import { computed, ref, watch } from "vue";

import {
  cardVariants,
  finishLabel,
  type CardVariants,
  type Finish,
  type Identity,
  type Variant,
} from "@/lib/app";

const props = defineProps<{
  cardId: string;
  /** Hints from the image; shown as a hint, never applied. */
  hints?: Identity["variant"];
}>();

/** The complete variant, or null while something still needs the user's answer. */
const model = defineModel<Variant | null>({ default: null });

const info = ref<CardVariants | null>(null);
const failed = ref(false);
const finish = ref<Finish | null>(null);
const firstEdition = ref<boolean | null>(null);
const shadowless = ref<boolean | null>(null);

watch(
  () => props.cardId,
  async (cardId) => {
    info.value = null;
    failed.value = false;
    finish.value = firstEdition.value = shadowless.value = null;
    try {
      const data = await cardVariants(cardId);
      if (cardId !== props.cardId) return;
      info.value = data;
      if (data.finish_options.length === 1) finish.value = data.finish_options[0];
      if (!data.has_first_edition) firstEdition.value = false;
      if (!data.may_be_shadowless) shadowless.value = false;
    } catch {
      failed.value = true;
    }
  },
  { immediate: true },
);

watch(
  [finish, firstEdition, shadowless],
  () => {
    model.value =
      finish.value !== null && firstEdition.value !== null && shadowless.value !== null
        ? {
            finish: finish.value,
            first_edition: firstEdition.value,
            shadowless: shadowless.value,
          }
        : null;
  },
  { immediate: true },
);

const needsChoice = computed(
  () =>
    info.value !== null &&
    (info.value.finish_options.length > 1 ||
      info.value.has_first_edition ||
      info.value.may_be_shadowless),
);

const chip =
  "rounded-full border px-3 py-1.5 text-sm transition-colors aria-pressed:border-foreground aria-pressed:bg-foreground aria-pressed:text-background";
</script>

<template>
  <p v-if="failed" class="text-sm text-destructive">Could not load this card's variants.</p>
  <div v-else-if="info && needsChoice" class="flex flex-col gap-2">
    <div v-if="info.finish_options.length > 1" class="flex flex-wrap items-center gap-2">
      <span class="w-full text-xs font-medium text-muted-foreground">
        Finish — confirm by tilting the card under a light
        <template v-if="hints?.finish_suggestion">
          (image suggests {{ finishLabel(hints.finish_suggestion).toLowerCase() }})
        </template>
      </span>
      <button
        v-for="option in info.finish_options"
        :key="option"
        type="button"
        :class="chip"
        :aria-pressed="finish === option"
        @click="finish = option"
      >
        {{ finishLabel(option) }}
      </button>
    </div>
    <div v-if="info.has_first_edition" class="flex flex-wrap items-center gap-2">
      <span class="w-full text-xs font-medium text-muted-foreground">
        1st Edition stamp?
        <template v-if="hints?.first_edition_suggestion != null">
          (image suggests {{ hints.first_edition_suggestion ? "yes" : "no" }})
        </template>
      </span>
      <button type="button" :class="chip" :aria-pressed="firstEdition === true" @click="firstEdition = true">
        1st Edition
      </button>
      <button type="button" :class="chip" :aria-pressed="firstEdition === false" @click="firstEdition = false">
        Unlimited
      </button>
    </div>
    <div v-if="info.may_be_shadowless" class="flex flex-wrap items-center gap-2">
      <span class="w-full text-xs font-medium text-muted-foreground">
        Shadowless print?
        <template v-if="hints?.shadowless_suggestion != null">
          (image suggests {{ hints.shadowless_suggestion ? "yes" : "no" }})
        </template>
      </span>
      <button type="button" :class="chip" :aria-pressed="shadowless === true" @click="shadowless = true">
        Shadowless
      </button>
      <button type="button" :class="chip" :aria-pressed="shadowless === false" @click="shadowless = false">
        Shadow
      </button>
    </div>
  </div>
</template>
