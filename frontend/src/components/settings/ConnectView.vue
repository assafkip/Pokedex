<script setup lang="ts">
/** First-run screen of the store builds: point the app at the person's own server. */
import { ref } from "vue";

import BrandLogo from "@/components/BrandLogo.vue";
import { Input } from "@/components/ui/input";
import { APP_NAME, checkServer, normaliseUrl, saveServer, serverToken, serverUrl } from "@/lib/server";

const emit = defineEmits<{ connected: [] }>();

const url = ref(serverUrl());
const token = ref(serverToken());
const busy = ref(false);
const message = ref("");

async function connect(): Promise<void> {
  const address = normaliseUrl(url.value);
  if (!address) {
    message.value = "Enter your server's address, for example my-mac.tailnet.ts.net.";
    return;
  }
  busy.value = true;
  message.value = "";
  const result = await checkServer(address, token.value);
  busy.value = false;
  if (!result.ok) {
    message.value = result.message;
    return;
  }
  saveServer(address, token.value);
  emit("connected");
}
</script>

<template>
  <main class="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-6 p-6">
    <div class="flex flex-col items-center gap-3 text-center">
      <BrandLogo class="size-20" />
      <h1 class="holo-text text-4xl font-bold tracking-tight">{{ APP_NAME }}</h1>
      <p class="text-muted-foreground">
        Scan your cards, know the exact printing, and keep your collection on a computer you own.
      </p>
    </div>

    <form class="surface-holo flex flex-col gap-4 p-5" @submit.prevent="connect">
      <h2 class="text-lg font-semibold">Connect to your server</h2>
      <p class="text-sm text-muted-foreground">
        {{ APP_NAME }} works with the free, open-source scanner server running on your own computer.
        Your photos and collection go only to that server.
      </p>
      <label class="flex flex-col gap-1.5 text-sm font-medium">
        Server address
        <Input v-model="url" inputmode="url" autocapitalize="none" autocorrect="off" placeholder="my-mac.tailnet.ts.net" class="field h-12" />
      </label>
      <label class="flex flex-col gap-1.5 text-sm font-medium">
        Access token
        <Input v-model="token" type="password" autocapitalize="none" autocorrect="off" placeholder="From the server's .env file" class="field h-12" />
      </label>
      <p v-if="message" class="text-sm text-destructive" role="alert">{{ message }}</p>
      <button type="submit" class="btn-holo" :disabled="busy">{{ busy ? "Connecting…" : "Connect" }}</button>
    </form>

    <p class="text-center text-xs text-muted-foreground">
      An unofficial fan-made tool. Not affiliated with, endorsed or sponsored by Nintendo, Creatures
      Inc., GAME FREAK inc. or The Pokémon Company.
    </p>
  </main>
</template>
