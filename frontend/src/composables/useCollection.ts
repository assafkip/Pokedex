/** Collection count shared by the header and the screens. The collection itself lives on the server. */

import { inject, provide, ref, type InjectionKey, type Ref } from "vue";

import { listCollection } from "@/lib/app";

export interface CollectionState {
  /** Copies across all entries, as last reported by the server. */
  totalCards: Ref<number>;
  /** Re-read the count from the server; failures leave the last value in place. */
  refresh: () => Promise<void>;
}

const KEY: InjectionKey<CollectionState> = Symbol("collection");

export function provideCollection(): CollectionState {
  const totalCards = ref(0);
  async function refresh(): Promise<void> {
    try {
      totalCards.value = (await listCollection()).summary.copies;
    } catch {
      // Offline or unauthenticated: keep the last known count.
    }
  }
  const state = { totalCards, refresh };
  provide(KEY, state);
  void refresh();
  return state;
}

export function useCollection(): CollectionState {
  const state = inject(KEY);
  if (!state) throw new Error("useCollection() needs provideCollection() in an ancestor");
  return state;
}
