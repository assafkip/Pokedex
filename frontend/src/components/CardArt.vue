<script setup lang="ts">
import { cn } from "cn";
import { ref, watch, type HTMLAttributes } from "vue";

import { cardArtUrl, cardImageUrl, type CandidateOut } from "@/lib/api";
import { deviceMode } from "@/lib/server";

const props = defineProps<{
  card: Pick<CandidateOut, "card_id" | "image_url">;
  /** Defer loading until the art nears the viewport (long lists). */
  lazy?: boolean;
  class?: HTMLAttributes["class"];
}>();

// Try the image CDN first, then the server's own copy (when there is a server), then a placeholder.
const lastStage = deviceMode() ? 1 : 2;
const stage = ref(0);
watch(
  () => props.card.card_id,
  () => {
    stage.value = 0;
  },
);

function source(): string {
  return stage.value === 0 ? cardArtUrl(props.card) : cardImageUrl(props.card.card_id);
}
</script>

<template>
  <!-- Decorative: the card's name and set are always printed next to its art. -->
  <span
    :class="
      cn(
        'card-art block aspect-[63/88] overflow-hidden rounded-[4.5%/3.2%] bg-muted',
        props.class,
      )
    "
  >
    <img
      v-if="stage < lastStage && source()"
      :key="stage"
      :src="source()"
      alt=""
      :loading="lazy ? 'lazy' : undefined"
      decoding="async"
      class="size-full object-cover"
      @error="stage += 1"
    />
  </span>
</template>
