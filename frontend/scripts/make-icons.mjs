// Generate every icon the web app and the store builds need from resources/icon.svg.
//   node scripts/make-icons.mjs
import { mkdir, writeFile } from "node:fs/promises";
import sharp from "sharp";

const svg = "resources/icon.svg";
const BG = "#141127";

async function png(size, out) {
  await sharp(svg, { density: 300 }).resize(size, size).png().toFile(out);
}

await mkdir("public", { recursive: true });
for (const [size, name] of [
  [64, "pwa-64x64.png"], [192, "pwa-192x192.png"], [512, "pwa-512x512.png"],
  [512, "maskable-icon-512x512.png"], [180, "apple-touch-icon-180x180.png"],
  [167, "apple-touch-icon-167x167.png"], [152, "apple-touch-icon-152x152.png"],
  [32, "favicon-32x32.png"], [16, "favicon-16x16.png"],
]) await png(size, `public/${name}`);
// A PNG named .ico is accepted by every current browser.
await writeFile("public/favicon.ico", await sharp(svg, { density: 300 }).resize(48, 48).png().toBuffer());

// Sources for `npx capacitor-assets generate` (store icons and splash screens).
await png(1024, "resources/icon.png");
await png(1024, "resources/icon-foreground.png");
await sharp({ create: { width: 1024, height: 1024, channels: 4, background: BG } }).png().toFile("resources/icon-background.png");
const mark = await sharp(svg, { density: 300 }).resize(900, 900).png().toBuffer();
for (const name of ["splash.png", "splash-dark.png"]) {
  await sharp({ create: { width: 2732, height: 2732, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: "centre" }]).png().toFile(`resources/${name}`);
}
console.log("icons written");
