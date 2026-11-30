# Holofolio — card scanner, valuation and collection app (self-hosted server + mobile apps)

**Status: built and unit-tested; not yet run on real card photos.** See "What is and is not verified".

A personal, $0-recurring-cost app that runs on a Mac Mini and is used from an Android phone to scan
cards (continuous single-card, photos of one to nine cards, nine-pocket binder pages), identify the
exact printing, show honestly labelled pricing, and manage a collection.

Built on [TBLgGamin/pokeum](https://github.com/TBLgGamin/pokeum) v2.0.1 (MIT, commit `33e7b94`),
which provides local recognition. Setup: [DEPLOY.md](DEPLOY.md).

## What was added to pokeum

| Area | Where |
| --- | --- |
| Multi-card and binder-page detection | `app/vision/multi.py`, `POST /api/identify/batch` |
| Cautious identity verdict (exact only with an agreeing collector number; variants never chosen silently) | `app/recognize/verdict.py` |
| Pricing: verified sales, comparable-title rules, labelled aggregates, cache and freshness | `app/pricing/` |
| Collection, verified sales and price cache in SQLite | `app/collection/store.py` |
| Batch, pricing, collection, search and export routes; optional API token | `app/api/app_routes.py`, `app/api/server.py` |
| Photos, Collection and Card details screens; variant confirmation in the scanner | `frontend/src/` |

## What is and is not verified

Verified here:

- 198 backend tests and 31 frontend tests pass; ruff, mypy and the production build are clean.
- The real recognizer was run end to end on a three-set index (499 cards) and scored on 362
  synthetic test cards: no card was shown as "exact" while wrong, every binder card was detected,
  and a nine-pocket page took about 3 seconds. Figures and caveats are in
  [EVALUATION.md](EVALUATION.md).
- The pricing parser is tested against recorded live TCGdex responses, including the case where two
  editions share one product id (the figure is withheld).
- The built app was driven in a phone-sized browser against the real catalogue and live TCGdex
  prices: binder scan, variant confirmation, add to collection, totals, sale entry and rejection.

Mobile apps: the Android project builds to a debug APK; the iOS project is generated but unbuilt.
Neither has run on a device. See [STORE_RELEASE.md](STORE_RELEASE.md).

No-server mode: the app can recognise cards, keep the collection and fetch prices entirely on the
device. On 162 real photos the on-device recogniser scored 139 correct against the server's 149,
with none shown as exact while wrong. See [ON_DEVICE.md](ON_DEVICE.md).

Not verified:

- **Real photographs beyond one small set.** 162 real listing photos scored 92% correct with none
  shown as exact while wrong (EVALUATION.md); binder pages, glare, variants and other languages are
  untested on real photos. Reference images were stand-ins (the TCGdex image server was down).
- Variant detection accuracy, the live-camera Scan screen, and everything on the Mac Mini and phone.

## Checks

```bash
pip install -r requirements-dev.txt
python -m pytest && python -m ruff check . && python -m mypy
cd frontend && npm test && npm run build
```

## Documents

| File | Contents |
| --- | --- |
| [RESEARCH.md](RESEARCH.md) | Repository audits and component evaluation, with evidence |
| [DATA_SOURCES.md](DATA_SOURCES.md) | Card data and pricing sources, terms, real sample responses |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Recommended architecture and module boundaries |
| [PRD.md](PRD.md) | Requirements and phased implementation plan with exit criteria |
| [EVALUATION.md](EVALUATION.md) | Evaluation harness design, dataset and metrics |
| [DECISIONS.md](DECISIONS.md) | Decision log |
| [DEPLOY.md](DEPLOY.md) | Install, phone access, backup |
| [HANDOFF.md](HANDOFF.md) | How to continue this project in a new account or session |
| [ON_DEVICE.md](ON_DEVICE.md) | Running with no server: design, what works, measurements |
| [STORE_RELEASE.md](STORE_RELEASE.md) | App Store and Google Play: what is ready, what you must do, costs, IP risks |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) | Blockers, limits, unverified items, open risks |

## Evidence labels used throughout

- **VERIFIED** — read in source code, read on the official page, or observed in a live response
  during this research (2026-11-29).
- **CLAIMED** — stated by a project's own README/docs; not reproduced here.
- **UNVERIFIED** — search snippet, third-party statement, or prior knowledge not re-checked.

