<script setup lang="ts">
import AppHeader from "@/components/AppHeader.vue";
import CardDetailView from "@/components/card/CardDetailView.vue";
import CollectionView from "@/components/collection/CollectionView.vue";
import ScanView from "@/components/scan/ScanView.vue";
import UploadView from "@/components/upload/UploadView.vue";
import { provideCollection } from "@/composables/useCollection";
import { useView } from "@/composables/useView";

const collection = provideCollection();
const route = useView();
</script>

<template>
  <!-- The scanner is a fixed-height viewfinder; the other screens are ordinary scrolling pages. -->
  <div
    class="flex flex-col"
    :class="route.view === 'scan' ? 'h-dvh overflow-hidden' : 'min-h-dvh'"
  >
    <AppHeader :view="route.view" :count="collection.totalCards.value" />
    <ScanView v-if="route.view === 'scan'" />
    <UploadView v-else-if="route.view === 'upload'" />
    <CardDetailView
      v-else-if="route.view === 'card' && route.cardId && route.variant"
      :key="route.cardId + JSON.stringify(route.variant)"
      :card-id="route.cardId"
      :variant="route.variant"
    />
    <CollectionView v-else />
  </div>
</template>
