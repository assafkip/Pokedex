<script setup lang="ts">
/** Server connection, data export, and the things a store listing requires an app to say. */
import { onMounted, ref } from "vue";

import ConnectView from "@/components/settings/ConnectView.vue";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/app";
import { APP_NAME, APP_VERSION, checkServer, forgetServer, isNative, serverToken, serverUrl } from "@/lib/server";

const status = ref("Checking…");
const good = ref(false);
const editing = ref(false);

async function check(): Promise<void> {
  const result = await checkServer(serverUrl(), serverToken());
  good.value = result.ok;
  status.value = result.ok ? `Connected · ${result.cards?.toLocaleString()} cards in the catalogue` : result.message;
}
onMounted(check);

function disconnect(): void {
  if (!window.confirm("Disconnect from this server? Your collection stays on the server.")) return;
  forgetServer();
  window.location.reload();
}

function connected(): void {
  editing.value = false;
  window.location.reload();
}
</script>

<template>
  <ConnectView v-if="editing" @connected="connected" />
  <main v-else class="mx-auto flex w-full max-w-2xl flex-col gap-4 p-4">
    <h1 class="text-2xl font-bold tracking-tight">Settings</h1>

    <section class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">Server</h2>
      <p class="break-all font-medium">{{ serverUrl() || "This server (same address as this page)" }}</p>
      <p class="flex items-center gap-2 text-sm" role="status">
        <span class="size-2.5 rounded-full" :class="good ? 'bg-good' : 'bg-destructive'" />
        {{ status }}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" @click="editing = true">Change server or token</Button>
        <Button v-if="isNative || serverUrl()" variant="outline" size="sm" @click="disconnect">Disconnect</Button>
      </div>
    </section>

    <section class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">Your data</h2>
      <p class="text-sm text-muted-foreground">
        Your collection, recorded sales and scans are stored on your server, not in this app and
        not with the app's publisher. Card data and aggregated prices are fetched by your server
        from TCGdex.
      </p>
      <div><Button variant="secondary" size="sm" @click="downloadCsv()">Export collection (CSV)</Button></div>
    </section>

    <section class="surface flex flex-col gap-2 p-4 text-sm text-muted-foreground">
      <h2 class="label-caps">How values are shown</h2>
      <p>“Verified sale” means a completed sale you looked up and recorded yourself.</p>
      <p>“Estimated market value” is an aggregated market price. It is not a sale and does not reflect your card's condition.</p>
      <p>The app never judges a card's condition or grade from a photo.</p>
    </section>

    <section class="surface flex flex-col gap-2 p-4 text-sm text-muted-foreground">
      <h2 class="label-caps">About</h2>
      <p class="text-foreground">{{ APP_NAME }} {{ APP_VERSION }}</p>
      <p>
        An unofficial fan-made tool. Not affiliated with, endorsed or sponsored by Nintendo,
        Creatures Inc., GAME FREAK inc. or The Pokémon Company. Pokémon and Pokémon character names
        are trademarks of Nintendo. Card images belong to their respective owners.
      </p>
      <p>Recognition is built on the open-source pokeum project (MIT). Card data: TCGdex.</p>
    </section>
  </main>
</template>
