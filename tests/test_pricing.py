import json
from pathlib import Path

import pytest

from app.collection.store import UserStore
from app.models import CardRef
from app.pricing.matcher import match_title, sold_search_url
from app.pricing.models import (
    INSUFFICIENT_MESSAGE,
    AggregateResult,
    Finish,
    Sale,
    ValuationStatus,
    VariantKey,
)
from app.pricing.service import PricingService, summarize_sales, validate_sale
from app.pricing.tcgdex_provider import TCGdexAggregateProvider, parse_card_pricing

FIXTURES = Path(__file__).parent / "fixtures"
NOW = "2026-11-29T12:00:00+00:00"

CHARIZARD = CardRef(
    card_id="base1-4",
    name="Charizard",
    set_id="base1",
    set_name="Base Set",
    number="4",
    number_total=102,
    has_holo=True,
    has_normal=False,
    has_first_edition=True,
)
FURRET = CardRef(
    card_id="swsh3-136",
    name="Furret",
    set_id="swsh3",
    set_name="Darkness Ablaze",
    number="136",
    number_total=189,
    has_reverse=True,
    has_normal=True,
)
HOLO = VariantKey(Finish.HOLO)
NORMAL = VariantKey(Finish.NORMAL)
REVERSE = VariantKey(Finish.REVERSE_HOLO)


def load(card_id: str) -> dict:
    return json.loads((FIXTURES / f"tcgdex_{card_id}.json").read_text())


def sale(price: float, day: str, **kw) -> Sale:
    return Sale(
        price=price,
        currency=kw.pop("currency", "USD"),
        sold_on=day,
        marketplace="ebay",
        recorded_at=NOW,
        **kw,
    )


# --- matcher ---------------------------------------------------------------
@pytest.mark.parametrize(
    "title",
    [
        "Charizard 4/102 Base Set Holo Rare Unlimited Pokemon Card LP",
        "Pokemon Charizard Holo #4 Base Set 1999 WOTC",
        "CHARIZARD 004/102 holo rare base set",
    ],
)
def test_matcher_accepts_true_comparables(title):
    assert match_title(CHARIZARD, HOLO, title).accepted


@pytest.mark.parametrize(
    ("title", "reason"),
    [
        ("PSA 9 Charizard 4/102 Base Set Holo", "graded"),
        ("Charizard 4/102 Base Set Holo CGC 8.5", "graded"),
        ("Charizard 4/102 Holo + Blastoise 2/102 lot", "lot"),
        ("Charizard 4/102 Base Set Holo PROXY", "proxy"),
        ("3x Charizard 4/102 Base Set Holo", "multiple-quantity"),
        ("Charizard 4/102 Base Set Holo Japanese", "language"),
        ("Charizard 4/130 Base Set 2 Holo", "set total"),
        ("Charizard 3/110 Legendary Collection Holo", "collector number"),
        ("Charizard Base Set Holo Rare", "collector number not in title"),
        ("Charizard 4/102 1st Edition Shadowless Holo", "1st edition"),
        ("Charizard 4/102 Shadowless Holo", "shadowless"),
        ("Blastoise 2/102 Base Set Holo", "card name"),
        ("Charizard 4/102 Holo custom art card", "custom"),
        ("Charizard 4/102 Holo signed by artist", "signed"),
        ("Charizard 4/102 Base Set Holo digital code card", "digital"),
    ],
)
def test_matcher_rejects_mismatches(title, reason):
    decision = match_title(CHARIZARD, HOLO, title)
    assert not decision.accepted
    assert any(reason in r for r in decision.reasons), decision.reasons


def test_matcher_separates_finishes():
    plain = "Furret 136/189 Darkness Ablaze Pokemon"
    rev = "Furret 136/189 Darkness Ablaze Reverse Holo"
    assert match_title(FURRET, NORMAL, plain).accepted
    assert not match_title(FURRET, NORMAL, rev).accepted
    assert match_title(FURRET, REVERSE, rev).accepted
    assert not match_title(FURRET, REVERSE, plain).accepted


