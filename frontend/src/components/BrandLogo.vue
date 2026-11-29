<script setup lang="ts">
import type { HTMLAttributes } from "vue";

import logo from "@/assets/logo.svg";
import { APP_NAME } from "@/lib/server";

defineProps<{
  /** Show the wordmark beside the mark. */
  wordmark?: boolean;
  class?: HTMLAttributes["class"];
}>();
</script>

<template>
  <span class="inline-flex items-center gap-2">
    <img :src="logo" alt="" :class="$props.class" />
    <span v-if="wordmark" class="holo-text text-lg font-bold tracking-tight">{{ APP_NAME }}</span>
    <span v-else class="sr-only">{{ APP_NAME }}</span>
  </span>
</template>
