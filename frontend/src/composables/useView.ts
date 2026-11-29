/** Which screen is showing, kept in the URL hash. */

import { onScopeDispose, ref, type Ref } from "vue";

import type { Finish, Variant } from "@/lib/app";

export type View = "scan" | "upload" | "collection" | "card" | "settings";

export interface Route {
  view: View;
  /** Set on the card details screen. */
  cardId?: string;
  variant?: Variant;
}

function parse(hash: string): Route {
  if (hash.startsWith("#card/")) {
    const [, id, finish, first, shadowless] = hash.split("/");
    if (id && finish) {
      return {
        view: "card",
        cardId: decodeURIComponent(id),
        variant: {
          finish: finish as Finish,
          first_edition: first === "1",
          shadowless: shadowless === "1",
        },
      };
    }
  }
  if (hash === "#collection") return { view: "collection" };
  if (hash === "#upload") return { view: "upload" };
  if (hash === "#settings") return { view: "settings" };
  return { view: "scan" };
}

/**
 * Follow `#scan` / `#upload` / `#collection` / `#card/<id>/<finish>/<1st>/<shadowless>`.
 *
 * Using the hash makes the platform Back button step between screens instead
 * of closing the installed app, and lets a screen be linked to.
 */
export function useView(): Ref<Route> {
  const route = ref<Route>(parse(window.location.hash));
  const sync = () => {
    route.value = parse(window.location.hash);
  };
  window.addEventListener("hashchange", sync);
  onScopeDispose(() => window.removeEventListener("hashchange", sync));
  return route;
}