def test_matcher_first_edition_and_graded_targets():
    first = VariantKey(Finish.HOLO, first_edition=True, shadowless=True)
    title = "Charizard 4/102 1st Edition Shadowless Holo"
    assert match_title(CHARIZARD, first, title).accepted
    assert not match_title(CHARIZARD, HOLO, "Charizard 4/102 holo", graded=True).accepted
    assert match_title(CHARIZARD, HOLO, "PSA 9 Charizard 4/102 holo", graded=True).accepted


def test_search_url_is_sold_only_and_excludes_noise():
    url = sold_search_url(CHARIZARD, HOLO)
    assert url.startswith("https://www.ebay.com/sch/i.html?")
    assert "LH_Sold=1" in url and "LH_Complete=1" in url
    assert "-psa" in url and "-lot" in url and "-1st" in url


# --- TCGdex aggregate parser (recorded live responses) ----------------------
def test_tcgdex_unlimited_holo_prices():
    result = parse_card_pricing(load("base1-4"), HOLO, NOW)
    by_metric = {p.metric: p for p in result.prices}
    tcg = by_metric["TCGplayer market price"]
    assert (tcg.amount, tcg.currency, tcg.kind) == (1022.84, "USD", "aggregated_market_price")
    assert tcg.provider_updated_at and tcg.retrieved_at == NOW
    assert by_metric["Cardmarket trend price"].currency == "EUR"


def test_tcgdex_withholds_price_shared_between_editions():
    first = VariantKey(Finish.HOLO, first_edition=True, shadowless=True)
    result = parse_card_pricing(load("base1-4"), first, NOW)
    assert result.prices == ()
    assert any("shared with another edition" in n for n in result.notes)


def test_tcgdex_picks_the_finish():
    raw = load("swsh3-136")
    normal = {p.metric: p.amount for p in parse_card_pricing(raw, NORMAL, NOW).prices}
    reverse = {p.metric: p.amount for p in parse_card_pricing(raw, REVERSE, NOW).prices}
    assert normal == {"TCGplayer market price": 0.27, "Cardmarket trend price": 0.14}
    assert reverse == {"TCGplayer market price": 0.39, "Cardmarket trend price": 0.34}


def test_tcgdex_unknown_variant_and_missing_price():
    assert parse_card_pricing(load("swsh3-136"), HOLO, NOW).prices == ()
    assert parse_card_pricing({"variants_detailed": [{"type": "normal"}]}, NORMAL, NOW).prices == ()
    assert parse_card_pricing({}, NORMAL, NOW).notes


def test_provider_reports_failure_without_raising():
    def boom(_card_id):
        raise RuntimeError("down")

    result = TCGdexAggregateProvider(boom).fetch("base1-4", HOLO, NOW)
    assert result.error and result.prices == ()
    assert TCGdexAggregateProvider(lambda _c: []).fetch("x", HOLO, NOW).error  # type: ignore[arg-type,return-value]


# --- sales summary and validation ------------------------------------------
def test_summary_needs_three_and_never_mixes_graded_or_currency():
    two = [sale(100, "2026-11-01"), sale(120, "2026-11-10")]
    assert not summarize_sales(two).sufficient
    mixed = [
        *two,
        sale(110, "2026-11-20"),
        sale(900, "2026-11-21", grader="PSA", grade="9"),
        sale(95, "2026-11-22", currency="EUR"),
    ]
    summary = summarize_sales(mixed)
    assert summary.sufficient and summary.count == 3
    assert (summary.median, summary.low, summary.high) == (110, 100, 120)
    assert summary.latest and summary.latest.sold_on == "2026-11-20"
    assert len(summary.excluded) == 2


