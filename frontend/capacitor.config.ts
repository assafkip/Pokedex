import type { CapacitorConfig } from "@capacitor/cli";

const config: CapacitorConfig = {
  // Reverse-domain id: must be unique in both stores and cannot change after
  // the first release. Replace with a domain you control before submitting.
  appId: "app.holofolio.scanner",
  appName: "Holofolio",
  webDir: "dist-native",
  backgroundColor: "#141127",
  ios: { contentInset: "never" },
  android: { backgroundColor: "#141127" },
};

export default config;
