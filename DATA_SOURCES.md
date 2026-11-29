# Data sources

Checked 2026-11-29. Evidence labels are defined in [README.md](README.md).

## 1. Card database: TCGdex (recommended)

- Free, no API key: "The TCGdex API is free to use and requires no API key." No published hard rate
  limits; asks clients to cache locally. (VERIFIED, https://tcgdex.dev/faq)
- English catalogue: 221 sets, 24,140 cards (VERIFIED, live `GET /v2/en/sets`).
- Japanese catalogue exists: 204 sets (VERIFIED, live `GET /v2/ja/sets`). Image coverage for
  Japanese cards was not checked.
- Each card carries variant flags and, per detailed variant, TCGplayer and Cardmarket product ids.

Real response, trimmed (`GET https://api.tcgdex.net/v2/en/cards/base1-4`):

```json
{
  "id": "base1-4", "localId": "4", "name": "Charizard", "rarity": "Rare",
  "variants": {"firstEdition": true, "holo": true, "normal": false, "reverse": false, "wPromo": false},
  "variants_detailed": [
    {"type": "holo", "subtype": "unlimited",
     "thirdParty": {"cardmarket": 273699, "tcgplayer": 42382},
     "pricing": {
       "cardmarket": {"updated": "2026-11-28T16:33:09.457Z", "unit": "EUR",
                      "avg": 453.87, "low": 85, "trend": 441.68, "avg7": 334.02, "avg30": 394.91},
       "tcgplayer": {"unit": "USD", "updated": "2026-11-28T16:33:09.710Z",
                     "holofoil": {"productId": 42382, "lowPrice": 475, "midPrice": 719.99,
                                  "highPrice": 3499.1, "marketPrice": 1022.84}}}},
    {"type": "holo", "subtype": "shadowless", "stamp": ["1st-edition"],
     "thirdParty": {"tcgplayer": 106999, "cardmarket": 660224}},
    {"type": "holo", "subtype": "shadowless",
     "thirdParty": {"tcgplayer": 106999, "cardmarket": 660224}},
    {"type": "holo", "subtype": "1999-2000-copyright"}
  ]
}
```

Data-quality findings from this one response (VERIFIED):

- **1st Edition shadowless and non-1st shadowless share the same product ids and the same price
  block.** They are very differently valued cards. TCGdex pricing cannot be trusted to separate
  edition variants; our pricing layer must treat such shared ids as "variant not priced".
- The `1999-2000-copyright` variant has no price at all.
- Live variant keys are `normal` / `holofoil` / `reverse-holofoil`; the docs show `reverse` / `holo`.
  The adapter must be written against observed responses and tested with recorded fixtures.

**Pokémon TCG API (pokemontcg.io): rejected.** "The Pokémon TCG API is deprecated. New account
registrations are no longer available. Existing API keys will continue to function through
March 1, 2027." (VERIFIED, https://docs.pokemontcg.io/; the API returned HTTP 502 during testing.)
Its successor Scrydex has no free tier ($29/month and up; VERIFIED, https://scrydex.com/pricing).

## 2. Pricing

### 2.1 Bottom line — product blocker

**No source provides individual completed sales of ungraded cards that is simultaneously automated,
within the provider's terms, and free.** Every candidate fails at least one test.

| Source | Individual completed sales? | Free? | Compliant automated access? | Verdict |
| --- | --- | --- | --- | --- |
| eBay Marketplace Insights API | Yes | — | No — restricted to approved partners under contract | Not obtainable |
| eBay Finding API `findCompletedItems` | Formerly | — | Decommissioned 2025-02-04 | Dead |
| eBay Browse API | No, active listings only | Yes | Yes, with licence limits | Asking prices; not used |
| eBay sold-listing pages (scraping) | Yes, 90 days | Yes | No — prohibited; bot-blocked (403) | Prohibited |
| eBay sold search / Terapeak, by a human | Yes, 90 days / 3 years | Yes | Manual only | **Manual workflow** |
| 130point | Yes | Yes | No — "any automated use … is prohibited"; Cloudflare challenge | Prohibited |
| TCGplayer official API | No | — | Closed to new developers | Not obtainable |
| TCGplayer `mpapi…/latestsales` (undocumented) | Yes, with condition | Yes | No — terms forbid crawling/scraping | Works, non-compliant; not used |
| TCGCSV | No, aggregates | Yes | Yes, within its guidelines | Usable aggregate |
| **TCGdex pricing** | No, aggregates | Yes | Yes | **Recommended aggregate** |
| Cardmarket API | No public sales | — | Closed to new applicants | Not obtainable |
| Cardmarket price-guide JSON | No, aggregates | Yes | Terms not readable | Skip (TCGdex already carries it) |
| PriceCharting API | No ("historic sales are not supported") | No, paid | Yes if paid | Rejected |
| PkmnPrices | Yes, raw and graded, with listing link | No — sales need Pro, $14.99/mo | Via API; reseller of eBay data | Cheapest paid route; needs approval |
| PokeTrace | Pro only ($19.99/mo, UNVERIFIED) | Free tier: averages only, 100 req/day | Via API; reseller | Optional |
| PokemonPriceTracker | Graded only, $99/mo | Free tier has no sales | Via API; reseller | Rejected |
| JustTCG | No | 100 req/day, non-commercial | Yes | Aggregates only |
| PSA public API | No (cert lookup only) | Yes | — | Not applicable to raw cards |

### 2.2 Supporting quotes (all VERIFIED unless marked)

- **eBay restricted APIs** — API License Agreement: restricted APIs are those "that provide
  information about market trends, pricing strategies, sales volumes… Access is specially granted to
  select Developers." Buy API requirements: "The use of eBay's Buy APIs in production is intended
  for eBay partners only… There is no guarantee that your application for production use of the APIs
  will be approved." The Insights documentation itself now sits behind a developer sign-in and was
  not read.
- **eBay Finding API** — deprecation status page: "Finding API | All | 2025/02/04 | This API has been
  replaced by the Browse API."
- **eBay Browse API** — no sold/completed filter. The licence also requires written permission to
  use eBay content "in any way that enables derivation of… Average selling price".
- **eBay scraping** — User Agreement (effective 2026-06-28): users may not "use any robot, spider,
  scraper, data mining tools… or other automated means… to access our Services for any purpose,
  except with the prior express permission of eBay". One reachability check returned HTTP 403.
- **eBay manual research** — "eBay completed listings results include only listings that have
  recently ended sold in the previous 90 days." Terapeak: "Product research gives you access to the
  last 3 years of eBay sales data", for sellers with Seller Hub.
- **130point** — Terms: "any automated use of the Platform or its Services is prohibited."
- **TCGplayer** — "We are no longer granting new API access at this time." Terms of Service: "You
  agree not to crawl, scrape or spider any of our websites without express permission from us."
  One unauthenticated request to the undocumented endpoint did return real sales (price, shipping,
  condition, variant, language, order date; no listing URL). It was called once to establish the
  fact and must not be built upon.
- **TCGCSV** — daily mirror of TCGplayer aggregates. "you will not be able to get prices for each
  condition of a card." Guidelines: sync at most daily, no requests from user-facing apps, custom
  User-Agent, under 10,000 requests/day.
- **PriceCharting** — "You must have a paid subscription to access the API." "Historic prices and
  historic sales are not supported."

Third-party resellers of eBay sold data carry a provenance risk: we cannot verify how they obtain
it, and their continued availability is not guaranteed.

### 2.3 What we will do

1. **Automated estimate — TCGdex aggregated prices.** Shown as "Aggregated market price
   (TCGplayer market / Cardmarket trend, via TCGdex)", with the provider's own `updated` timestamp
   *and* our retrieval timestamp. Never shown as a sale, never counted as a transaction.
   Covers near-mint-ish market level only: no per-condition data exists in any free source.
2. **Completed sales — manual verification workflow.** The app builds a precise eBay sold-search
   link for the exact card (name, number/total, set, variant terms, negative terms such as
   `-lot -proxy -PSA -BGS -CGC`). The user opens it in their own browser, then records the sales
   they judge comparable: price, shipping, currency, date, condition, listing URL. These are stored
   as "user-verified sale" with entry timestamp. The app never fetches eBay pages itself.
   Median, range, last five and "most recent verified sale" are computed only from these records.
3. **With fewer than the minimum number of qualifying records:** display
   "Insufficient verified sales data." No fallback to an estimate in that field.
4. **Provider abstraction stays in place** so that an approved source can be added later without
   touching the rest of the app.

### 2.4 Options that need your decision

- **A. Apply for eBay Marketplace Insights access.** Free to apply; approval for a personal project
  is unlikely given the partner-only wording. Costs nothing to try.
- **B. Approve a paid adapter** (PkmnPrices Pro, $14.99/month, VERIFIED price) for automated
  individual raw sales with listing links. Violates the $0 target; reseller provenance risk.
- **C. Stay at $0** with aggregates plus manual verification (the plan above).

Recommendation: **C now, A in parallel.** Revisit B only if manual verification proves too slow in
real use.