def test_validate_sale_flags_bad_entries():
    good = sale(
        100, "2026-11-01", title="Charizard 4/102 Base Set Holo", url="https://www.ebay.com/itm/1"
    )
    assert validate_sale(CHARIZARD, HOLO, good, "2026-11-29") == []
    bad = sale(100, "2026-12-25", title="PSA 10 Charizard 4/102 Holo", url="ebay.com/x")
    problems = validate_sale(CHARIZARD, HOLO, bad, "2026-11-29")
    assert len(problems) == 3


# --- valuation service -----------------------------------------------------
class FakeProvider:
    name = "fake"

    def __init__(self):
        self.calls = 0
        self.fail = False

    def fetch(self, card_id, variant, retrieved_at):
        self.calls += 1
        if self.fail:
            return AggregateResult(error="Pricing provider unavailable.", retrieved_at=retrieved_at)
        return parse_card_pricing(load("base1-4"), variant, retrieved_at)


def test_valuation_states_cache_and_failure():
    store, provider = UserStore(":memory:"), FakeProvider()
    service = PricingService(store, provider)

    first = service.valuation(CHARIZARD, HOLO, now=NOW)
    assert first.status is ValuationStatus.AGGREGATE_ONLY
    assert first.message == INSUFFICIENT_MESSAGE
    assert first.sales.latest is None and not first.from_cache

    later = "2026-11-29T18:00:00+00:00"
    cached = service.valuation(CHARIZARD, HOLO, now=later)
    assert cached.from_cache and cached.retrieved_at == NOW and provider.calls == 1

    provider.fail = True
    failed = service.valuation(CHARIZARD, HOLO, refresh=True, now=later)
    assert failed.provider_error and failed.from_cache and failed.retrieved_at == NOW
    assert failed.estimates == first.estimates

    much_later = "2026-12-20T12:00:00+00:00"
    assert service.valuation(CHARIZARD, HOLO, now=much_later).stale

    for price, day in [(400, "2026-11-01"), (420, "2026-11-05"), (410, "2026-11-09")]:
        store.add_sale("base1-4", HOLO, sale(price, day))
    verified = service.valuation(CHARIZARD, HOLO, now=later)
    assert verified.status is ValuationStatus.VERIFIED_SALES and verified.message is None
    data = verified.as_dict()
    assert data["sales_median"] == 410 and data["latest_sale"]["price"] == 410
    assert data["estimates"][0]["kind"] == "aggregated_market_price"


def test_valuation_without_any_data():
    provider = FakeProvider()
    provider.fail = True
    value = PricingService(UserStore(":memory:"), provider).valuation(CHARIZARD, HOLO, now=NOW)
    assert value.status is ValuationStatus.INSUFFICIENT_DATA
    assert value.estimates == () and value.provider_error
    first = VariantKey(Finish.HOLO, first_edition=True, shadowless=True)
    assert (
        PricingService(UserStore(":memory:"), FakeProvider())
        .valuation(CHARIZARD, first, now=NOW)
        .status
        is ValuationStatus.INSUFFICIENT_DATA
    )


# --- collection store ------------------------------------------------------
def test_collection_quantities_and_backup(tmp_path):
    store = UserStore(tmp_path / "user.db")
    store.add_item("base1-4", HOLO, NOW)
    item = store.add_item("base1-4", HOLO, NOW, quantity=2)
    assert item["quantity"] == 3
    other = store.add_item(
        "base1-4", HOLO, NOW, condition="LP", purchase_price=50.0, purchase_currency="USD"
    )
    assert other["id"] != item["id"] and len(store.list_items()) == 2
    updated = store.update_item(item["id"], NOW, quantity=1, notes="x")
    assert updated is not None and updated["quantity"] == 1
    assert store.update_item(other["id"], NOW, quantity=0) is None
    with pytest.raises(ValueError):
        store.update_item(item["id"], NOW, card_id="hack")
    store.backup_to(tmp_path / "copy.db")
    assert len(UserStore(tmp_path / "copy.db").list_items()) == 1
