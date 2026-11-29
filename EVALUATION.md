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
4. Results are recorded below.

## Measured results, 2026-11-29 (synthetic data only)

**Read this before the numbers.** No real photograph has been scored yet. These runs prove the
pipeline executes and expose logic errors; they do not establish accuracy on your cards.

- Catalogue: 499 cards from three sets (Base Set, Base Set 2, Paldea Evolved), not the full
  24,000. A full catalogue contains far more look-alikes.
- Reference images were stand-ins from images.pokemontcg.io, resized to 245×337, because the TCGdex
  image server was returning HTTP 503. The Mac Mini will use TCGdex images.
- Test images are generated from those same reference images (distortion, clutter, glare, tilt).
  That favours the visual match, and the upscaled low-resolution text makes the collector number
  harder to read than on a real photo.
- Hardware: a 4-core cloud container, CPU only.

Commands: `python scripts/make_synthetic_eval.py`, `python scripts/make_batch_eval.py`,
`python main.py eval <folder> [--batch multi|binder]`.

| Set | Cards | Detected | Correct card ranked first | Shown as exact | **Exact but wrong** | Left to the user | Latency |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Single, distorted | 60 | n/a | 59 | 0 | **0** | 60 | p50 254 ms, p95 358 ms per card |
| Single, cluttered scene | 60 | n/a | 53 | 0 | **0** | 60 | p50 310 ms, p95 453 ms per card |
| Binder pages (20 photos) | 161 | 161 | 161 | 60 | **0** | 101 | p50 3.2 s, p95 3.6 s per page |
| Loose cards (20 photos) | 81 | 80 | 80 | 33 | **0** | 47 | p50 1.5 s, p95 2.1 s per photo |

Further binder figures: all 20 pages complete; 19 empty pockets, none shown as a card. One loose
card (of 81) was not detected.

### What the measurement changed

The first batch run showed **5 of 242 cards as "exact" while wrong**. In each case one misread digit
of the collector number let a visually unrelated card (image similarity about 0.6) outrank the true
card (about 0.99) inside pokeum's fusion, and the misread number then "confirmed" the wrong card.
Two rules were added in `app/recognize/verdict.py` and the runs repeated:

1. If another candidate is visually closer by 0.10 or more, it is put first and the result needs
   confirmation.
2. A match with image similarity under 0.85 is never exact.

After the change: 0 exact-but-wrong, and the correct card ranked first rose from 157 to 161 (binder)
and 78 to 80 (loose). Both thresholds are reasoned from the observed score gap, not fitted, and must
be re-checked on real photos.

## Full-catalogue run, 2026-11-29 (synthetic data, 18,490-card index)

The 499-card run above was too small to mean much. This run uses the whole English catalogue
(23,900 cards). The TCGdex image server was confirmed down from two networks, so reference images
came from images.pokemontcg.io; 18,490 cards were indexed. Test images are still generated from
those same reference images.

| Set | Cards | Detected | Correct card first | Right artwork, any printing | Shown as exact | **Exact but wrong** | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Single, distorted | 300 | n/a | 238 (79%) | 284 (95%) | 0 | **0** | p50 0.36 s |
| Single, cluttered scene | 300 | n/a | 181 (60%) | 224 (75%) | 0 | **0** | p50 0.39 s |
| Binder pages (60) | 480 | 479 | 384 (80%) | not recorded | 123 | **0** | p50 3.5 s per page |
| Loose cards (60 photos) | 212 | 205 | 148 (70%) | not recorded | 65 | **0** | p50 1.5 s per photo |

What changed against the small run:

- **Ranking accuracy fell from about 98% to 60–80%.** With every set present there are many
  reprints and look-alike cards. Most misses are the right artwork in the wrong printing, which
  only the collector number can settle, and the number is hard to read on these low-resolution
  generated images.
- **Pokeum's own "confident" verdict was wrong 30 times** on the 600 single-card images. The
  verdict layer added in this project caught all of them: 0 of 1,292 cards were shown as exact
  while wrong.
- **The cost is coverage.** Only 188 of 1,292 cards (15%) were shown as exact; the rest ask the user
  to confirm or choose. Whether sharp real photos do better is the open question.
- Loose-card detection missed 7 of 212 cards (3%); binder detection missed 1 of 480.

## First real-photo run, 2026-11-29 (162 eBay listing photos)

Photos: the `eval-ebay` subset of LeoTri/pokemon-card-photos (CC BY-NC 4.0, used for internal
evaluation only). Of its 700 photos, 291 are graded or lots, 243 are non-English, 3 unlabelled and
1 not in our index; the remaining **162 ungraded English cards** were scored. Labels are the
dataset's own (listing plus a scanner, or reviewed by eye) and were not re-checked here. Index:
23,732 of 23,900 English cards, built from stand-in reference images (TCGdex image server down).

