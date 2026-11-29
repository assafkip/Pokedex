# Known limitations, blockers and open risks

## Blocker

**B1. No free, compliant, automated source of individual completed sales.**
Details and quotes in DATA_SOURCES.md §2. Consequences:

- "Latest verified sale", "last five comparables", median and range will be populated only from
  sales the user verifies by hand. For most cards these fields will read
  "Insufficient verified sales data" until that is done.
- The automated value is an aggregated market price. It has no per-condition breakdown, so it does
  not reflect a played or damaged card.
- Collection totals will be built largely from aggregates and will say so.

## Not verified during Phase 0

- **Pokeum was not executed.** Running third-party code was blocked in the research environment.
  Its accuracy (28/28 real photos, 0 wrong-confident) and latency (p50 222 ms) are the author's
  claims. First task of Phase 1 is to reproduce or refute them on the Mac Mini.
- eBay Marketplace Insights documentation is behind a sign-in and was not read; its restricted
  status is established from the licence agreement and Buy API requirements pages.
- Tailscale plan limits and HTTPS serve behaviour were not re-checked.
- Japanese image coverage in TCGdex was not checked.
- Cardmarket price-guide download terms could not be read.

## Identification limits

- **Holo vs non-holo** is not detected by pokeum; only reverse holo is. Foil is hard to establish
  from one still photo. Expect a follow-up prompt (tilt the card, or choose manually) for cards whose
  catalogue entry lists more than one finish.
- **1st Edition, shadowless, promo stamps** rely on small regions that glare or sleeves can hide.
  Pokeum caps variant confidence for a single still for this reason.
- **Same artwork, different printing** depends on reading the collector number. If OCR cannot read
  it, the correct output is ambiguity, which means more manual picks in bad lighting.
- **English only.** Japanese and other languages are out of the first release.
- **Reference images are low resolution** (~245×337). Print-run details invisible at that scale
  cannot be matched visually.
- **Catalogue gaps or errors in TCGdex** propagate. A card absent from TCGdex cannot be identified.
- **Condition and grade cannot be determined from a photo** and are never reported.
- **Multi-card detection does not exist yet.** Classic contour detection is known to struggle with
  clutter (pokeum's own notes) and binder pockets add glare and touching edges. Binder accuracy is an
  open risk until measured; a learned detector may become necessary.

## Pricing limits

- TCGdex pricing shares product ids between distinct variants in at least one observed case
  (1st Edition vs non-1st shadowless Base Set Charizard). Such variants must be shown as unpriced,
  not given the shared figure.
- TCGdex's documented field names differ from live responses; the adapter needs fixture tests and
  will break visibly, not silently, if the shape changes.
- Aggregates come from TCGplayer (USD) and Cardmarket (EUR): different markets, no currency
  conversion without an exchange-rate source. Values are shown in their native currency.
- eBay shows only 90 days of sold listings to buyers; thinly traded cards may have no recent sales
  to verify at all.
- Manually entered sales depend on the user's judgement and typing. The app validates format and
  flags obvious mismatches in the pasted title; it cannot confirm the sale happened.

## Project risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Pokeum underperforms on real photos | Foundation choice wrong | Phase 1 stop condition before any building |
| Pokeum is abandoned or changes licence | Lose upstream fixes | Fork pinned; MIT grant on the pinned commit is irrevocable |
| TCGdex outage or policy change | No new sets or prices | Local reference store keeps scanning working; adapter boundary |
| Free aggregate pricing disappears | No automated estimate | Provider abstraction; manual workflow unaffected |
| Labelling 300+ photos is tedious | Weak evaluation | Start with 100; grow the set as cards are scanned and confirmed |
| Binder detection needs a learned model | Extra work in Phase 3 | Decide from measured recall, not in advance |

## State after the build (2026-11-29)

- Recognition has been run end to end and scored, but only on synthetic images, a 499-card index and
  stand-in reference images (EVALUATION.md). Nothing is known yet about real photos.
- Pokeum's fusion lets a single misread collector number override strong artwork evidence. The
  verdict layer now vetoes this, at the cost of more confirmations: in the synthetic runs roughly
  60% of cards needed a tap to confirm. Expect fewer on sharp real photos, but that is unmeasured.
- The exact-match thresholds (image similarity 0.85, conflict margin 0.10) are reasoned, not fitted.
- Multi-card and binder detection is classic edge detection. In multi-card mode a card the detector
  misses is simply absent (1 of 81 in the synthetic run), so the screen asks you to count the boxes.
  Binder mode infers missed pockets only when all three rows and columns are evident.
- The labelled dataset of your own cards does not exist yet. Variant accuracy is not measured.
- Price history starts when this installation first prices a card; it records aggregates, not sales.
- Purchase prices are assumed to be USD. Pokeum's TCGplayer/deck-list exports were replaced by one
  CSV export.
- A listing-title check is advisory text matching; the collector number must appear in the title
  for a sale to pass without manual confirmation.

## Store apps (added 2026-11-29)

- The apps are companions to a server each user runs. There are no user accounts and no hosted
  service, so they are not usable by the general public as they stand.
- Store accounts cost money (Apple US$99/year, Google US$25 once): the project is no longer $0 if
  you publish.
- An unofficial Pokémon-related app can be rejected or removed at the rights holder's request.
- Reviewers need a publicly reachable HTTPS server; a Tailscale-only address will not pass review.
- Untested on any device. The iOS project has never been compiled.
- The server always allows the mobile apps' origins for cross-origin calls; set `API_TOKEN`.
- "Holofolio" is a placeholder name that has not been checked for availability or trademarks.
