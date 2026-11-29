import { createApp } from "vue";

import App from "./App.vue";
import "./index.css";
import { isNative } from "./lib/server";

// Installed web app: register the service worker so new deploys activate on the
// next launch. The store builds ship their files inside the app and need none.
if (!isNative && import.meta.env.MODE !== "native") {
  void import("virtual:pwa-register").then(({ registerSW }) => registerSW({ immediate: true }));
}

createApp(App).mount("#app");
