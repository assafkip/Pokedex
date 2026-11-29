# Research — Phase 0

Research date: 2026-11-29. Evidence labels (VERIFIED / CLAIMED / UNVERIFIED) are defined in
[README.md](README.md). Pricing and card-data sources are in [DATA_SOURCES.md](DATA_SOURCES.md).

**Method and its limit.** All three repositories were cloned and their source read. *None of them
was executed*: running third-party code was blocked in the research environment. Every accuracy or
latency number below is therefore the project's own claim, not a measurement made here.

## 1. Repository audits

### 1.1 TBLgGamin/pokeum — recommended foundation

Audited at commit `33e7b94` (2026-11-21), version 2.0.1.

| Aspect | Finding | Evidence |
| --- | --- | --- |
| Licence | MIT; fine-tuned encoder weights Apache-2.0 | VERIFIED `LICENSE`, `README.md` |
| Maintenance | 46 commits, 2026-07-15 → 2026-11-21, one author, CI + Dependabot | VERIFIED `git log`, `.github/` |
| Stack | Python 3.13, FastAPI, opencv-python-headless, onnxruntime, rapidocr, ImageHash, httpx; Vue 3 + Vite PWA | VERIFIED `requirements.txt` (all pinned `==`), `frontend/package.json` |
| Paid/LLM APIs | None | VERIFIED: no such dependency; no HTTP client use anywhere under `app/recognize`, `app/signals`, `app/vision`, `app/variants` |
| Card data | TCGdex only; `sync` downloads catalogue + reference images, `index build` fingerprints them | VERIFIED `app/reference/tcgdex.py`, `sync.py`, `index.py` |
| Detection | Classic OpenCV: blur → median-adaptive Canny → contours → **largest** plausible convex quad, sub-pixel refit, perspective warp to 630×880 | VERIFIED `app/vision/detect.py:32-66`, `refine.py`, `rectify.py` |
| Rotation | 0/90/180/270 handled by orientation hypotheses | VERIFIED `openwiki/recognition-pipeline.md`, `app/vision/geometry.py` |
| Signals | Perceptual hashes, DINOv2-small embedding (ONNX), collector-number OCR, title OCR, set-symbol match, fused | VERIFIED `app/signals/*`, `app/recognize/fusion.py` |
| Ambiguity | Statuses `confident / uncertain / ambiguous / no_match / no_card_detected`. `confident` needs score ≥ 0.80 **and** margin ≥ 0.10; same-name printings within the margin return `ambiguous` with alternates for the user to pick | VERIFIED `app/models.py:20-36`, `app/core/constants.py:190-192` |
| Variants | Rule-based checks for reverse holo, 1st Edition stamp, shadowless, promo stamp. Confidence deliberately capped for a single still | VERIFIED `app/variants/assess.py` |
| Evaluation | `main.py eval <folder>` reports top-1/top-k, verdict counts, **wrong_confident**, abstained, latency percentiles | VERIFIED `app/recognize/eval.py` |
| Tests | 161 offline test functions in 23 files, plus frontend vitest; ruff, mypy, bandit in CI | VERIFIED `tests/`, `pyproject.toml` |
| Collection | Browser `localStorage` only; export to CSV/JSON | VERIFIED `frontend/src/lib/collection.ts` |
| Pricing | None | VERIFIED (no occurrence of "pric" in `app/` or `frontend/src/`) |
| Security | No authentication, open CORS, binds `127.0.0.1` by default | VERIFIED `app/api/server.py:51-55`, `README.md` |
| Language | English only (`CARD_LANGUAGE=en`, "the only fully supported value today") | VERIFIED `.env.example:25-27` |
| Accuracy | 28/28 real photos, 127/150 synthetic cluttered scenes, 0 wrong-confident; p50 222 ms per card on the author's CPU | **CLAIMED** `todo.txt`, `openwiki/recognition-pipeline.md` |

Gaps relative to our requirements:

- **Single card per image.** The detector returns one quad. No multi-card or binder mode.
- **Plain holo vs non-holo is not detected** (only reverse holo). No Japanese support.
- **The real-photo evaluation set is 28 images.** The author's own notes say this is too few to tune
  thresholds ("28 real photos cannot move a threshold; ~300 can").
- **Scene detection is the weak point**: the author attributes the remaining scene misses mostly to
  undetected cards on clutter — the same component batch scanning depends on.
- No pricing, no server-side collection, no auth.
- Young, single-maintainer project. Upstream may change direction or stop.

### 1.2 datawithdon/carddex — donor of ideas, not a foundation

Audited at `5282ce4` (2026-11-22). MIT. 4 commits. Static browser PWA, no backend, ~2,000 lines of JS.

- VERIFIED: identification is Tesseract.js OCR on three fixed strips after an axis-aligned
  edge-density crop (`js/ocr.js:52-79,128-144`). No quad detection, no perspective correction,
  single card only, manual 90° rotation.
- VERIFIED: an optional paid path posts to `api.anthropic.com` (`js/ai.js:9,101`), off by default.
  Not usable under our rules.
