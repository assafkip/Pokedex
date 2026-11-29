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

Not in device mode yet: burst capture, name reading, and Japanese or Chinese cards.

Data layer: `frontend/src/local/` (`db.ts` IndexedDB storage, `backend.ts`, `pricing.ts`,
`matcher.ts`, `engine.ts`). The pricing and title-matching rules pass the same cases as the server
tests. `python main.py export-mobile` writes the whole data bundle, models included, to
`data/mobile/` (152 MB for 23,732 English cards).

### Delivering the card data

**Decision (2026-11-29): bundle the card data inside the app and refresh it with app updates,**
as the apps that document their approach do (PokéCardex keeps everything on the device; Delver
ships its database with app releases). `npm run sync` builds the app and copies `data/mobile` into
it; bundled data starts without any download prompt. The download-on-first-run path remains
available through `VITE_DATA_URL`.

- **Bundled in the app** (what the test build does): copy `data/mobile` to
  `frontend/dist-native/data` before `npx cap sync`. No hosting at all; the app is about 160 MB.
- **Downloaded on first run:** host the same folder as static files (for example a GitHub release)
  and build with `VITE_DATA_URL=<that address>/`. Smaller install, and new sets ship without an
  app update.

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
