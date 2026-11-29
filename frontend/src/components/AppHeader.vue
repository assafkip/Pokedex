<script setup lang="ts">
import { Camera, Images, Library, Settings } from "@lucide/vue";

import BrandLogo from "@/components/BrandLogo.vue";
import type { View } from "@/composables/useView";

defineProps<{
  /** The screen showing; its tab is marked as the current page. */
  view: View;
  /** Cards in the collection. */
  count: number;
}>();

const TABS = [
  { id: "scan", label: "Scan", icon: Camera },
  { id: "upload", label: "Photos", icon: Images },
  { id: "collection", label: "Collection", icon: Library },
  { id: "settings", label: "Settings", icon: Settings },
] as const;
</script>

<template>
  <header
    class="sticky top-0 z-20 flex shrink-0 items-center justify-between border-b bg-background/85 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md"
  >
    <a href="#scan" class="flex h-13 items-center rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50">
      <BrandLogo wordmark class="size-8" />
    </a>
    <a
      v-if="count"
      href="#collection"
      class="rounded-full border bg-secondary/70 px-3 py-1 text-sm font-medium tabular-nums"
    >
      {{ count }} card{{ count === 1 ? "" : "s" }}
    </a>
  </header>

  <!-- Thumb-reach navigation: fixed to the bottom edge, above the home indicator. -->
  <nav
    aria-label="Main"
    class="fixed inset-x-0 bottom-0 z-30 border-t bg-background/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md"
  >
    <ul class="mx-auto grid max-w-2xl grid-cols-4">
      <li v-for="tab in TABS" :key="tab.id">
        <a
          :href="`#${tab.id}`"
          :aria-current="view === tab.id || (tab.id === 'collection' && view === 'card') ? 'page' : undefined"
          class="group flex h-16 flex-col items-center justify-center gap-1 text-xs font-medium text-muted-foreground outline-none aria-[current=page]:text-foreground"
        >
          <span
            class="grid h-8 w-14 place-items-center rounded-full transition-colors group-aria-[current=page]:bg-[image:var(--holo)] group-aria-[current=page]:text-[oklch(0.18_0.05_285)]"
          >
            <component :is="tab.icon" class="size-5" aria-hidden="true" />
          </span>
          {{ tab.label }}
        </a>
      </li>
    </ul>
  </nav>
</template>
