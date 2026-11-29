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
| Japanese | 28,936 | 48 MB | 3,882 |
| Traditional Chinese | 14,362 | 24 MB | 2,145 |
| Simplified Chinese | 13,472 | 22 MB | 0 |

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
| Android app size (debug build, measured) | 19.5 MB | 163 MB |
| First run | Downloads 159 MB once, with the size shown first | Starts at once |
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
`data/mobile` into the app.

### Making the data smaller

| Change | Saves | Effect on accuracy |
| --- | --- | --- |
| 8-bit image model | 64 MB | Measured: 132 instead of 135 correct on 162 real photos; not adopted |
| English-only text model (PP-OCRv5, 7.8 MB) in place of the multilingual one (21.2 MB) | 13 MB | Untested; would rule out Japanese and Chinese text |
| 8-bit fingerprints instead of half-precision | 18 MB | Untested |
| Drop the artwork fingerprints | 18 MB | Untested; the server design uses them to separate look-alikes |
| Phone's built-in text reading in place of both text models | 31 MB of download | Untested; adds about 38 MB to the iPhone app |

Only the first has been measured. Each of the others needs the 162-photo test before adoption.

The current bundle was built from stand-in pictures because the TCGdex image server was down, and
whether a fingerprint file derived from card pictures may be distributed is an open legal question
(see the research report).

## Why a dataset alone is not enough

- Card names, sets, numbers, images and aggregated prices **are** a dataset. TCGdex serves them free
  and allows browser calls, so the phone can fetch them directly. No hosting needed.
- "Which card is in this photo" is a computation. Something must run the image model and compare
  the result with every known card. Either a server does it, or the phone does.
- No free public service was found that identifies a card photo for you. Paid ones exist and would
  break the zero-cost goal and tie the app to a vendor.

## The no-server design

| Piece | Where it runs | Cost |
| --- | --- | --- |
| Image model (DINOv2-small, 85 MB; smaller if quantized) | In the app, via ONNX Runtime | Free |
| Card fingerprints (one file, about 18 MB for the full catalogue at half precision) | Downloaded once by the app from a static file host such as GitHub Releases | Free |
| Card detection, number reading | In the app | Free |
| Card data and aggregated prices | Phone calls TCGdex directly | Free |
| Collection and recorded sales | Stored on the phone, with export/import for backup | Free |

The fingerprint file is built with the existing Python code (`python main.py index build`) on any
computer, or in a free CI job, whenever new sets come out. That is a build step, not a running
server.

## What was measured (2026-11-29)

The same model file was run inside Chromium with ONNX Runtime Web (WebAssembly, one thread) against
a half-precision copy of the 499-card index, on 63 card crops produced by the server pipeline:

| | Server (Python) | In the browser engine |
| --- | --- | --- |
| Correct card ranked first (image match only) | 62 of 63 | 62 of 63 |
| Same answer as the server | — | 63 of 63 |
| Time per card | about 0.25 s | about 0.4 s |
| Model load | — | about 1–2 s |

Caveats: a cloud CPU, not a phone; synthetic test images; 499 cards, not 24,000; image-match signal
only. Similarity scores differ from the server's (for example 0.55 against 0.77 on one crop)
because the browser resizes images differently, so the fingerprint file must be built with the same
resizing the app uses, and the 0.85 "exact" threshold re-checked.

## Built so far (2026-11-29)

- `python main.py export-mobile` writes the phone-format index: `cards.json`, `emb_full.f16`,
  `emb_art.f16` and a manifest. For the full English catalogue (23,732 cards) that is 3.1 MB of card
  details and 18.2 MB per fingerprint file.
- `frontend/src/recognizer/`: a Pillow-matching resize, the encoder wrapper (ONNX Runtime Web) and
  the index search, with unit tests.

Checked in a browser engine on the 162 real listing photos (cards straightened by the server):

| Check | Result |
| --- | --- |
| Fingerprint similarity to the server's, full card and artwork | 1.00000 minimum and median |
| Same top match as the server | 162 of 162 |
| Correct card ranked first on the picture alone | 135 of 162 (83%) |
| Time for both fingerprints | p50 0.9 s, p95 1.3 s (one thread, shared cloud CPU) |
| Search over 23,732 cards | 22 ms |

Then the whole chain from the **raw** photo (detect, straighten, fingerprint, search), also in the
browser engine, against the server on the same 162 photos:

| Check | Result |
| --- | --- |
| Card outline found | 75 photos on the phone code, the same 75 on the server (in the other 87 the card fills the frame and both fall back to a centre crop) |
| Corner position against the server | median 0%, 95th percentile 1.2% of the image diagonal; none over 2% |
| Correct card ranked first, picture alone | 135 of 162, identical to the server's picture-only result; 138 when upside-down is also tried |
| Detection time | about 0.1 s |
| Whole chain per photo | about 1.1 s (one thread, shared cloud CPU) |

### The complete on-device recogniser against the server

`frontend/src/recognizer/recognize.ts` joins detection, straightening, both fingerprints, number
reading and the decision rules. Run in a browser engine on the 162 real listing photos:

| Measure | On-device code | Server |
| --- | --- | --- |
| Correct card ranked first | 139 (86%) | 149 (92%) |
| Correct card in the top five | 144 | 152 |
| Shown as exact | 73 (45%) | 83 (51%) |
| **Exact but wrong** | **0** | **0** |
| Number read correctly (straightened cards) | 81 | 79 |
| Time per photo | p50 2.1 s, p95 3.1 s (one thread, shared cloud CPU) | 0.5 s (four threads) |

The on-device code is 10 cards behind the server. It does not yet use the server's perceptual
hashes, set-symbol match, name reading, sub-pixel corner refit or the retry for sleeves. Text
reading uses the same PP-OCR models as the server (9.9 MB + 21.2 MB, Apache-2.0); the library's
real input size differs from the fork's configured value and was matched to the library.

Nothing here has run on a phone: speed and memory there are unknown.

Files: `geometry.ts`, `detect.ts` (OpenCV.js, Apache-2.0, 13 MB), `resample.ts`, `embedder.ts`,
`search.ts`, `ocr.ts`, `numberText.ts`, `recognize.ts`.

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