- VERIFIED: card data and prices come from TCGdex; prices are aggregates (`js/match.js:201,212`).
- Reusable ideas: collector-number parsing with an OCR digit-confusion map (`js/match.js:6-42`), and
  the "sure" rule requiring score, number match *and* margin (`js/views/scan.js:178-182`). Pokeum
  already implements equivalents, so nothing needs porting on day one.

### 1.3 dnadeau/sports-card-manager — design reference only; **no licence**

Audited at `529dd10` (2026-09-24). 50 commits in four days. A commercial SaaS (Stripe billing,
subscriptions, admin console).

- VERIFIED: **no LICENSE file.** Code is all-rights-reserved by default; we must not copy it.
- VERIFIED: identification is entirely a paid vision LLM (`card_analyzer.py:100-110`,
  `claude_config.py:171`). Not usable.
- VERIFIED: `pricing/` is a well-factored design worth studying:
  - adapter interface with non-raising wrappers (`pricing/base.py:131-185`);
  - a transaction matcher with hard rejections for lots/bundles/proxies/reprints, graded-vs-raw in
    both directions, grade mismatch, conflicting `#number`, variant-term mismatch
    (`pricing/matcher.py:23-46,198-239`);
  - aggregation that uses sold listings only when any exist, Tukey outlier removal, median/low/high
    (`pricing/aggregate.py`).
- VERIFIED weaknesses for Pokémon: no language check in the matcher; number conflicts only detected
  when written `#N` (Pokémon sellers write `N/TOTAL`); colour-word variant terms would reject
  "Black Star Promo"; an aggregate TCGplayer price is labelled `sold_based=True`
  (`adapters/catalog_prices.py:120`), exactly the mislabelling we forbid.
- VERIFIED: its completed-sale adapters rely on sources that are dead, restricted or
  terms-violating (see DATA_SOURCES.md §2).

**Use:** re-implement the matcher *rules* from scratch as our own typed module, with the Pokémon
fixes above. Do not copy code.

## 2. Component evaluation

| Component | Verdict | Reasoning |
| --- | --- | --- |
| OpenCV | Use (via pokeum) | Detection, warp, quality checks. Multi-card detection to be added on top. |
| DINOv2-small, fine-tuned, ONNX | Use (via pokeum) | CPU inference, no PyTorch at runtime, weights published under Apache-2.0. Download reachable (VERIFIED HTTP 200 for the release asset). |
| Perceptual hashing | Use (via pokeum) | Cheap first-pass and orientation vote; weak under glare, so never the sole signal. |
| OCR | RapidOCR (via pokeum) | Reuses onnxruntime; no system binary (Tesseract) and no PyTorch (EasyOCR). Collector number is the signal that separates same-artwork printings. |
| TCGdex | Use as card database | Free, keyless, has variants and third-party product ids. See DATA_SOURCES.md §1. |
| Pokémon TCG API | Do not use | Deprecated; new registrations closed; end of life 2027-03-01 (VERIFIED). |
| Reference images | TCGdex CDN | Low-res webp (~245×337) is enough for every pokeum signal (CLAIMED by pokeum docs). |
| Free completed-sale APIs | None exist | See DATA_SOURCES.md §2. |
| eBay sold data | Not accessible | Insights API restricted, Finding API decommissioned, scraping prohibited. |

## 3. Fork pokeum or build new?

**Recommendation: fork pokeum.**

For: it matches the preferred stack almost exactly, is permissively licensed, has typed code,
pinned dependencies, tests, and — rarest of all — an evaluation harness that already tracks
confidently-wrong results, which is our primary safety metric. Rebuilding it would cost weeks and
deliver nothing new.

Against, and mitigations:

| Risk | Mitigation |
| --- | --- |
| Accuracy claims not reproduced | Phase 1 starts by running pokeum's eval on our own labelled photos before any change |
| Single maintainer, young project | Pin our fork to a known commit; keep our additions in separate packages so upstream merges stay cheap but are never required |
| Single-card detector | Add a multi-quad detector that feeds the unchanged `Recognizer` one crop at a time |
| Vue frontend rather than a framework of our choosing | Accept; it is already an installable PWA with camera capture |

## 4. Answers to the seven Phase 0 questions

1. **Strongest foundation?** Pokeum. Carddex is too thin; sports-card-manager is unlicensed and
   LLM-dependent.
2. **Can identification run entirely locally?** Yes by design — VERIFIED no network or paid service
   in the recognition path. *Reliably* is CLAIMED by the author and must be measured on our photos.
3. **Can single and nine-card scanning reuse existing code?** Single: yes. Nine-card: recognition
   per crop is reusable; detection of multiple cards and the batch UI must be built.
4. **Who exposes individual completed transactions?** eBay Marketplace Insights (restricted),
   TCGplayer's undocumented `latestsales` endpoint (terms-violating), and paid resellers of eBay
   data. Manually: eBay sold search and Terapeak.
5. **Reliably at zero recurring cost?** **No.** This is a product blocker.
6. **What limits accuracy?** See [KNOWN_LIMITATIONS.md](KNOWN_LIMITATIONS.md).
7. **Smallest architecture?** See [ARCHITECTURE.md](ARCHITECTURE.md).
