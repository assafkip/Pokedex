<script setup lang="ts">
import BrandLogo from "@/components/BrandLogo.vue";
import type { View } from "@/composables/useView";

defineProps<{
  /** The screen showing; its link is marked as the current page. */
  view: View;
  /** Cards in the collection, shown beside its link once there are any. */
  count: number;
}>();

// Full-height tabs: the active one carries a bar on the header's bottom edge, so the
// current screen is shown by shape as well as colour. Narrow padding on phones keeps
// three tabs plus the GitHub link on one line at 320 px.
const tab =
  "relative inline-flex items-center gap-1.5 whitespace-nowrap rounded-md px-2 text-sm font-medium text-muted-foreground outline-none transition-colors hover:text-foreground focus-visible:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50 sm:px-3 aria-[current=page]:text-foreground after:absolute after:inset-x-2 sm:after:inset-x-3 after:-bottom-px after:h-0.5 after:rounded-full after:bg-foreground after:opacity-0 aria-[current=page]:after:opacity-100";
</script>

<template>
  <header
    class="sticky top-0 z-20 shrink-0 border-b bg-background pt-[env(safe-area-inset-top)]"
  >
    <!-- Full width on purpose: the mark sits at the screen's left edge, the
         tabs at its right, while the content below keeps its centred column. -->
    <div class="flex h-14 w-full items-stretch justify-between px-4 md:px-6">
      <a
        href="#scan"
        aria-label="Go to scanner"
        class="my-auto shrink-0 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
      >
        <BrandLogo variant="symbol" class="size-8" />
      </a>
      <nav aria-label="Main" class="-mr-2 flex items-stretch">
        <a
          href="#scan"
          :class="tab"
          :aria-current="view === 'scan' ? 'page' : undefined"
          >Scan</a
        >
        <a
          href="#upload"
          :class="tab"
          :aria-current="view === 'upload' ? 'page' : undefined"
        >
          Photos
        </a>
        <a
          href="#collection"
          :class="tab"
          :aria-current="view === 'collection' ? 'page' : undefined"
        >
          Collection
          <span v-if="count" class="tabular-nums">
            {{ count }}<span class="sr-only"> cards</span>
          </span>
        </a>
      </nav>
    </div>
  </header>
</template>
