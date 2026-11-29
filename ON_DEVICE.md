# Running without any server: on-device recognition

Status: **the matcher is built and verified; detection, number reading and storage are not.** The
shipped apps still need the Python server.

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

The server's full pipeline scores 149 of 162 on the same photos, so number reading and the other
signals account for the remaining 14 cards. Nothing here has run on a phone.

## What still has to be built

1. Card detection and straightening in the app (port of `app/vision`).
2. Number and name reading on the device (ONNX OCR models, or the phone's built-in text
   recognition).
3. The matching and verdict rules in TypeScript (port of fusion and `verdict.py`).
4. Collection, sales and price cache in on-device storage, with backup export/import.
5. Pricing fetched from TCGdex by the app; the comparable-sale rules ported.
6. ~~A fingerprint export command~~ (done) and a published download location.
7. The evaluation harness pointed at the on-device code, and tests on real phones.

Risks: app download size (model plus fingerprints, roughly 40–110 MB depending on quantization);
speed and memory on older phones; accuracy must be re-measured because the port is new code.
With this design the apps need no connect screen, and store reviewers need no server.
