# How other card scanner apps work

Researched 2026-11-29. **V** = read on the company's own site, help centre, engineering blog or
store listing. **U** = third party or inference. Most of these companies do not publish internals;
"not disclosed" means exactly that.

## Comparison

| App | Where recognition runs | Approach | Price source | How card data reaches the phone | Business model | Evidence |
|---|---|---|---|---|---|---|
| TCGplayer | Not disclosed | "Roca Vision"; matches to a catalogue item with confidence tiers (V) | Own marketplace | Not disclosed | Free; feeds the marketplace | Medium |
| Collectr | Not disclosed (U: online only) | Not disclosed; says it matches the printing (V) | Not stated (U: TCGplayer plus eBay) | Not disclosed | Freemium, $7.99/month or $59.99/year; unlimited scans paid (V) | Low |
| Dex | Not disclosed | Not disclosed; variants are assigned by the user (V) | TCGplayer, Cardmarket, CardTrader, eBay (V) | Not disclosed | Freemium; scanner is paid (V) | Medium |
| Dragon Shield | Not disclosed (261 MB app) | "Image recognition", any language (V) | TCGplayer, Cardmarket (V) | Not disclosed | Free with in-app purchases | Low |
| Delver | **On the device**; works offline, also in a browser (V) | Several "recognition models" (V) | TCGplayer, Cardmarket (V) | Database updated with an app release per set (V) | Free unlimited scans; Pro $4/month (V) | High |
| ManaBox | Not stated; card search is offline (V) | Matches the artwork; user or a set lock resolves reprints (V) | TCGplayer, Cardmarket, Card Kingdom, others (V) | Stored locally, optional sync (V) | $2.49/month or $22.99/year (V) | Medium |
| CollX | Not disclosed (U: server; 20M+ cards) | Deep-learning visual search, then a variant picker (V) | Crawls public sale data; median of the last 10 sales in six months (V) | Server catalogue | Own marketplace, Pro tier, eBay affiliate (V) | Medium |
| Ludex | Not disclosed | "AI" identification (V) | eBay completed sales and other marketplaces (V) | Not disclosed | Free scans, memberships, eBay affiliate (V) | Low |
| PokéCardex | **On the device**, "100% offline" (V) | Not disclosed | Cardmarket, TCGplayer (V) | On the device, 97 MB app (V) | Freemium | Medium |
| PSA (internal grading tool, not the app) | Server | Feature vectors from a neural network plus nearest-neighbour search; perceptual hashing and keypoints were tried and rejected (V) | n/a | n/a | Internal | High |

## The common pattern

- **Recognition is picture similarity against reference card images, not text reading.** The app
  matches the artwork, then asks the user to settle the reprint, variant and language. TCGplayer,
  ManaBox, Dex and CollX all document that manual step.
- **Variants are mostly left to the user.** Dex tells users to sort piles by variant before
  scanning. TCGplayer matches foreign cards to the English print and has the user fix the language,
  and lists basic Energies, Shadowless Base Set and recent silver-border reprints as weak spots.
- **Prices are aggregates** from TCGplayer and Cardmarket. eBay sold data appears in the
  US and sports-leaning apps (CollX, Ludex), which are eBay affiliates. Individual sold listings
  are rare.
- **The scanner is the paid feature**, at roughly $2.50 to $8 a month, or it is given away to feed
  a marketplace.
- **Legal posture is a disclaimer.** Every Pokémon app checked says it is not affiliated or
  endorsed; none states a licence for card images.

## Exceptions

- Delver and PokéCardex run fully offline; Delver gives unlimited scans free and ships its card
  database as app updates.
- CollX builds its own prices by crawling public sales instead of using TCGplayer.

## Outsourced recognition

Ximilar sells card identification by the request (V): about 100 free identifications a month, then
roughly 0.6 to 1.1 US cents each. No evidence was found that any app above uses it.

## Not established

- Where recognition runs for Collectr, Dex, Dragon Shield, TCGplayer's consumer app, Ludex and CollX.
- Any model or framework details, or whether any app outsources recognition.
- How any app obtains TCGplayer or eBay data contractually. TCGplayer's API is closed to new
  developers (V).
- Any Pokémon Company licence, or any takedown more recent than the 2014 Pokellector lawsuit (U).
- Independent accuracy benchmarks: none exist. Published comparisons are written by competing apps.

Main sources: help.tcgplayer.com (Scan & Identify), getcollectr.com, dextcg.com/help, delver.app,
manabox.app/guides, collx.app/faq, ludex.com/features, blog.collectors.com/image-search,
ximilar.com/pricing, and each app's App Store listing.
