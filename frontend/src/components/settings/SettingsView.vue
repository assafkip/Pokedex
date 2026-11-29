<script setup lang="ts">
/** Server connection, data export, and the things a store listing requires an app to say. */
import { onMounted, ref } from "vue";

import ConnectView from "@/components/settings/ConnectView.vue";
import { Button } from "@/components/ui/button";
import { downloadCsv, saveFile } from "@/lib/app";
import { APP_NAME, APP_VERSION, checkServer, deviceMode, forgetServer, isNative, serverToken, serverUrl, setMode } from "@/lib/server";
import {
  checkForUpdate, dataBundled, dataInfo, downloadData, languagePacks, setLanguagePack,
  type DataUpdate, type PackChoice, type Progress,
} from "@/local/engine";

const status = ref("Checking…");
const good = ref(false);
const editing = ref(false);

const onDevice = deviceMode();
const info = dataInfo();
const backupNote = ref("");
const update = ref<DataUpdate | null>(null);
const updateNote = ref(dataBundled ? "Card data is part of the app and is refreshed with app updates." : "");
const megabytes = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`;

const packs = ref<PackChoice[]>(languagePacks());
const packNote = ref("");
const packBusy = ref("");

async function togglePack(pack: PackChoice): Promise<void> {
  if (pack.enabled && !window.confirm(`Remove ${pack.name} cards from this device? Cards already in your collection stay listed.`)) return;
  packBusy.value = pack.lang;
  packNote.value = pack.enabled ? `Removing ${pack.name}…` : `Getting ${pack.name} ready…`;
  try {
    await setLanguagePack(pack.lang, !pack.enabled, (p: Progress) => {
      packNote.value = `Downloading ${pack.name}… ${megabytes(p.loaded)} of ${megabytes(p.total)}`;
    });
    window.location.reload();
  } catch (cause) {
    packBusy.value = "";
    packNote.value = cause instanceof Error ? cause.message : "That did not work. Nothing was changed.";
  }
}

async function lookForUpdate(): Promise<void> {
  if (dataBundled) return;
  updateNote.value = "Checking…";
  update.value = await checkForUpdate();
  updateNote.value = update.value ? "" : "Card data is up to date.";
}

async function applyUpdate(): Promise<void> {
  if (!update.value) return;
  try {
    await downloadData(update.value.manifest, (p: Progress) => {
      updateNote.value = `Downloading… ${megabytes(p.loaded)} of ${megabytes(p.total)}`;
    });
    window.location.reload();
  } catch (cause) {
    updateNote.value = cause instanceof Error ? cause.message : "The update failed. Your current data is unchanged.";
  }
}

async function backup(): Promise<void> {
  const { backupJson } = await import("@/local/backend");
  saveFile(`holofolio-backup-${new Date().toISOString().slice(0, 10)}.json`, "application/json", await backupJson());
}

async function restore(event: Event): Promise<void> {
  const file = (event.target as HTMLInputElement).files?.[0];
  if (!file || !window.confirm("Replace everything on this device with the backup?")) return;
  try {
    const { restoreJson } = await import("@/local/backend");
    await restoreJson(await file.text());
    backupNote.value = "Backup restored.";
  } catch (cause) {
    backupNote.value = cause instanceof Error ? cause.message : "That file could not be restored.";
  }
}

function useDevice(): void {
  setMode("device");
  window.location.reload();
}

async function check(): Promise<void> {
  if (onDevice) {
    await lookForUpdate();
    return;
  }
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

    <section v-if="onDevice" class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">On this device</h2>
      <p class="flex items-center gap-2 text-sm">
        <span class="size-2.5 rounded-full bg-good" />
        Cards are recognised on this device. No server is used.
      </p>
      <p v-if="info" class="text-sm text-muted-foreground">
        Card data: {{ info.rows.toLocaleString() }} cards, built {{ info.built_at.slice(0, 10) }}.
      </p>
      <div v-if="update" class="rounded-xl border bg-background/50 p-3 text-sm">
        <p class="font-medium">
          Newer card data is available ({{ update.manifest.rows.toLocaleString() }} cards, built
          {{ update.manifest.built_at.slice(0, 10) }}).
        </p>
        <p class="text-muted-foreground">Download size: {{ megabytes(update.bytes) }}. Only changed files are fetched.</p>
        <Button class="mt-2" size="sm" @click="applyUpdate">Update card data</Button>
      </div>
      <p v-if="updateNote" class="text-sm text-muted-foreground" role="status">{{ updateNote }}</p>
      <div v-if="!dataBundled && !update">
        <Button variant="secondary" size="sm" @click="lookForUpdate">Check for new card data</Button>
      </div>
      <div><Button variant="outline" size="sm" @click="editing = true">Use my own server instead</Button></div>
    </section>
    <section v-else class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">Server</h2>
      <p class="break-all font-medium">{{ serverUrl() || "This server (same address as this page)" }}</p>
      <p class="flex items-center gap-2 text-sm" role="status">
        <span class="size-2.5 rounded-full" :class="good ? 'bg-good' : 'bg-destructive'" />
        {{ status }}
      </p>
      <div class="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" @click="editing = true">Change server or token</Button>
        <Button v-if="isNative || serverUrl()" variant="outline" size="sm" @click="disconnect">Disconnect</Button>
        <Button variant="outline" size="sm" @click="useDevice">Run on this device instead</Button>
      </div>
    </section>

    <section v-if="onDevice && packs.length" class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">Languages</h2>
      <p class="text-sm text-muted-foreground">
        English cards are always included. Add another language only if you collect it: each one is
        an extra download and makes every scan a little slower.
      </p>
      <ul class="flex flex-col divide-y">
        <li v-for="pack in packs" :key="pack.lang" class="flex items-center gap-3 py-2">
          <div class="min-w-0 flex-1">
            <p class="font-medium">{{ pack.name }}</p>
            <p class="text-xs text-muted-foreground">
              {{ pack.rows.toLocaleString() }} cards · {{ megabytes(pack.bytes) }} ·
              {{ pack.with_picture ? `${pack.with_picture.toLocaleString()} with a picture` : "no card pictures available" }}
            </p>
          </div>
          <Button :variant="pack.enabled ? 'outline' : 'secondary'" size="sm" :disabled="packBusy !== ''" @click="togglePack(pack)">
            {{ pack.enabled ? "Remove" : "Add" }}
          </Button>
        </li>
      </ul>
      <p class="text-xs text-muted-foreground">
        Chinese cards often come back as “choose the print”: Simplified and Traditional prints look
        alike and the app does not guess. No price source is available for Chinese cards.
      </p>
      <p v-if="packNote" class="text-sm" role="status">{{ packNote }}</p>
    </section>

    <section class="surface flex flex-col gap-3 p-4">
      <h2 class="label-caps">Your data</h2>
      <p v-if="onDevice" class="text-sm text-muted-foreground">
        Your collection and recorded sales are stored only on this device. Photos you scan never
        leave it. Card pictures and aggregated prices are fetched from TCGdex. Removing the app
        removes your collection, so keep a backup.
      </p>
      <p v-else class="text-sm text-muted-foreground">
        Your collection, recorded sales and scans are stored on your server, not in this app and
        not with the app's publisher. Card data and aggregated prices are fetched by your server
        from TCGdex.
      </p>
      <div class="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" @click="downloadCsv()">Export collection (CSV)</Button>
        <template v-if="onDevice">
          <Button variant="secondary" size="sm" @click="backup">Back up everything</Button>
          <label class="inline-flex h-8 cursor-pointer items-center rounded-md border px-3 text-sm font-medium">
            Restore a backup
            <input type="file" accept="application/json,.json" class="sr-only" @change="restore" />
          </label>
        </template>
      </div>
      <p v-if="backupNote" class="text-sm" role="status">{{ backupNote }}</p>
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
