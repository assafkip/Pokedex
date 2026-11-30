# Handoff: continuing this project in a new account or session

Written 2026-11-30. Everything needed to continue is in this repository **except** the items in
"What is not in the repository", which must be rebuilt.

## Where the work is

- Repository: `assafkip/Pokedex` on GitHub.
- Branch with all the work: **`ccr-dc4a2fca-wigwby`** (not merged; no pull request exists).
  The default branch does not have it. Check this branch out, or merge it first.
- The new account needs read and write access to that repository (add it as a collaborator, or
  transfer or fork the repository). Nothing else links the project to the old account.

## Read these first

| File | What it tells you |
| --- | --- |
| `README.md` | What the project is, what is verified |
| `ON_DEVICE.md` | The no-server design, what works, sizes, language packs, data delivery |
| `EVALUATION.md` | Every measurement so far, with its limits |
| `DECISIONS.md` | Decisions D1–D17 and why |
| `KNOWN_LIMITATIONS.md` | Blockers and risks |
| `STORE_RELEASE.md` | What the owner must do to publish |
| `reports/` | Research: datasets and scanner projects; how other apps work |
| `DATA_SOURCES.md`, `RESEARCH.md` | Phase 0 research on card data and pricing |

## State in one paragraph

A card scanner app called "Holofolio" (placeholder name). The store apps (Capacitor; projects in
`frontend/android` and `frontend/ios`) run with **no server**: card detection, fingerprinting
(DINOv2-small, ONNX Runtime Web), number reading (PP-OCR), the collection, verified sales and prices
(TCGdex, fetched by the app) all run on the phone. Card data is meant to be **hosted outside the
app** and downloaded on first run (19.5 MB app), with optional **language packs** for Japanese and
Chinese; bundling the data inside the app also works (144 MB). A Python server (fork of
TBLgGamin/pokeum, MIT) remains as the reference implementation, the tool that builds the card data,
and an optional self-hosted mode. On 162 real listing photos the on-device recogniser ranks the
correct card first 139 times (server: 149) and has never shown a wrong card as "exact".

## What is not in the repository (rebuild it)

`data/` is git-ignored. A new environment starts with none of this:

| Item | How to get it back |
| --- | --- |
| Python environment | Python 3.13: `pip install -r requirements-dev.txt pyarrow onnx sympy` |
| Image model | `curl -L --create-dirs -o data/models/dinov2s-ft-v1.onnx https://github.com/TBLgGamin/pokeum/releases/latest/download/dinov2s-ft-v1.onnx` |
| Card catalogue + reference pictures | `python main.py sync`. On 2026-11-29 the TCGdex picture server (`assets.tcgdex.net`) was down (HTTP 503, confirmed from two networks). If it still is, see `tools/handoff/full_catalogue.py` and `tools/handoff/hf_fill.py`, which fill pictures from images.pokemontcg.io and the LeoTri/pokemon-card-catalogue dataset (research-only pictures) |
| Fingerprint index | `python main.py index build` (about 40 minutes for 23,732 cards on 4 cores) |
| Phone-format card data | `python main.py export-mobile` → `data/mobile/` (141 MB) |
| Language packs | `python scripts/fetch_language_cards.py` (needs `data/l10n/metadata.parquet` from the LeoTri dataset; about 2.5 hours), then `python scripts/build_language_packs.py` (about 2.5 hours of fingerprinting) |
| Real test photos | `tools/handoff/real_photos.py` and `real_l10n.py` (LeoTri/pokemon-card-photos, CC BY-NC, internal evaluation only) |
| Generated test sets | `python scripts/make_synthetic_eval.py`, `python scripts/make_batch_eval.py` |
| Frontend | `cd frontend && npm ci` |
| Android SDK | Command-line tools, `platforms;android-36`, `build-tools;36.0.0`; then `cd frontend && npm run sync && cd android && ./gradlew assembleDebug` |

`tools/handoff/` holds the rough scripts used for verification (stand-in pictures, real-photo
download, the 8-bit model test, and the browser-engine test harnesses). They contain placeholder
paths (`scratch/...`) and are reference material, not maintained code.

## Checks that must stay green

```bash
python -m pytest && python -m ruff check . && python -m mypy     # 200 tests
cd frontend && npm test && npm run build                         # 89 tests
```

## Standing rules the owner set

- No paid services or APIs without explicit approval; no paid LLM APIs at all.
- Accuracy over speed and size. Never show a wrong card as certain; never pick a variant or a
  language silently; never present an aggregate price as a sale; unknown is never zero.
- Do not claim anything works until it has been tested; say plainly what was not tested.
- No Pokémon logos, Poké Ball art or "Pokédex" in the app's name or icon.
- Commit and push to the working branch; do not open a pull request unless asked.

## Open items, in priority order

1. **Test on a real phone.** Nothing has run on a device. Android debug build first.
2. **Host for the card data** (the owner must create it; Hugging Face allows the cross-origin
   downloads the app needs, GitHub Releases does not), then build with `VITE_DATA_URL`.
3. **Legal review** of distributing fingerprints made from card pictures, before publishing data.
4. **iPhone build** on a Mac with Xcode (`npx cap open ios`); never compiled.
5. Rebuild the card data from TCGdex pictures once that server is back (current data used
   stand-ins); re-run the 162-photo evaluation afterwards.
6. Close the 10-card gap to the server: perceptual hashes, set-symbol match, name reading,
   sub-pixel corner refit and the sleeve retry are not ported to the device.
7. A labelled set of the owner's own card photos, including binder pages, glare, holo and 1st
   Edition cases; variant detection has never been measured.
8. Investigate why most real-photo misses are in the newest sets (ids starting `me`).
9. Store submission steps in `STORE_RELEASE.md` (accounts, signing, privacy policy hosting).
10. Still blocked: no free, compliant source of individual completed sales (manual verification
    workflow instead); no price source for Chinese cards.
