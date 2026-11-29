// Copy the exported card data into the native web bundle so the app needs no download.
// Language packs are left out unless BUNDLE_PACKS=1, and the bundled manifest then
// lists only what is really inside the app.
//   npm run bundle-data
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";

const from = "../data/mobile";
const to = "dist-native/data";
if (!existsSync(`${from}/manifest.json`)) {
  console.error("No card data: run `python main.py export-mobile` first.");
  process.exit(1);
}
const withPacks = process.env.BUNDLE_PACKS === "1";
rmSync(to, { recursive: true, force: true });
cpSync(from, to, { recursive: true, filter: (path) => withPacks || !path.includes("/packs") });
const manifest = JSON.parse(readFileSync(`${to}/manifest.json`, "utf8"));
if (!withPacks) delete manifest.packs;
writeFileSync(`${to}/manifest.json`, JSON.stringify(manifest));
console.log(`card data bundled (${manifest.rows} cards${withPacks ? ", with language packs" : ""})`);
