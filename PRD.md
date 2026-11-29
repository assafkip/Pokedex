# Product requirements and implementation plan

Status: draft for approval. Background in [RESEARCH.md](RESEARCH.md) and
[DATA_SOURCES.md](DATA_SOURCES.md).

## 1. Product

A personal, self-hosted app to scan Pokémon cards with an Android phone, identify the exact
printing, see honest pricing, and keep a collection. Runs on a Mac Mini. Recurring cost: $0.

**User:** one collector, scanning hundreds of cards, who needs to trust every displayed value.

**Priority order:** no confidently wrong answers → honest pricing labels → coverage → speed.

## 2. Requirements

### Identification
- R1. Identify name, set, collector number, release year, rarity, language, and variant
  (edition, holo, reverse holo, promo stamp, shadowless).
- R2. Return exactly one of: exact identity, explicit ambiguity with candidates, no match, no card.
- R3. Never auto-select between plausible candidates. Never equate cards by artwork alone.
- R4. When a variant cannot be established, ask for a targeted close-up, different lighting, or a
  manual choice.
- R5. Never state physical condition or grade from a photo. Condition is user-entered.
- R6. Works with no network connection to third parties at scan time.

### Batch
- R7. One to nine cards per photo; binder-page mode for 3×3 pockets.
- R8. Numbered boxes over the photo; per-card result, correction and rescan.
- R9. Duplicates are detected and counted, not merged away.
- R10. Undetected or failed cards are reported individually; the rest of the batch stands.

### Pricing
- R11. Completed sales and aggregated estimates are different fields with different labels.
- R12. Every value shows source and retrieval time; cached values show their age.
- R13. Comparable-sale rules exclude wrong number, set, edition, language, variant, graded-vs-raw
  mismatch, lots, proxies, and anything not completed.
- R14. Show latest verified sale and date, last five comparables, median, range, count, source,
  freshness.
- R15. Below the minimum count: "Insufficient verified sales data."
- R16. Given the blocker in DATA_SOURCES.md §2.1, completed sales are entered through a manual
  verification workflow; the automated value is an aggregate, labelled as such.

### Collection
- R17. Inventory with quantity, user-entered condition, purchase price, current estimate.
- R18. Search, filter, sort by value, CSV export.
- R19. Total valuation states how many cards are unvalued; unknown is never zero.

### Platform
- R20. Installable PWA with Scan, Scan results, Collection and Card details screens.
- R21. HTTPS access from the phone over a private network; nothing exposed publicly.
- R22. Typed interfaces, automated tests, structured logs, pinned dependencies, reproducible setup.

### Out of scope
Grading or condition assessment; marketplaces or selling; multi-user accounts; non-Pokémon cards;
Japanese cards in the first release (see KNOWN_LIMITATIONS.md); any paid service without approval.

## 3. Plan

Each phase ends with a demonstration and a go/no-go. Nothing is called working until tested.

### Phase 1 — Single-card identification
1. Fork pokeum at a pinned commit; record the commit in DECISIONS.md.
2. Run it unchanged on the Mac Mini: sync, index build, serve. **First real verification of its
   claims.**
3. Build the evaluation set (EVALUATION.md) from your own cards; record the baseline.
4. Add the identity rules (exact only with number agreement; variant `undetermined` + follow-ups;
   unsupported-language result).
5. Extend the eval harness with the metrics pokeum lacks (variant accuracy, ambiguity rate).

*Exit:* baseline and post-change scorecards on the labelled set; zero confidently-wrong results on
it, or each one explained and a decision made.
*Stop condition:* if unchanged pokeum performs poorly on your photos, pause and reassess before
building on it.

### Phase 2 — Pricing
1. `PricingProvider` interface, `Sale` / `Valuation` types, SQLite cache with freshness.
2. TCGdex aggregate adapter, tested against recorded real responses (including the shared-product-id
   case in DATA_SOURCES.md §1).
3. Transaction matcher with labelled test titles for every exclusion rule.
4. Manual verification workflow: generated sold-search link, sale entry form, validation.
5. Failure handling: provider error, missing data, stale data.

*Exit:* matcher accuracy measured on the labelled title set; every pricing state reachable and
correctly labelled in the UI.

### Phase 3 — Batch scanning
1. Multi-quad detector; binder grid model.
2. Bounded concurrent recognition; per-card errors.
3. Results UI: numbered overlay, per-card correct / rescan, duplicate counting.

*Exit:* detection precision and recall and batch completeness measured on labelled multi-card and
binder photos.

### Phase 4 — Collection
SQLite inventory, quantities, condition, purchase price, refresh, valuation with unknown counts,
search/filter/sort, CSV export, migration path from pokeum's local collection format.

*Exit:* automated tests for totals with unknown values; export round-trip.

### Phase 5 — Deployment and hardening
launchd service, Tailscale Serve, token + CORS restriction, PWA install on the phone, latency
measurements on the Mac Mini, backup and tested restore, final documentation.

*Exit:* scan from the phone over HTTPS off the home Wi-Fi; restore from backup demonstrated.

## 4. Decisions needed before Phase 1

1. Approve forking pokeum.
2. Pricing: choose option A, B or C in DATA_SOURCES.md §2.4 (recommended: C, plus A in parallel).
3. Confirm English-only for the first release.
4. Confirm Tailscale for phone access.
5. Mac Mini details: Apple silicon or Intel, and macOS version (affects the onnxruntime build and
   measured latency).
6. Are you willing to photograph and label roughly 300 of your own cards for the evaluation set?
