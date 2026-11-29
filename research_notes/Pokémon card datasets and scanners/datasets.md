# Pokémon TCG card datasets (metadata and images), state as of 2026-11-29

Labels: **VERIFIED** = I read the page, file or API response myself on 2026-11-29. **UNVERIFIED** = search snippet or third-party statement only.

## TCGdex: cards-database repo, dumps, API terms, image CDN, redistribution

### Takeaway
TCGdex metadata is MIT-licensed, actively maintained (last commit 2026-11-24, release v2.49.0 on 2026-11-07) and is data only: images live on a separate host, assets.tcgdex.net, for which no licence is published, and that host returned HTTP 503 on every request I made on 2026-11-29. TCGdex states nothing about derived data beyond the MIT text and a site-terms line that "Pokémon card information and images are licensed by The Pokémon Company".

### Cited Findings
- VERIFIED. Licence file is plain MIT, "Copyright (c) 2021 TCGdex", granting rights to "use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies" — [LICENSE](https://raw.githubusercontent.com/tcgdex/cards-database/master/LICENSE)
- VERIFIED. README: "The Database is licensed under the MIT License" and "This database is not produced, endorsed, supported or affiliated with Nintendo or The Pokémon Company". It describes itself as "A Multilanguage Pokémon TCG Database with Cards Pictures and most of the information contained on the cards" — [README](https://raw.githubusercontent.com/tcgdex/cards-database/master/README.md)
- VERIFIED (via page scrape). Repo: 1.2k stars, 1,623 commits, latest commit 2026-11-24 ("fix(data): add missing illustrators on SWSH promos…"), latest release v2.49.0 dated 2026-11-07. Top-level folders: `data`, `data-asia`, `meta`, `scripts`, `server`, plus Dockerfile and docker-compose.yml. No image folder is listed — [GitHub repo](https://github.com/tcgdex/cards-database)
- VERIFIED. Bulk access: there is no advertised dump file; the README offers cloning the repo or self-hosting ("You can build the API yourself by using our `Dockerfile` and using it on the port 3000") — [README](https://raw.githubusercontent.com/tcgdex/cards-database/master/README.md). A Docker image `tcgdex/server` exists (UNVERIFIED, search snippet) — [Docker Hub](https://hub.docker.com/r/tcgdex/server)
- VERIFIED. Bulk listing through the API works without a key: `GET /v2/{lang}/cards` returns the whole list in one response. Counts I measured (total / entries with an `image` field): en 23,912; ja 13,156 / 3,882; fr 22,342 / 18,486; de 20,796 / 15,153; zh-tw 7,436 / 2,146; ko 239 / 0 — [api.tcgdex.net/v2/en/cards](https://api.tcgdex.net/v2/en/cards), [ja](https://api.tcgdex.net/v2/ja/cards), [fr](https://api.tcgdex.net/v2/fr/cards), [de](https://api.tcgdex.net/v2/de/cards), [zh-tw](https://api.tcgdex.net/v2/zh-tw/cards), [ko](https://api.tcgdex.net/v2/ko/cards)
- VERIFIED. API terms in the FAQ: "No. The TCGdex API is free to use and requires no API key." and "There are no published hard rate limits, but please be considerate. For bulk data needs, cache responses locally rather than fetching the same data repeatedly." REST returns JSON; GraphQL is also available — [tcgdex.dev/faq](https://tcgdex.dev/faq)
- VERIFIED. Images: "Card images are hosted separately from the card data. An image URL will be present in the API response when the image has been contributed and processed. If a card has no image field, the image has not yet been added to the database." Image contributions go through Discord — [tcgdex.dev/faq](https://tcgdex.dev/faq)
- VERIFIED. Image URL scheme `https://assets.tcgdex.net/en/swsh/swsh3/136/{quality}.{extension}`; quality `high` = 600x825, `low` = 245x337; extensions png (transparent background), jpg (black background), webp (recommended). The page states no licence or usage terms for the images — [tcgdex.dev/assets](https://tcgdex.dev/assets)
- VERIFIED. Outage observed: every request to assets.tcgdex.net (en and ja, webp and png, high and low) returned `HTTP 503` with body "no available server" at 07:14, 07:16 and 07:18 UTC on 2026-11-29, while api.tcgdex.net answered normally — [example asset URL](https://assets.tcgdex.net/en/swsh/swsh3/136/high.webp)
- VERIFIED. `api.tcgdex.net/status` is a data-completeness table per language (17 languages listed, including Japanese, Korean, Thai, Indonesian, both Chinese scripts), not an uptime page — [api.tcgdex.net/status](https://api.tcgdex.net/status)
- VERIFIED. Website terms (effective 2024-07-15, French law): "The content on the site is licensed under the Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0). Pokémon card information and images are licensed by The Pokémon Company." User obligations listed are only not hacking and not DDoS-ing. These terms name the website tcgdex.net, not the API or asset host — [tcgdex.net/terms-and-conditions](https://tcgdex.net/terms-and-conditions)
- VERIFIED. Japanese card record sample (`SV1S-001`) carries name, illustrator, rarity, set, variants, `variants_detailed` with Cardmarket/TCGplayer ids and prices updated 2026-11-28; 204 Japanese sets are listed — [card](https://api.tcgdex.net/v2/ja/cards/SV1S-001), [sets](https://api.tcgdex.net/v2/ja/sets)

### Inferences
- The MIT grant covers TCGdex's own compilation of metadata, so redistributing a derived metadata table is permitted with the copyright notice. It does not cover card images: the repo holds none, and the asset docs are silent.
- Two licences are in tension for "content": MIT (repo) and CC BY-SA 4.0 (website terms). The repo licence is the one attached to the data files.
- Japanese image coverage is thin (about 30% of Japanese entries have an image), so TCGdex alone cannot back a Japanese image index.
- An app that hot-links assets.tcgdex.net has a single point of failure; the 503s show this is a live risk. Caching or self-hosting images removes it but moves the copyright question onto the app.

### Gaps
- No official mirror or alternative host for TCGdex images was found. CardCorpus and the LeoTri Hugging Face catalogue (below) are independent image sources, not mirrors.
- Whether the 503 was a global outage or specific to my network path: I had one vantage point and found no status or incident page.
- Whether v2.49.0 ships downloadable release assets: the releases page returned 403 to me.
- No TCGdex statement on embeddings or other derived image data was found.

## PokemonTCG/pokemon-tcg-data, pokemontcg.io, images.pokemontcg.io

### Takeaway
The repo is formally deprecated but still receiving set additions (latest commit 2026-11-08), has no licence file, and both the legacy API and the image host still answer. Its only stated future is "historical and compatibility" use.

### Cited Findings
- VERIFIED. README banner: "This project is being deprecated… **The Pokémon TCG API is scheduled to be taken offline on March 1, 2027.**" and "Existing data in this repository will remain available for historical and compatibility purposes." It directs users to Scrydex, which it says offers "Card image recognition" among other features — [README](https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/README.md)
- VERIFIED. No licence: `LICENSE` at the repo root returns 404, and the repo page shows none — [LICENSE 404](https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/LICENSE), [repo page](https://github.com/PokemonTCG/pokemon-tcg-data)
- VERIFIED (via page scrape). 887 stars, 450 commits, latest commit 2026-11-08 "Add Delta Reign (me6)"; latest tagged release v2.15 dated 2025-07-25. Contents: `cards/en`, `decks/en`, `sets`, `v2_to_v1.rb`. English only, JSON, data only (image URLs, no image files) — [repo page](https://github.com/PokemonTCG/pokemon-tcg-data)
- VERIFIED. Legacy API still live without a key: `totalCount` 20,811 cards — [api.pokemontcg.io](https://api.pokemontcg.io/v2/cards?pageSize=1&select=id)
- VERIFIED. images.pokemontcg.io still served: `base1/4_hires.png` returned HTTP 200, image/png, 844,907 bytes, `cache-control: public, max-age=31536000`, behind Cloudflare from S3 — [image](https://images.pokemontcg.io/base1/4_hires.png)
- VERIFIED. The API docs page carries the notice that existing keys "will continue to function through March 1, 2027" and no terms for images — [docs.pokemontcg.io](https://docs.pokemontcg.io/)
- VERIFIED. Scrydex terms prohibit users to "Resell, sublicense, redistribute, mirror, or commercially exploit the Services without prior written authorization from Scrydex" and to "extract source code, models, prompts, datasets, or proprietary technology from the Services" — [scrydex.com/terms](https://scrydex.com/terms)
- UNVERIFIED. A third party reports its client downloads card images from "images.pokemontcg.io and images.scrydex.com", which suggests Scrydex runs a successor image host — [CurseForge listing](https://www.curseforge.com/minecraft/mc-mods/cobbletcg-client)

### Inferences
- With no licence, the repo is "all rights reserved" by default for whatever is protectable in it; many downstream datasets relabel it MIT or CC anyway (see Hugging Face section), which the source does not support.
- Nothing promises that images.pokemontcg.io survives the 2027-03-01 API shutdown. The README promises only that the JSON in the repo stays.
- Scrydex terms rule out building a redistributable index from Scrydex-served data without written permission.

### Gaps
- No stated terms of use for images.pokemontcg.io were found anywhere.
- Whether the image host is switched off on 2027-03-01 is not stated.

## Hugging Face datasets and models

### Takeaway
Two new, large, current entries change the picture: CardCorpus publishes a CC BY 4.0 fingerprint index of 256,216 card pictures (the only openly licensed embedding index I found), and LeoTri/pokemon-card-catalogue redistributes 272,526 card images (36.7 GB) with CC BY 4.0 metadata but an explicit "no licence to the artwork". The older, better-known sets are small English captioning sets derived from pokemontcg.io.

### Cited Findings
- VERIFIED. **cardcorpus/pokemon-card-scanner** (model repo, created 2026-11-13): "Models and a reference index that name Pokémon trading cards in photos… in any of sixteen languages… from 1996 to 2026." `index/` holds "256,216 fingerprints of pictures of 214,178 cards, the print picker's gallery (67,510 fingerprints)"; "the index is float16. The whole repository is about 572 MB"; index as of 2026-11-27 — [model card](https://huggingface.co/cardcorpus/pokemon-card-scanner/raw/main/README.md)
- VERIFIED. Its licence table: `index/` "the reference index: fingerprints of card pictures and the cards they show" is **CC BY 4.0**; the matcher is a DINOv3 fine-tune under the DINOv3 License ("The matcher, and anything derived from it, may only be distributed under the DINOv3 License with a copy of it"); other models Apache 2.0. Also: "It holds fingerprints, not card pictures." and "The licences above cover the CardCorpus Authors' own work and grant no rights in theirs." — [LICENSE.md](https://huggingface.co/cardcorpus/pokemon-card-scanner/raw/main/LICENSE.md)
- VERIFIED. **LeoTri/pokemon-card-catalogue** (last modified 2026-11-28): "272,526 pictures of Pokémon cards (198,849 distinct cards, 1,090 sets, 14 languages: every TCGdex language plus the Asian editions)… 36.7 GB of WebP in 74 Parquet shards"; images "width 112 to 2,772 px, median 600 x 825"; card ids are TCGdex ids; includes a `sha256` column — [dataset card](https://huggingface.co/datasets/LeoTri/pokemon-card-catalogue/raw/main/README.md)
- VERIFIED. Its licence: metadata CC BY 4.0; "The pictures are not covered by that licence… The pictures are redistributed for research and card identification only (training and evaluating card detectors, matchers and scanners). No licence to the artwork is granted by this dataset, and using it commercially is at your own risk." A takedown route via GitHub issues is offered — [LICENSE.md](https://huggingface.co/datasets/LeoTri/pokemon-card-catalogue/raw/main/LICENSE.md)
- VERIFIED. **LeoTri/pokemon-card-photos** (CC BY-NC 4.0, 2026-11-28): 2,462 real-world photos (eBay listings, graded slabs, classified ads), 975 MiB, with card corner quads and TCGdex ids; meant for evaluating detection and identification — [dataset card](https://huggingface.co/datasets/LeoTri/pokemon-card-photos/raw/main/README.md)
- VERIFIED. **TheFusion21/PokemonCards**: licence tag cc-by-nc-4.0, English, "nearly 13k instances", holds `image_url` strings pointing at `https://images.pokemontcg.io/..._hires.png` plus generated captions, not image bytes; last modified 2022-11-21; 55 likes. "Licensing Information: [More Information Needed]" — [dataset card](https://huggingface.co/datasets/TheFusion21/PokemonCards/raw/main/README.md), [listing API](https://huggingface.co/api/datasets?search=pokemon-card&limit=100)
- VERIFIED (listing metadata only, cards not all read). Others: bhavnicksm/PokemonCardsPlus (13,139 rows, image URLs as strings, no licence, 2023-09-17); tooni/pokemoncards (MIT tag, cards/decks/sets CSV with image URLs, 2024-10-20, mirrors github.com/tooniez/pokemoncards_tcg); WyldKnyght/pokemon_tcg_data_cards (MIT tag, empty card, 2023-06-25); jyesr/pokemon-tcg-grading (20K+ front/back scans at 2400 px with PSA grade, no licence tag, 2026-05-02); calciphil/PokemonCards (cc-by-nc-4.0, 2026-02-13); antokun/pokemon-card-segmentation (cc0-1.0, 2025-04-19); stevelohwc/pokemon_card_image_for_authenticity_classification (MIT, <1K, 2026-03-03) — [listing API](https://huggingface.co/api/datasets?search=pokemon-card&limit=100), [PokemonCardsPlus](https://huggingface.co/datasets/bhavnicksm/PokemonCardsPlus/raw/main/README.md), [tooni](https://huggingface.co/datasets/tooni/pokemoncards/raw/main/README.md), [jyesr](https://huggingface.co/datasets/jyesr/pokemon-tcg-grading/raw/main/README.md)

### Inferences
- The MIT/CC0/CC BY-NC tags on image or URL sets are the uploader's label on their own packaging; none shows permission from the rights holders, and the pokemontcg.io source they draw on has no licence.
- For a scanner, LeoTri's catalogue is the largest ready-made image corpus keyed by TCGdex ids, and the photo set is a usable evaluation benchmark, but its own terms flag commercial use as "at your own risk".
- Reusing the CardCorpus index as-is requires the matching DINOv3-derived matcher (fingerprints are model-specific), which brings the DINOv3 License into the app.

### Gaps
- Hugging Face rate-limited my searches for "pokemon" and "pokemon-cards"; the listing above comes from the "pokemon-card", "pokemon tcg" and "tcg" queries and may miss datasets.
- I did not read the DINOv3 License text, so its commercial terms are not assessed here.
- Fingerprint dimension of the CardCorpus index was not confirmed (a "512 → 256" orientation head suggests 512, unconfirmed).

## Kaggle datasets

### Takeaway
The most relevant Kaggle set is ellimaaac's "Pokemon TCG - All Card Images" (21,340 images, 197 sets, 3.72 GB, labelled CC0, updated mid-November 2026). The CC0 label is the uploader's and is not credible for third-party card art.

### Cited Findings
- VERIFIED (via page scrape, cached 2026-11-28). ellimaaac/pokemon-tcg-all-image-cards: "more than 20,000 images… 197 sets, 21 340 cards", one folder per set, 3.72 GB, licence shown "CC0: Public Domain", "Updated 16 days ago", expected update frequency quarterly, 2,616 downloads. Image source and resolution not stated — [Kaggle](https://www.kaggle.com/datasets/ellimaaac/pokemon-tcg-all-image-cards)
- UNVERIFIED. priyamchoksi/pokemon-cards: "detailed information about various Pokémon cards, including images, attributes, and descriptions" — [Kaggle](https://www.kaggle.com/datasets/priyamchoksi/pokemon-cards)
- UNVERIFIED. The Pokémon Company ran official Kaggle competitions ("PTCG AI Battle Challenge" Simulation and Strategy) whose data includes `JP_Card_Data.csv` and EN/JP card id lists; this is gameplay data for a limited card pool, not an image set — [competition data](https://www.kaggle.com/competitions/pokemon-tcg-ai-battle-challenge-strategy/data)
- UNVERIFIED. kanchana1990/e-commerce-pokmon-card-pricing-data: 542 sold listings, 32 columns (pricing, not catalogue) — [Kaggle](https://www.kaggle.com/datasets/kanchana1990/e-commerce-pokmon-card-pricing-data)

### Inferences
- The 21,340 count is close to pokemontcg.io's 20,811, so that API is the likely image source; this is a guess, the page does not say.

### Gaps
- Kaggle competition rules and data licence for the official card CSVs were not read.
- No Kaggle dataset with Japanese card images was found.

## TCGCSV

### Takeaway
TCGCSV is a free, keyless daily mirror of TCGplayer's catalogue and prices as CSV/JSON, covering both "Pokemon" (category 3, 222 groups) and "Pokemon Japan" (category 85, 463 groups), with image URLs pointing at TCGplayer's CDN and a daily price archive since 2024-02-08. It publishes no licence; permission is described as "implicit".

### Cited Findings
- VERIFIED. "This website lets you download information including the prices of trading cards and products in a spreadsheet (CSV). It also functions as a public entrypoint for information from TCGplayer's API including categories, groups, products, and prices"; "All content updates everyday around 20:00:00 UTC"; SKU-level (per-condition) data is not shared — [tcgcsv.com](https://tcgcsv.com/)
- VERIFIED. Last update stamp read: 2026-11-28T20:04:19+0000 — [last-updated.txt](https://tcgcsv.com/last-updated.txt)
- VERIFIED. Category 3 "Pokemon" has 222 groups, the newest being "ME07: Flowing Fists" (published 2027-02-06, i.e. pre-release); category 85 "Pokemon Japan" has 463 groups — [groups 3](https://tcgcsv.com/tcgplayer/3/groups), [groups 85](https://tcgcsv.com/tcgplayer/85/groups), [categories](https://tcgcsv.com/tcgplayer/categories)
- VERIFIED. Product records include sealed products and singles, with `productId`, `name`, `cleanName`, `imageUrl` (e.g. `https://tcgplayer-cdn.tcgplayer.com/product/283388_200w.jpg`, a 200 px wide thumbnail), `url`, `extendedData` (card text, rarity, number); Silver Tempest returned 255 products — [products](https://tcgcsv.com/tcgplayer/3/3170/products)
- VERIFIED. FAQ: scraping is allowed ("go ahead!") with an identifiable User-Agent; "Are there any attribution rules or guidelines? Nope. A link thanking TCGCSV is always appreciated."; "How do I get permission to use TCGCSV? You don't. Permission is implicit." Price archives: `https://tcgcsv.com/archive/tcgplayer/prices-YYYY-MM-DD.ppmd.7z` from 2024-02-08 — [FAQ](https://tcgcsv.com/faq)
- VERIFIED. FAQ on images: "How do I get permission from each card game to use their copyright/images? For the most part, you can't. Card game copyright is an extremely nebulous grey area." It observes that "Marketplaces generally seem to be allowed to use the images for display/identification. Digital binder and deckbuilding tools generally seem to be allowed to use the images as well", warns that pack-opening simulators "get shut down frequently", and ends "I am not a lawyer." It is a one-person hobby project — [FAQ](https://tcgcsv.com/faq)

### Inferences
- TCGCSV's value is the product-id and price layer and a Japanese product catalogue; the images are TCGplayer's product photos, served by TCGplayer, and TCGCSV cannot license them.
- The underlying data is TCGplayer's, so TCGplayer's own API terms sit behind the "implicit" permission. I did not read those terms.

### Gaps
- TCGplayer's API terms on redistribution and image use were not checked.
- Larger image sizes on the TCGplayer CDN (beyond `_200w`) were not tested.

## Japanese-language sources

### Takeaway
Three community sources carry Japanese cards: TCGdex (13,156 entries, 3,882 with images), TCGCSV's "Pokemon Japan" category (463 groups) and CardCorpus (a `japanese` catalog within 223,035 cards across 16 languages). I could not verify the terms of the official Japanese database pokemon-card.com.

### Cited Findings
- VERIFIED. TCGdex ja: 13,156 cards, 3,882 with an image URL, 204 sets — [cards](https://api.tcgdex.net/v2/ja/cards), [sets](https://api.tcgdex.net/v2/ja/sets)
- VERIFIED. CardCorpus dataset (snapshot 2026-11-27): "2,244 sets, 223,035 cards, 323,887 variants… 915,703 links between the same card in different languages, 20,105 paintings shared across cards"; catalogs include `japanese`, `korean`, `zh-hans`, `zh-hant`, `thai`, `indonesian` — [dataset README](https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/main/README.md), [scanner README](https://raw.githubusercontent.com/cardcorpus/pokemon-card-scanner/main/README.md)
- VERIFIED. TCGCSV category 85 "Pokemon Japan": 463 groups — [groups 85](https://tcgcsv.com/tcgplayer/85/groups)
- VERIFIED. LeoTri/pokemon-card-catalogue lists `ja`, `ko`, `zh`, `th`, `id` among its languages — [dataset card](https://huggingface.co/datasets/LeoTri/pokemon-card-catalogue/raw/main/README.md)
- UNVERIFIED. jpn-cards.com exposes Japanese set and card JSON, wrapped by a community C# SDK — [SDK repo](https://github.com/Serraniel/japanese-pokemon-cards-sdk-csharp)
- UNVERIFIED. Community scrapers of the official pokemon-card.com exist as gists and small repos (e.g. type-null/PTCG-database) — [gist](https://gist.github.com/KevinGutowski/371b37db85b0e5bad110f678d2e63188), [PTCG-database](https://github.com/type-null/PTCG-database)

### Inferences
- For Japanese image coverage, CardCorpus and the LeoTri catalogue are far ahead of TCGdex's own asset host.

### Gaps
- pokemon-card.com terms of use and robots policy were not read.
- jpn-cards.com status, coverage and terms were not checked.
- Per-language card counts inside CardCorpus were not extracted.

## Other sources: CardCorpus, malie.io, Limitless, pkmncards, Bulbapedia, Serebii, PokéAPI, pokemon.com

### Takeaway
CardCorpus is the standout: CC BY 4.0 metadata for 223,035 cards with a 148 MB bulk zip and a separate image CDN. PokéAPI has no TCG endpoints. Limitless's public API is tournament data. I could not read pokemon.com's terms.

### Cited Findings
- VERIFIED. **CardCorpus dataset** bulk download: `https://github.com/cardcorpus/pokemon-card-dataset/releases/latest/download/cardcorpus-dataset.zip` "(148 MB, 1415 MB unpacked) with a `SHA256SUMS` file"; live copy at pokemon.cardcorpus.com/v1/index.json "updated more often than this repository"; includes TCGplayer and Cardmarket product ids. "Pictures are not included. Each picture is an id, and `v1/index.json`'s `pictures` turns it into an image url." — [README](https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/main/README.md)
- VERIFIED. Licence: "The data is licensed under CC BY 4.0. Credit "CardCorpus" with a link to this repository or cardcorpus.com." NOTICE: "Card pictures and text are © The Pokémon Company, Nintendo, Creatures, GAME FREAK and, for older cards, Wizards of the Coast… The licence above covers the CardCorpus Authors' own work and grants no rights in theirs." — [README](https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/main/README.md), [NOTICE](https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/main/NOTICE)
- VERIFIED. Image URL template in the live index: `https://img.cardcorpus.com/s1/{width}/{id}.avif` with widths 240, 480, 960; price endpoints at prices.cardcorpus.com — [index.json](https://pokemon.cardcorpus.com/v1/index.json)
- VERIFIED. **malie.io**: processed Pokémon TCG Live card metadata and images at `https://cdn.malie.io/file/malie-io/tcgl/export/index.json` in six languages (en, fr, it, de, es, pt-BR), "including images and the foil and etching layers for any foil/holo cards", updated "semi-automatically from TCGL about once per day"; coverage note says sets "up through Prismatic Evolutions". Asks for a credit: "This is not a legal or licensing requirement" — [malie.io/static](https://malie.io/static/)
- VERIFIED. **PokéAPI** root lists 48 resources (pokemon, move, item, etc.) and none for cards or TCG — [pokeapi.co/api/v2](https://pokeapi.co/api/v2/)
- VERIFIED. **Limitless** developer API "provides several endpoints for accessing data like placings, decklists and matches"; no key needed, rate-limited; keys "only given out to public-facing projects". It is tournament data, not a card catalogue — [docs.limitlesstcg.com](https://docs.limitlesstcg.com/developer.html)
- UNVERIFIED. pkmncards.com has no API; a third-party scraper exists — [PkmnCardsScraper](https://github.com/multimeric/PkmnCardsScraper)
- VERIFIED (GitHub search listing only). Other repos: cristobalmitchell/pokemon-tcg ("20,776 cards, 28,412 attacks… 177 sets" as CSV and SQLite, English, pushed 2026-11-25, licence "NOASSERTION"); PocketDecks/pokemon-tcg-pocket-cards (TCG Pocket only, AGPL-3.0) — [cristobalmitchell/pokemon-tcg](https://github.com/cristobalmitchell/pokemon-tcg), [PocketDecks](https://github.com/PocketDecks/pokemon-tcg-pocket-cards)
- UNVERIFIED. A comparison page lists "CardDex" as an "Open card database (MIT licence)" with Japanese cards — [carddex.dev/compare](https://carddex.dev/compare)

### Inferences
- CardCorpus appeared in November 2026 (model repo created 2026-11-13, snapshot 2026-11-27). It is very new, so longevity and image-host stability are unproven.
- malie.io images are extracted from the official digital client, which is a different provenance from scans and carries its own risk.

### Gaps
- pokemon.com legal and terms-of-use pages returned an empty bot-block response; the official wording on scraping and reuse is not captured here.
- Bulbapedia and Serebii terms were not checked. Bulbapedia text is commonly cited as CC BY-NC-SA with images excluded; I did not verify this.
- Terms of use for img.cardcorpus.com images were not found.
- CardDex was not examined.

## Legal position and distributed embedding/hash indexes

### Takeaway
Every source that addresses ownership attributes card pictures and text to The Pokémon Company, Nintendo, Creatures and GAME FREAK (and Wizards of the Coast for older cards), and none grants rights in the images. Exactly one project found distributes an embedding index under an open licence: CardCorpus, CC BY 4.0, with the explicit framing that it "holds fingerprints, not card pictures".

### Cited Findings
- VERIFIED. CardCorpus licenses its index CC BY 4.0 and states: "It holds fingerprints, not card pictures." and "The licences above cover the CardCorpus Authors' own work and grant no rights in theirs." — [LICENSE.md](https://huggingface.co/cardcorpus/pokemon-card-scanner/raw/main/LICENSE.md)
- VERIFIED. The scanner code is Apache 2.0 and its README repeats that weights and index "carry their own licences" — [scanner README](https://raw.githubusercontent.com/cardcorpus/pokemon-card-scanner/main/README.md)
- VERIFIED. Explicit permission for derived works on metadata: TCGdex (MIT) — [LICENSE](https://raw.githubusercontent.com/tcgdex/cards-database/master/LICENSE); CardCorpus (CC BY 4.0) — [NOTICE](https://raw.githubusercontent.com/cardcorpus/pokemon-card-dataset/main/NOTICE); LeoTri catalogue metadata (CC BY 4.0) — [LICENSE.md](https://huggingface.co/datasets/LeoTri/pokemon-card-catalogue/raw/main/LICENSE.md)
- VERIFIED. No licence at all: PokemonTCG/pokemon-tcg-data — [LICENSE 404](https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master/LICENSE). Redistribution forbidden without written consent: Scrydex — [terms](https://scrydex.com/terms)
- VERIFIED. Image redistribution with an explicit disclaimer rather than a licence: LeoTri ("redistributed for research and card identification only… using it commercially is at your own risk") — [LICENSE.md](https://huggingface.co/datasets/LeoTri/pokemon-card-catalogue/raw/main/LICENSE.md)
- VERIFIED. TCGdex's site terms: "Pokémon card information and images are licensed by The Pokémon Company." — [terms](https://tcgdex.net/terms-and-conditions)
- VERIFIED. Community practice as described by TCGCSV's maintainer (opinion, not law): display and identification uses in marketplaces, binders and deckbuilders "generally seem to be allowed"; products seen as profiteering "are generally shutdown" — [FAQ](https://tcgcsv.com/faq)
- UNVERIFIED. Another API vendor states: "Card artwork belongs to the publishers and artists, and each image source sets its own terms, so your use of their images is between you and them." — [justtcg.com](https://justtcg.com/)
- VERIFIED (GitHub search listing). Other open scanner repos (NolanAmblard/Pokemon-Card-Scanner, 68 stars, no licence, last push 2022; 1vcian/Pokemon-TCGP-Card-Scanner, 66 stars, no licence) exist; I did not confirm whether they ship a precomputed hash database — [NolanAmblard](https://github.com/NolanAmblard/Pokemon-Card-Scanner), [1vcian](https://github.com/1vcian/Pokemon-TCGP-Card-Scanner)

### Inferences
- No dataset can grant image rights, because none of the publishers holds them. The practical split is: metadata is openly licensed in several places; images are tolerated-use everywhere.
- The CardCorpus precedent is the closest match to the app's plan: a fingerprint index distributed separately from pictures, under CC BY 4.0, with a disclaimer that the licence covers only the authors' own work. It is three weeks old and untested by any rights holder, so it shows what a peer project does, not that the approach is legally safe.
- Whether an embedding or perceptual hash of a copyrighted image is itself a derivative work is a legal question none of these sources answers. This needs a lawyer if the app is commercial.

### Gaps
- The Pokémon Company's own published position (pokemon.com legal page) could not be read.
- No case, takedown notice or rights-holder statement about fingerprint/embedding indexes of card images was found.
- I did not survey closed-source scanner apps or how they source reference images.
