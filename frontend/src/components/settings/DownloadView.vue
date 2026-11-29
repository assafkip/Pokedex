<script setup lang="ts">
/** First run in device mode: download the card data, with the size stated and a progress bar. */
import { computed, onMounted, ref } from "vue";

import BrandLogo from "@/components/BrandLogo.vue";
import { APP_NAME } from "@/lib/server";
import { dataBundled, dataDownloaded, downloadSize, loadEngine, type Progress } from "@/local/engine";

const emit = defineEmits<{ ready: [] }>();

const state = ref<"checking" | "ask" | "loading" | "failed">("checking");
const progress = ref<Progress | null>(null);
const message = ref("");
const size = ref<number | null>(null);
const megabytes = (n: number) => `${Math.round(n / 1e6)} MB`;
const percent = computed(() =>
  progress.value?.total ? Math.min(100, Math.round((progress.value.loaded / progress.value.total) * 100)) : null,
);

async function start(): Promise<void> {
  state.value = "loading";
  message.value = "";
  try {
    await loadEngine((p) => (progress.value = p));
    emit("ready");
  } catch (cause) {
    state.value = "failed";
    message.value = cause instanceof Error ? cause.message : "The download failed.";
  }
}

onMounted(async () => {
  // Shipped inside the app, or already on the device: start straight away, nothing to ask.
  if (dataBundled || (await dataDownloaded())) {
    await start();
    return;
  }
  try {
    size.value = await downloadSize();
  } catch {
    message.value = "The card data cannot be reached right now. Check your connection.";
  }
  state.value = "ask";
});
</script>

<template>
  <main class="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6">
    <div class="flex flex-col items-center gap-3 text-center">
      <BrandLogo class="size-20" />
      <h1 class="holo-text text-4xl font-bold tracking-tight">{{ APP_NAME }}</h1>
      <p class="text-muted-foreground">Scan your cards and keep your collection on this device.</p>
    </div>

    <section class="surface-holo flex flex-col gap-4 p-5">
      <template v-if="state === 'ask' || state === 'failed'">
        <h2 class="text-lg font-semibold">Download card data</h2>
        <p class="text-sm text-muted-foreground">
          To recognise cards without sending your photos anywhere, {{ APP_NAME }} keeps the card
          catalogue and its recognition model on this device. This is a download of
          <strong class="text-foreground">{{ size ? megabytes(size) : "about 150 MB" }}</strong>;
          later updates fetch only what changed. Wi-Fi is recommended.
        </p>
        <p v-if="message" class="text-sm text-destructive" role="alert">{{ message }}</p>
        <button type="button" class="btn-holo" @click="start">
          {{ state === "failed" ? "Try again" : "Download" }}
        </button>
      </template>
      <template v-else>
        <h2 class="text-lg font-semibold">{{ state === "checking" ? "Starting…" : "Getting card data ready…" }}</h2>
        <div class="h-3 overflow-hidden rounded-full bg-secondary" role="progressbar" :aria-valuenow="percent ?? undefined" aria-valuemin="0" aria-valuemax="100">
          <div class="h-full rounded-full bg-[image:var(--holo)] transition-[width]" :style="{ width: `${percent ?? 8}%` }" />
        </div>
        <p class="text-sm text-muted-foreground tabular-nums" role="status">
          <template v-if="progress">
            {{ megabytes(progress.loaded) }} of {{ megabytes(progress.total) }}
          </template>
          <template v-else>Checking what is already on this device…</template>
        </p>
      </template>
    </section>

    <p class="text-center text-xs text-muted-foreground">
      An unofficial fan-made tool. Not affiliated with, endorsed or sponsored by Nintendo, Creatures
      Inc., GAME FREAK inc. or The Pokémon Company.
    </p>
  </main>
</template>
