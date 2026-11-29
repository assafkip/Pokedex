# Running without any server: on-device recognition

Status: **working without a server in a browser engine; not yet run on a phone.** The app has a
device mode in which recognition, the collection, verified sales and prices all run on the device.
It is the default in the store builds.

## What works in device mode (checked 2026-11-29)

The built app was served as static files with no backend and driven in a phone-sized browser:

- First run shows a download screen stating the size (about 150 MB); the card data is then kept in
  the device's cache and later starts skip the download.
- Real listing photos were scanned on-device and identified; variant confirmation, live TCGdex
  prices (fetched directly by the app), adding to the collection and collection totals all worked.
- The collection survived a reload. Settings offers a full backup file and restore.
- The only outside hosts contacted were `api.tcgdex.net` and `assets.tcgdex.net`.
- An Android debug build with the card data bundled inside it compiled (163 MB). It has not been
  installed on a phone.

Multi-card and binder-page scanning also run on the device. On 15 generated binder pages and 15
loose-card photos (full English index, browser engine): every labelled card was found (120 of 120
and 55 of 55), the correct card ranked first for 119 and 54, none was shown as exact while wrong,
and no empty pocket was shown as a card. A binder page took about 12 to 16 seconds on one thread
of a shared cloud CPU.

Not in device mode yet: burst capture and name reading.

### Language packs

English is the base data. Japanese, Traditional Chinese and Simplified Chinese are optional packs
under `packs/<lang>/`, listed in the base manifest and switched on in Settings.

| Pack | Cards | Download | Cards with a picture to show |
| --- | --- | --- | --- |
| Japanese | 28,936 | 26 MB | 3,882 |
| Traditional Chinese | 14,362 | 13 MB | 2,145 |
| Simplified Chinese | 13,472 | 12 MB | 0 |

- Build: `python scripts/fetch_language_cards.py`, then `python scripts/build_language_packs.py`.
  `export-mobile` keeps the pack listing when the base data is rebuilt.
- Checked in a browser engine with hosted data: the base download fetched no pack files; adding
  Japanese fetched exactly its three files; a real Japanese listing photo that matched an English
  print before then matched the Japanese print (flagged for confirmation); an English photo still
  came back exact; removing the pack left none of its files on the device.
- Accuracy with all packs on is in EVALUATION.md (four-language run). With a pack on, a scan takes
  longer whenever another language's print looks close (English: 2.9 s against 1.8 s).
- Artwork fingerprints stay in half precision in memory and are decoded only for the few rows a
  scan needs, which roughly halves the memory extra languages cost.
- The pictures used to fingerprint these languages are research-only; the open legal question
  about distributing fingerprints applies to the packs too. No price source exists for Chinese.

Data layer: `frontend/src/local/` (`db.ts` IndexedDB storage, `backend.ts`, `pricing.ts`,
`matcher.ts`, `engine.ts`). The pricing and title-matching rules pass the same cases as the server
tests. `python main.py export-mobile` writes the whole data bundle, models included, to
`data/mobile/` (152 MB for 23,732 English cards).

### Delivering the card data

**Decision (revised 2026-11-29): host the card data outside the app** so the store download is
small and the data can be refreshed without an app update. Bundling remains possible.

| | Data hosted (chosen) | Data bundled |
| --- | --- | --- |
| Android app size (debug build, measured) | 19.5 MB | 144 MB |
| First run | Downloads 141 MB once, with the size shown first | Starts at once |
| New sets | Publish new files; the app offers an update and fetches only changed files | New app release |
| Needs | A static file host that allows cross-origin downloads | Nothing |

How it works:

- `python main.py export-mobile` writes the data folder; its manifest lists every file with size
  and SHA-256.
- Build the app with `VITE_DATA_URL=<address of that folder>/`.
- The app stores each file on the device under its hash. Later starts contact the host only when
  the user taps "Check for new card data" in Settings (or on a fresh install).
- Checked in a browser engine with the data on a separate origin: first download fetched all seven
  files; a restart fetched nothing; after publishing a changed catalogue the app offered a 3 MB
  update and fetched only `cards.json`.

Hosts (the app runs in a web view, so the host must send cross-origin headers):

| Host | Cross-origin downloads | Status |
| --- | --- | --- |
| Hugging Face Hub | Yes | VERIFIED 2026-11-29 (header returned for the app's origin) |
| GitHub Releases | No header on the download | VERIFIED 2026-11-29: not usable directly |
| Cloudflare R2, GitHub Pages | Expected to work | UNVERIFIED |

Publishing the folder is distribution under the publisher's name; the open legal question about
fingerprints made from card pictures applies. The files stay on the phone after download
(about 160 MB of storage): recognising cards without a server requires them there.

To bundle instead: build without `VITE_DATA_URL` and run `npm run sync`, which copies
`data/mobile` into the app (language packs only with `BUNDLE_PACKS=1`).

### Making the data smaller

| Change | Saves | Effect on the 162 real photos | Status |
| --- | --- | --- | --- |
| Fingerprints stored as signed bytes at one fixed scale | 18 MB of the English data; half of every language pack; a quarter of the memory of 32-bit floats | Identical: 139 correct, 73 exact, none wrong; top scores within 0.0013 | **Adopted** |
| 8-bit image model | 64 MB | 132 instead of 135 correct (picture alone) | Not adopted |
| Drop the artwork fingerprints | a further 9 MB | 135 instead of 139 correct (picture alone) | Not adopted |
| English-only text model (7.8 MB) in place of the multilingual one (21.2 MB) | 13 MB | Untested; would rule out the language packs | Not adopted |
| Phone's built-in text reading in place of both text models | 31 MB of download | Untested; adds about 38 MB to the iPhone app | Untested |

Current sizes: English base 141 MB (model 88, text models 31, fingerprints 18, card details 3);
Japanese pack 26 MB; Traditional Chinese 13 MB; Simplified Chinese 12 MB.

### Live camera

The Scan screen was run in device mode with a simulated camera showing a real card photo: the card
was captured automatically and identified as an exact match 1.9 s after the camera started, and
saving it added it to the collection. A real phone camera has not been tried.

## Smaller model test (2026-11-29): not adopted

The image model was converted to 8-bit weights and the whole 23,732-card index rebuilt with it.

| | Full-precision model | 8-bit model |
| --- | --- | --- |
| File size | 88 MB | 23 MB |
| Speed on 64 cards (server CPU) | 7.9 s | 5.0 s |
| Correct card first, picture alone, 162 real photos | 135 | 132 |

The 8-bit model saves about 65 MB and is roughly 1.6 times faster, at a cost of 3 more misses in
162. Accuracy is the stated priority, so the full-precision model stays. Revisit if phone speed or
app size turns out to be a problem in practice.

## What still has to be built

1. ~~Card detection and straightening~~ (done for one card; multi-card and binder not ported).
2. ~~Number reading on the device~~ (done; name reading not ported).
3. ~~Matching and verdict rules~~ (done in simplified form; hashes and set symbol not ported).
4. ~~Collection, sales and price cache in on-device storage, with backup export/import~~ (done).
5. ~~Pricing fetched from TCGdex by the app; the comparable-sale rules ported~~ (done).
6. ~~A fingerprint export command~~ (done) and a published download location.
7. The evaluation harness pointed at the on-device code, and tests on real phones.

Risks: app download size (model plus fingerprints, roughly 40–110 MB depending on quantization);
speed and memory on older phones; accuracy must be re-measured because the port is new code.
With this design the apps need no connect screen, and store reviewers need no server.