| Measure | Result |
| --- | --- |
| Correct card ranked first | 149 of 162 (92%) |
| Correct card in the top five | 152 of 162 (94%) |
| Shown as exact | 83 (51%) |
| **Exact but wrong** | **0** |
| Asked the user to confirm or choose | 78 (48%) |
| Not identified | 1 |
| Time per photo | p50 0.52 s, p95 0.78 s |

- Real photos did much better than the generated ones (92% against 60–80%): the text is sharp, so
  the collector number can be read.
- 10 of the 13 misses are cards from the newest sets (ids starting `me`), which suggests weak
  reference images for those sets, not a general failure. Not yet investigated.
- These are seller photos of single cards, mostly well lit. They say nothing about binder pages,
  sleeves, glare, variants or other languages.
- 162 photos is a small sample: zero wrong-exact results here does not prove the rate is zero.

## Cross-language run, 2026-11-29 (image match only, 69,362-card combined index)

Index: English 23,732 + Japanese 28,936 + Simplified Chinese 13,472 + Traditional Chinese 3,222
(of 14,362; the download hit its time limit). Japanese and Chinese pictures and card details come
from LeoTri/pokemon-card-catalogue (pictures research-only). Test: 400 cards per language,
generated distortions of the reference image, nearest fingerprint only. **No number or name
reading, no verdict layer, no real photos.**

| Language of the test card | Exact card found | Matched to the right language | Wrong-language matches went to |
| --- | --- | --- | --- |
| English | 383 of 400 (96%) | 395 (99%) | Japanese 4, Simplified Chinese 1 |
| Japanese | 332 (83%) | 376 (94%) | Simplified Chinese 20, English 2, Traditional Chinese 2 |
| Simplified Chinese | 330 (83%) | 378 (95%) | Japanese 13, Traditional Chinese 8, English 1 |
| Traditional Chinese | 342 (86%) | 360 (90%) | Simplified Chinese 27, Japanese 12, English 1 |

- English is rarely confused with the Asian-language prints: the card layouts differ enough.
- The real confusion is among Japanese, Simplified Chinese and Traditional Chinese, which share
  layouts and artwork. 5–10% of those cards matched a different language's print on the picture
  alone, so the language must be confirmed by reading the text, or by the user.
- 43% of a 2,000-card Japanese sample have an English card at 0.95 similarity or more, and 79% at
  0.90 or more. The 0.10 "visual conflict" margin in the verdict layer is therefore too coarse to
  separate languages and must not be relied on for that.
- Traditional Chinese is under-represented in the index, which flatters every other row slightly.

## Four-language on-device run, 2026-11-29 (80,502-card index)

The on-device recogniser (browser engine) with English, Japanese, Traditional and Simplified
Chinese cards in one index. Japanese and Chinese reference pictures and details come from
LeoTri/pokemon-card-catalogue (pictures research-only). Real photos: the 162 English listing photos
and the only 7 ungraded Japanese ones in the evaluation set; there are no real Chinese photos.
Generated tests are distortions of the reference pictures, 80 per language.

| Test | Cards | Correct card first | Right language | Shown as exact | **Exact but wrong (card or language)** |
| --- | --- | --- | --- | --- | --- |
| Real English photos | 162 | 137 (English-only index: 139) | 151 | 73 | **0** |
| Real Japanese photos | 7 | 5 | 6 | 0 | **0** |
| Generated Japanese | 80 | 76 | 80 | 15 | **0** |
| Generated Traditional Chinese | 80 | 72 | 77 | 5 | **0** |
| Generated Simplified Chinese | 80 | 78 | 78 | 3 | **0** |

- A first version read the language only from the card's title. It filed 29 of the 162 English
  photos under another language's print first (correct card first: 123). Reading the main text
  block instead brought English back to 137 with the same 73 exact results as the English-only
  index.
- The cost is time: 2.9 s per English photo against 1.8 s, because the extra text read runs whenever
  another language's print is close.
- About 89% of the Chinese test cards (143 of 160) come back "choose the print": the picture cannot
  separate Simplified from Traditional and the app does not guess.
- Seven real Japanese photos (of two different cards) is far too few to conclude anything.
- Only 6,027 of the 56,770 Japanese and Chinese cards have a picture link in TCGdex, so most would
  show no artwork in the app. No free price source was found for Chinese cards.
- Data size with all four languages: 254 MB against 159 MB for English alone.

### Not measured

Real photos beyond the 162 above; variant accuracy (holo, reverse holo, 1st Edition, shadowless); Japanese
cards; real binder sleeves and glare; a full-catalogue index; latency on the Mac Mini.
