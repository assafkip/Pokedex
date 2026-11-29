# Evaluation

**No accuracy has been measured by this project yet.** The only numbers available are pokeum's own
claims (RESEARCH.md §1.1), produced on 28 real photos and synthetic scenes. They are not ours.

The harness is built before any recognition tuning. Starting point: pokeum's `main.py eval`, which
already reports top-1/top-k, verdict counts, wrong-confident, abstained and latency percentiles
(VERIFIED in `app/recognize/eval.py`).

## Principles

- The primary metric is **confidently incorrect results**. Target: zero on the labelled set. A change
  that raises coverage but adds one confidently-wrong result is rejected by default.
- A model score is evidence, not proof. Thresholds are justified by measured outcomes only.
- Ground truth is assigned by a person holding the physical card, not by the system under test.
- Synthetic images are reported separately from real photos and never mixed into headline numbers.
- Every reported figure states the dataset version and its size. With small sets, counts are
  reported instead of percentages.

## Dataset

Stored outside version control (card images are third-party artwork); a manifest is versioned.

`manifest.csv`, one row per card instance in a photo:

| Field | Meaning |
| --- | --- |
| `image`, `slot` | file and position within the photo (1–9; 1 for single) |
| `card_id` | TCGdex id of the true printing |
| `edition`, `finish`, `stamp`, `language` | true variant attributes |
| `capture` | single / multi / binder |
| `conditions` | tags: rotated, low-light, glare, sleeve, binder, partial, angle |
| `expected` | exact / ambiguous-acceptable / unsupported |
| `labelled_by`, `labelled_on`, `notes` | provenance |

`expected = ambiguous-acceptable` marks photos where the image truly cannot establish the variant;
the correct behaviour there is an ambiguity result, and an "exact" answer counts as an error even
when it happens to be right.

Target size: about 300 real single-card photos, 30 multi-card photos, 30 binder pages, built from
your own collection. Size is a proposal; pokeum's author estimates ~300 real photos are needed
before thresholds can be tuned.

### Required cases

| Case | What it must prove |
| --- | --- |
| Identical artwork, different collector numbers | number decides, or ambiguity is returned |
| Common energy vs rare promotional energy | no confident collapse to the common card |
| Holo vs reverse holo vs non-holo | variant correct or `undetermined`, never guessed |
| 1st Edition vs unlimited; shadowless | stamp read or follow-up requested |
| Reprints across sets | set resolved by number/total/symbol |
| Japanese vs English | Japanese reported unsupported, not matched to English |
| Rotated 90/180/270, angled | still identified |
| Poor lighting, binder glare, sleeves | graceful degradation to uncertain/ambiguous |
| Multiple identical cards in one photo | both detected, quantity 2 |
| Nine-card binder page, with empty pockets | all slots accounted for |
| Non-card or card back | no card / no match |

### Pricing test set

Not photos: labelled text and recorded responses.

- Listing titles labelled comparable / not comparable with the reason (lot, graded, wrong number,
  wrong language, proxy, wrong variant, active listing). Sourced from sales you look up manually.
- Recorded real provider responses as fixtures, including: missing price, shared product id across
  edition variants, stale `updated` timestamp, HTTP error, timeout, malformed body.

## Metrics

| Metric | Definition |
| --- | --- |
| Detection precision / recall | detected quads vs labelled cards (IoU ≥ 0.5) |
| Exact identity accuracy | results with status exact and correct `card_id` ÷ all cards |
| Variant accuracy | per attribute, among cards where the attribute is determinable |
| **Incorrect confident matches** | status exact and wrong card or wrong variant — count |
| Ambiguity detection rate | ambiguous-acceptable cases answered as ambiguous ÷ such cases |
| Abstention rate | uncertain / ambiguous / no match on cards expected exact |
| Batch completeness | photos where every labelled card received a result or explicit failure |
| Transaction matching | precision and recall of the matcher on labelled titles; false accepts listed individually |
| Pricing freshness | age of displayed values; stale values flagged ÷ stale values |
| Latency | p50 / p95 per single card and per nine-card batch, on the Mac Mini |

## Process

1. Baseline: unchanged pokeum on the dataset. Recorded here before any modification.
2. Every recognition or matcher change is run against the full set; the scorecard and per-case diff
   are committed alongside the change.
3. Offline unit tests run in CI. The photo evaluation runs on the Mac Mini, since images are local.
4. Results table (to be filled from Phase 1):

| Date | Commit | Dataset version (n) | Exact | Wrong-confident | Ambiguity rate | p50 latency |
| --- | --- | --- | --- | --- | --- | --- |
| — | — | — | not measured | not measured | not measured | not measured |
