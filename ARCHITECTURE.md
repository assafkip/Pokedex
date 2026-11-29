# Architecture (proposed, pending approval)

## Shape

One Python process on the Mac Mini, one SQLite file, one model file, one built PWA. No message
queue, no container orchestration, no separate database server, no cloud component.

```
Android phone (installed PWA)
        │  HTTPS inside the private tailnet (Tailscale Serve, valid certificate)
        ▼
Mac Mini ── FastAPI service bound to 127.0.0.1
        ├── ingestion      upload validation, size cap, EXIF orientation
        ├── detection      one image → N card quads              [NEW: multi-card, binder grid]
        ├── preprocessing  perspective warp, quality gate (blur, glare, darkness)
        ├── ocr            collector number, title               [pokeum]
        ├── visual         hashes, DINOv2 embedding, set symbol  [pokeum]
        ├── identity       fusion → exact card | ambiguous | no match, variants  [pokeum + NEW rules]
        ├── catalogue      TCGdex adapter → local reference store and index      [pokeum]
        ├── pricing        provider adapters, transaction matcher, aggregation   [NEW]
        ├── collection     inventory, quantities, manual sales, export, backup   [NEW]
        └── static         serves the PWA                        [pokeum + NEW screens]
                 │
                 └── SQLite (collection, price cache, verified sales, scan sessions)
```

Bracketed tags show where each part comes from. "pokeum" means reused from the fork with at most
small changes.

## Module boundaries and rules

| Module | Input → output | Must not |
| --- | --- | --- |
| ingestion | bytes → RGB array | touch recognition |
| detection | image → list of quads, each with a detection status | identify cards |
| preprocessing | image + quad → canonical 630×880 crop + quality report | drop a low-quality crop silently |
| ocr / visual | crop → signal scores | decide the answer |
| identity | signals → `IdentificationResult` | call pricing |
| catalogue | TCGdex → local store | be called at scan time over the network |
| pricing | exact card + variant → `Valuation` | guess a variant; relabel aggregates as sales |
| collection | storage and queries | compute totals that treat unknown as zero |

**Identification is independent of pricing.** A scan returns identities first; prices are a second
request per card. A pricing outage cannot fail a scan.

## Typed contracts (sketch)

```python
class IdentificationResult:
    status: Literal["exact", "ambiguous", "uncertain", "no_match", "no_card_detected"]
    card: CardRef | None                 # set only when status == "exact"
    alternates: list[Candidate]          # always returned for ambiguous / uncertain
    variant: VariantAssessment           # each attribute: confirmed | likely | undetermined
    needs: list[FollowUp]                # e.g. close-up of number strip, tilt for foil, manual pick
    evidence: dict[str, float]           # per-signal scores, for audit; not a proof of correctness

class Sale:                              # one completed transaction
    price: Decimal; currency: str; shipping: Decimal | None
    sold_on: date; condition: str | None; grader: str | None; grade: str | None
    variant: VariantKey; marketplace: str; url: str | None
    provenance: Literal["provider", "user_verified"]; retrieved_at: datetime

class Valuation:
    latest_sale: Sale | None             # separate field from the estimate
    comparable_sales: list[Sale]         # at most five shown
    median: Decimal | None; low: Decimal | None; high: Decimal | None; count: int
    aggregate_estimate: AggregatePrice | None   # labelled, with provider + provider_updated_at
    status: Literal["verified_sales", "aggregate_only", "insufficient_data", "provider_error"]
    retrieved_at: datetime; from_cache: bool; stale: bool

class PricingProvider(Protocol):
    name: str
    kind: Literal["completed_sales", "aggregate"]
    def fetch(self, card: CardRef, variant: VariantKey) -> ProviderResult: ...
```

`kind` is fixed per provider, so an aggregate can never enter `comparable_sales`.

## New work, in detail

**Multi-card detection.** Pokeum picks the single largest quad. The new detector returns every
plausible quad with non-maximum suppression, then:

- *multi-card mode:* cards on a surface, any rotation;
- *binder mode:* uses the 3×3 grid as a prior. When some pockets are found and others are not, the
  missing cells are predicted from the grid and reported as "not detected" or "empty" rather than
  dropped, so the user always sees nine numbered slots.

Each crop goes through the unchanged pokeum `Recognizer`. Crops are processed concurrently with a
bounded worker pool (pokeum's own measurement puts the useful concurrency at 2 on its hardware; ours
will be measured). A failure in one crop yields a per-card error, never a failed batch.
A learned detector is deliberately not planned until measurement shows classic CV is insufficient.

**Identity rules added on top of pokeum's fusion.**

- A result is `exact` only if the collector number was read and agrees, or the catalogue has exactly
  one card with that artwork. Otherwise it is `ambiguous`, never auto-selected.
- Variant attributes that cannot be established from the image (plain holo vs non-holo, 1st Edition
  when the stamp region is glared) are `undetermined` and generate a targeted follow-up.
- Language other than English is reported as unsupported, not matched to the English printing.

**Transaction matcher.** Our own implementation (design informed by the audit in RESEARCH.md §1.3).
Hard rejections: different number or total, different set, edition, language, variant; graded when
valuing raw and the reverse; lots and multi-quantity; proxy/replica/custom/reprint/digital terms;
anything not marked as completed. Every rejection records its reason for audit and testing.

**Collection.** Server-side SQLite replaces pokeum's browser `localStorage`, so the data survives a
phone reset and can be backed up. Totals report "valued N of M cards; K without reliable valuation".

## Caching and freshness

- Reference data: synced on demand (`sync`), versioned by sync date.
- Prices: cached with `retrieved_at`. A cached value is always shown with its age; beyond a
  configurable threshold it is flagged stale. "Refresh" forces a new fetch and shows failure
  explicitly, keeping the old value marked as old.

## Deployment and security

- Service binds to `127.0.0.1` only.
- **Tailscale** on the Mac Mini and the phone; `tailscale serve` publishes the local port over HTTPS
  with a valid certificate to devices in the tailnet only. This satisfies the browser's
  secure-context requirement for camera access without opening a port to the internet.
  Tailscale's free personal plan is expected to cover this (UNVERIFIED this session; confirm at
  setup).
- Not used: Cloudflare Tunnel or Funnel (public exposure), self-signed certificates (awkward on
  Android).
- Pokeum ships open CORS and no authentication. CORS will be restricted to the tailnet origin; a
  single shared token is added as a second layer.
- Process supervision with `launchd`. Backup = copy of the SQLite file (online backup API) plus a
  JSON/CSV export; restore is tested in Phase 5.
- Secrets, if any ever exist, live in `.env` outside version control.

## Deviations from the stated preferences

| Preference | Proposal | Why |
| --- | --- | --- |
| "Local visual matching" unspecified | DINOv2-small via ONNX Runtime + perceptual hashes | Already implemented and published by pokeum; CPU only |
| Local OCR unspecified | RapidOCR | Shares onnxruntime; no system binary, no PyTorch |
| PWA framework unspecified | Vue 3 + Vite | Inherited from pokeum, already installable with camera capture |
| Python version unspecified | 3.13 | Required by pokeum |

No deviation from FastAPI, OpenCV, SQLite or the adapter approach.
