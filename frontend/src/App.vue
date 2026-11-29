<script setup lang="ts">
import { ref } from "vue";

import AppHeader from "@/components/AppHeader.vue";
import CardDetailView from "@/components/card/CardDetailView.vue";
import CollectionView from "@/components/collection/CollectionView.vue";
import ScanView from "@/components/scan/ScanView.vue";
import ConnectView from "@/components/settings/ConnectView.vue";
import DownloadView from "@/components/settings/DownloadView.vue";
import SettingsView from "@/components/settings/SettingsView.vue";
import UploadView from "@/components/upload/UploadView.vue";
import { provideCollection } from "@/composables/useCollection";
import { useView } from "@/composables/useView";
import { deviceMode, needsSetup } from "@/lib/server";

const setup = ref(needsSetup());
// Device mode needs its card data loaded before any screen can work.
const preparing = ref(deviceMode());
const collection = provideCollection();
const route = useView();

function connected(): void {
  setup.value = false;
  void collection.refresh();
}
</script>

<template>
  <ConnectView v-if="setup" @connected="connected" />
  <DownloadView
    v-else-if="preparing"
    @ready="
      preparing = false;
      collection.refresh();
    "
  />
  <!-- The scanner is a fixed-height viewfinder; the other screens scroll. All leave room for the tab bar. -->
  <div
    v-else
    class="flex flex-col pb-[calc(4rem+env(safe-area-inset-bottom))]"
    :class="route.view === 'scan' ? 'h-dvh overflow-hidden' : 'min-h-dvh'"
  >
    <AppHeader :view="route.view" :count="collection.totalCards.value" />
    <ScanView v-if="route.view === 'scan'" />
    <UploadView v-else-if="route.view === 'upload'" />
    <SettingsView v-else-if="route.view === 'settings'" />
    <CardDetailView
      v-else-if="route.view === 'card' && route.cardId && route.variant"
      :key="route.cardId + JSON.stringify(route.variant)"
      :card-id="route.cardId"
      :variant="route.variant"
    />
    <CollectionView v-else />
  </div>
</template>
