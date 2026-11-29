# Decision log

D1–D13 were approved on 2026-11-29 with the instruction to build on the zero-cost path (pricing option C, English only). Evidence is in RESEARCH.md and DATA_SOURCES.md.

| # | Decision | Status | Rationale | Alternatives rejected |
| --- | --- | --- | --- | --- |
| D1 | Fork TBLgGamin/pokeum (MIT) at commit `33e7b94` as the foundation | Approved | Matches the preferred stack; local recognition; typed, tested, pinned; has an eval harness tracking wrong-confident results | New build (re-does existing work); carddex (no perspective correction, single card, thin); sports-card-manager (no licence, paid LLM identification) |
| D2 | Keep our additions in separate packages inside the fork | Approved | Keeps upstream merges cheap without depending on them | Editing pokeum modules in place |
| D3 | TCGdex is the card database | Approved | Free, keyless, variants and product ids; already integrated | pokemontcg.io (deprecated, registrations closed); Scrydex (paid) |
| D4 | Recognition stack: OpenCV + DINOv2-small ONNX + perceptual hashes + RapidOCR, CPU only | Approved | Already implemented; no PyTorch or system binaries at runtime | Tesseract, EasyOCR, a learned detector (not justified before measurement) |
| D5 | No automated completed-sale source; aggregates labelled as aggregates plus a manual verification workflow | Approved | No free, compliant, automated source exists (DATA_SOURCES.md §2.1) | Scraping eBay/130point, TCGplayer undocumented endpoint (terms violations); paid resellers (cost) |
| D6 | Do not use the eBay Browse API | Approved | Returns asking prices only; licence restricts deriving average selling prices | Showing active listings as context |
| D7 | Do not copy code from sports-card-manager; re-implement matcher rules independently | Approved | Repository has no licence | Requesting permission from the author (possible later) |
| D8 | Collection stored server-side in SQLite | Approved | Durable, backed up, queryable; pokeum's `localStorage` is lost with browser data | Keeping browser storage |
| D9 | Phone access through Tailscale Serve; service bound to localhost; shared token | Approved | Valid HTTPS for camera access with no public exposure | Cloudflare Tunnel / Funnel (public); self-signed certificate; LAN HTTP (camera blocked) |
| D10 | English cards only in the first release | Approved | Pokeum supports English only; mixing languages risks wrong matches | Adding Japanese now |
| D11 | PWA, not a native Android app | Approved | Pokeum's PWA already does camera capture and installs; no finding argues for native | Native app |
| D12 | Evaluation dataset built from the owner's cards before any tuning | Approved; dataset not built yet | Only 28 real photos back the upstream claims | Relying on upstream numbers or synthetic data |
| D13 | Classic CV multi-quad detector with a binder grid prior | Approved | Smallest step from the existing detector; measurable | Training an object detector now |

## Assumptions

- The Mac Mini can run Python 3.13 and onnxruntime at acceptable speed. Not yet measured.
- Tailscale's free personal plan covers two devices with HTTPS serve. Not re-checked this session.
- TCGdex remains free and available. If it disappears, the catalogue adapter is the only part to
  replace; synced reference data keeps working offline.
| D14 | The store apps run with no server (device mode): recognition, collection and prices on the phone | Approved 2026-11-29 | Owner wants an app anyone can install; measured 139 of 162 real photos correct against the server's 149, none exact-but-wrong | Server-companion app only |
| D15 | Card data is hosted outside the app, downloaded on first run, updated file by file (bundling was chosen earlier the same day, then replaced at the owner's request for a smaller, fresher app) | Approved 2026-11-29 | App is 19.5 MB instead of 163 MB; new sets without an app release; Delver's 7.8 MB app suggests the same approach | Bundling (still supported) |
| D16 | Picture match first, the user confirms variant and any uncertain identity; aggregate prices | Approved 2026-11-29 | The documented industry pattern (TCGplayer, ManaBox, Dex, CollX); already how the app behaves | Automatic variant selection |
| D17 | Japanese and Chinese cards ship as optional language packs; English is the base | Approved 2026-11-29 ("Optional") | English-only users keep the 159 MB download and 1.8 s scans; all-in-one would be 254 MB and 2.9 s | One combined download |
