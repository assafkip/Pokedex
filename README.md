# Pokedex — self-hosted Pokémon card scanner, valuation and collection app

**Status: Phase 0 (research and feasibility) complete, awaiting approval. No application code exists yet.**

Goal: a personal-use, $0-recurring-cost app that runs on a Mac Mini and is used from an Android phone
to scan cards (single, multi-card, nine-pocket binder pages), identify the exact printing, show
honest pricing, and manage a collection.

## Phase 0 outcome in five lines

1. **Foundation:** fork [TBLgGamin/pokeum](https://github.com/TBLgGamin/pokeum) (MIT). It already is
   FastAPI + OpenCV + local OCR + local DINOv2 (ONNX, CPU) + TCGdex + an installable PWA.
2. **Identification runs fully locally.** No paid API and no network call at recognition time.
3. **Single-card scanning is reusable; multi-card and binder-page detection must be built.**
4. **Product blocker:** no source provides individual completed sales that is automated,
   terms-compliant and free. Automated pricing will be *aggregated market prices, labelled as such*;
   completed sales come from a manual verification workflow.
5. **Smallest architecture:** one Python process + SQLite + Tailscale for HTTPS. Nothing else.

## Documents

| File | Contents |
| --- | --- |
| [RESEARCH.md](RESEARCH.md) | Repository audits and component evaluation, with evidence |
| [DATA_SOURCES.md](DATA_SOURCES.md) | Card data and pricing sources, terms, real sample responses |
| [ARCHITECTURE.md](ARCHITECTURE.md) | Recommended architecture and module boundaries |
| [PRD.md](PRD.md) | Requirements and phased implementation plan with exit criteria |
| [EVALUATION.md](EVALUATION.md) | Evaluation harness design, dataset and metrics |
| [DECISIONS.md](DECISIONS.md) | Decision log (proposed, pending approval) |
| [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md) | Blockers, limits, unverified items, open risks |

## Evidence labels used throughout

- **VERIFIED** — read in source code, read on the official page, or observed in a live response
  during this research (2026-11-29).
- **CLAIMED** — stated by a project's own README/docs; not reproduced here.
- **UNVERIFIED** — search snippet, third-party statement, or prior knowledge not re-checked.

Setup instructions will be added in Phase 1, once there is something to set up.
