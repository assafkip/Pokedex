"""Tests for batch scanning, pricing and collection routes, the verdict layer and multi-detect."""

from __future__ import annotations

import dataclasses
import io
from pathlib import Path

import cv2
import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from app.api.server import create_app
from app.collection.store import UserStore
from app.models import (
    Candidate,
    CardRef,
    OcrObservation,
    RecognitionResult,
    RecognitionStatus,
    VariantGuess,
    VariantKind,
)
from app.pricing.models import AggregatePrice, AggregateResult
from app.pricing.service import PricingService
from app.recognize.verdict import build_identity, empty_pocket, prefer_visual
from app.reference.store import ReferenceStore
from app.vision.multi import detect_card_quads

CARD_W, CARD_H = 126, 176


def _scene(cells: list[tuple[int, int]], *, rotate: float = 0.0) -> np.ndarray:
    """Draw light cards with dark borders on a darker textured background, 3x3 layout."""
    rng = np.random.default_rng(0)
    image = np.full((760, 600, 3), 70, np.uint8) + rng.integers(0, 8, (760, 600, 3), np.uint8)
    for row, col in cells:
        x, y = 50 + col * 180, 50 + row * 230
        cv2.rectangle(image, (x, y), (x + CARD_W, y + CARD_H), (235, 220, 120), -1)
        cv2.rectangle(image, (x + 12, y + 22), (x + CARD_W - 12, y + 90), (60, 120, 200), -1)
    if rotate:
        matrix = cv2.getRotationMatrix2D((300, 380), rotate, 1.0)
        image = cv2.warpAffine(image, matrix, (600, 760), borderValue=(70, 70, 70))
    return image


ALL_CELLS = [(r, c) for r in range(3) for c in range(3)]


def test_multi_detects_nine_cards_in_reading_order():
    found = detect_card_quads(_scene(ALL_CELLS))
    assert len(found) == 9 and not any(d.inferred for d in found)
    centres = [d.quad.mean(axis=0) for d in found]
    assert centres[0][0] < centres[1][0] < centres[2][0]
    assert centres[0][1] < centres[3][1] < centres[6][1]


def test_multi_handles_few_cards_rotation_and_empty():
    assert len(detect_card_quads(_scene([(0, 0), (1, 2)]))) == 2
    assert len(detect_card_quads(_scene(ALL_CELLS, rotate=8.0))) == 9
    assert len(detect_card_quads(_scene(ALL_CELLS, rotate=90.0)[:, :600])) >= 6
    assert detect_card_quads(np.full((400, 300, 3), 90, np.uint8)) == []


def test_binder_mode_reports_missing_pocket_as_inferred():
    cells = [c for c in ALL_CELLS if c != (1, 1)]
    plain = detect_card_quads(_scene(cells))
    binder = detect_card_quads(_scene(cells), binder=True)
    assert len(plain) == 8
    assert len(binder) == 9 and [d.inferred for d in binder].count(True) == 1
    assert binder[4].inferred  # centre pocket, reading order


# --- verdict ---------------------------------------------------------------
def _card(**kw) -> CardRef:
    base = CardRef(
        card_id="s1-7",
        name="Pikachu",
        set_id="s1",
        set_name="Set One",
        number="7",
        number_total=100,
        has_normal=True,
        has_reverse=True,
    )
    return dataclasses.replace(base, **kw)


def _result(status: str, number: str | None, variants=()) -> dict:
    card = _card()
    ocr = OcrObservation(raw_text="x", number=number, number_total=100, confidence=0.9)
    return RecognitionResult(
        status=RecognitionStatus(status),
        match=Candidate(card, 0.95),
        variants=tuple(variants),
        ocr=ocr if number else None,
    ).as_dict()


def test_exact_requires_confident_match_and_agreeing_number():
    assert build_identity(_result("confident", "007"), _card())["status"] == "exact"
    assert build_identity(_result("confident", None), _card())["status"] == "needs_confirmation"
    assert build_identity(_result("confident", "8"), _card())["status"] == "needs_confirmation"
    assert build_identity(_result("uncertain", "7"), _card())["status"] == "needs_confirmation"
    assert build_identity(_result("ambiguous", "7"), _card())["status"] == "ambiguous"
    assert build_identity({"status": "no_match"}, None)["status"] == "not_identified"


def test_misread_number_cannot_override_the_artwork():
    """Measured failure: OCR read '1' on card 081 and a 0.64-similar card came back confident."""
    wrong = {"card_id": "s1-1", "confidence": 0.91, "signals": {"emb_full": 0.64}, "variants": []}
    right = {"card_id": "s1-81", "confidence": 0.76, "signals": {"emb_full": 0.999}}
    data = prefer_visual(
        {
            "status": "confident",
            "match": wrong,
            "alternates": [right],
            "ocr": {"number": "1", "number_total": 100},
        }
    )
    assert data["match"]["card_id"] == "s1-81" and data["alternates"][0]["card_id"] == "s1-1"
    identity = build_identity(data, _card(card_id="s1-81", number="81"))
    assert identity["status"] == "needs_confirmation"
    assert any("different card than the artwork" in r for r in identity["reasons"])
    # a visually weak match is never exact, even with an agreeing number and no rival
    weak = {
        "status": "confident",
        "match": {**wrong, "card_id": "s1-7"},
        "alternates": [],
        "ocr": {"number": "7", "number_total": 100},
    }
    assert build_identity(prefer_visual(weak), _card())["status"] == "needs_confirmation"


def test_inferred_pocket_without_a_strong_match_is_reported_empty():
    guess = {"status": "uncertain", "match": {"card_id": "x", "signals": {"emb_full": 0.62}}}
    blank = empty_pocket(guess)
    assert blank is not None and blank["match"] is None
    assert blank["identity"]["status"] == "not_identified"
    assert empty_pocket({"match": {"card_id": "x", "signals": {"emb_full": 0.97}}}) is None


def test_variant_is_never_chosen_silently():
    guess = VariantGuess(VariantKind.REVERSE_HOLO, True, 0.6)
    identity = build_identity(_result("confident", "7", [guess]), _card())
    assert identity["variant"]["finish"] is None
    assert identity["variant"]["finish_suggestion"] == "reverse_holo"
    assert any("finish" in f for f in identity["follow_ups"])
    single = build_identity(_result("confident", "7"), _card(has_reverse=False))
    assert single["variant"]["finish"] == "normal"
    wotc = build_identity(_result("confident", "7"), _card(set_id="base1", has_first_edition=True))[
        "variant"
    ]
    assert wotc["first_edition"] is None and wotc["shadowless"] is None


# --- routes ----------------------------------------------------------------
class FakeRecognizer:
    embedder_id = "fake"
    has_embeddings = True

    def __init__(self, store: ReferenceStore, fail_on: int | None = None) -> None:
        self.store = store
        self.calls = 0
        self.fail_on = fail_on

    def identify(self, image, **_kw) -> RecognitionResult:
        self.calls += 1
        if self.calls == self.fail_on:
            raise RuntimeError("boom")
        card = self.store.get_card("s1-7")
        assert card is not None
        return RecognitionResult(
            status=RecognitionStatus.CONFIDENT,
            match=Candidate(card, 0.95),
            ocr=OcrObservation(raw_text="7/100", number="7", number_total=100, confidence=0.9),
        )


class FakeProvider:
    name = "fake"
    fail = False

    def fetch(self, card_id, variant, retrieved_at):
        if self.fail:
            return AggregateResult(error="Pricing provider unavailable.", retrieved_at=retrieved_at)
        price = AggregatePrice(
            2.5, "USD", "TCGplayer market price", "TCGdex", "2026-11-28T00:00:00Z", retrieved_at
        )
        return AggregateResult(prices=(price,), retrieved_at=retrieved_at)


@pytest.fixture
def api(tmp_path: Path, monkeypatch):
    monkeypatch.setenv("FRONTEND_DIST_DIR", str(tmp_path / "none"))
    store = ReferenceStore(tmp_path / "ref.db")
    store.upsert_set(
        set_id="s1",
        name="Set One",
        series="X",
        release_date="2020-01-01",
        card_count_total=100,
        card_count_official=100,
        set_code="ST1",
        symbol_url=None,
        synced_at="now",
    )
    for number, name in (("7", "Pikachu"), ("8", "Raichu")):
        store.upsert_card(
            card_id=f"s1-{number}",
            set_id="s1",
            name=name,
            number=number,
            number_total=100,
            rarity="Common",
            release_year=2020,
            image_url=None,
            has_reverse=True,
            has_first_edition=False,
            has_holo=False,
            has_normal=True,
        )
    users, provider = UserStore(":memory:"), FakeProvider()
    recognizer = FakeRecognizer(store)
    app = create_app(recognizer, users, PricingService(users, provider))  # type: ignore[arg-type]
    with TestClient(app) as client:
        yield client, recognizer, provider


def _jpeg(image: np.ndarray) -> bytes:
    buffer = io.BytesIO()
    Image.fromarray(image).save(buffer, "JPEG", quality=92)
    return buffer.getvalue()


def test_batch_returns_per_card_results_duplicates_and_isolated_failure(api):
    client, recognizer, _ = api
    recognizer.fail_on = 3
    files = {"file": ("page.jpg", _jpeg(_scene(ALL_CELLS)), "image/jpeg")}
    data = client.post("/api/identify/batch?mode=binder", files=files).json()
    assert data["detected"] == 9 and data["complete"] is True
    assert [c["slot"] for c in data["cards"]] == list(range(1, 10))
    errors = [c for c in data["cards"] if "error" in c]
    assert len(errors) == 1
    ok = [c for c in data["cards"] if "result" in c]
    assert len(ok) == 8 and ok[0]["result"]["identity"]["status"] == "exact"
    assert len(data["duplicates"][0]["slots"]) == 8
    assert all(0 <= v <= 1 for c in data["cards"] for point in c["box"] for v in point)


def test_batch_with_no_cards_and_bad_image(api):
    client, _, _ = api
    blank = _jpeg(np.full((300, 300, 3), 90, np.uint8))
    data = client.post("/api/identify/batch", files={"file": ("b.jpg", blank, "image/jpeg")}).json()
    assert data["detected"] == 0 and data["note"]
    bad = client.post("/api/identify/batch", files={"file": ("b.jpg", b"nope", "image/jpeg")})
    assert bad.status_code == 400


def test_valuation_sales_workflow(api):
    client, _, provider = api
    base = "/api/cards/s1-7"
    value = client.get(f"{base}/valuation?finish=normal").json()
    assert value["status"] == "aggregate_only"
    assert value["message"] == "Insufficient verified sales data."
    assert value["latest_sale"] is None
    assert value["estimates"][0]["kind"] == "aggregated_market_price"
    assert "LH_Sold=1" in value["search_url"]
    assert client.get(f"{base}/valuation?finish=holo").status_code == 422
    assert client.get("/api/cards/nope/valuation?finish=normal").status_code == 404

    sale = {
        "finish": "normal",
        "price": 3.0,
        "sold_on": "2026-11-01",
        "title": "PSA 10 Pikachu 7/100 Set One",
        "url": "https://www.ebay.com/itm/1",
    }
    rejected = client.post(f"{base}/sales", json=sale)
    assert rejected.status_code == 422
    assert rejected.json()["detail"]["can_confirm"] is True
    future = client.post(f"{base}/sales", json={**sale, "sold_on": "2999-01-01", "title": None})
    assert future.json()["detail"]["can_confirm"] is False
    for day, price in (("2026-11-01", 3.0), ("2026-11-02", 5.0), ("2026-11-03", 4.0)):
        ok = client.post(
            f"{base}/sales",
            json={**sale, "sold_on": day, "price": price, "title": "Pikachu 7/100 Set One"},
        )
        assert ok.status_code == 201
    value = client.get(f"{base}/valuation?finish=normal").json()
    assert value["status"] == "verified_sales" and value["sales_median"] == 4.0
    assert value["latest_sale"]["sold_on"] == "2026-11-03" and value["sales_count"] == 3
    # reverse holo is a different variant: it has no sales of its own
    assert client.get(f"{base}/valuation?finish=reverse_holo").json()["sales_count"] == 0
    assert client.delete(f"/api/sales/{ok.json()['sale_id']}").status_code == 204

    check = client.post(
        f"{base}/match-title", json={"finish": "normal", "title": "Pikachu 7/100 lot of 5"}
    ).json()
    assert check["accepted"] is False and check["reasons"]


def test_collection_never_counts_unknown_as_zero(api):
    client, _, provider = api
    add = {"card_id": "s1-7", "finish": "normal", "quantity": 2, "condition": "NM"}
    assert client.post("/api/collection", json=add).status_code == 201
    assert client.post("/api/collection", json=add).json()["quantity"] == 4
    client.post("/api/collection", json={"card_id": "s1-8", "finish": "reverse_holo"})
    assert (
        client.post("/api/collection", json={"card_id": "s1-8", "finish": "holo"}).status_code
        == 422
    )

    summary = client.get("/api/collection").json()["summary"]
    assert summary == {**summary, "entries": 2, "copies": 5, "unvalued_copies": 5, "totals": []}

    provider.fail = True
    assert client.post("/api/collection/refresh-prices").json()["failed"] == 2
    provider.fail = False
    assert client.post("/api/collection/refresh-prices").json() == {
        "refreshed": 2,
        "failed": 0,
        "remaining": 0,
    }
    data = client.get("/api/collection").json()
    assert data["summary"]["unvalued_entries"] == 0
    assert data["summary"]["totals"] == [
        {"currency": "USD", "verified": 0.0, "aggregate": 12.5, "total": 12.5}
    ]
    assert data["items"][0]["unit_value"]["basis"].startswith("aggregate")

    csv_text = client.get("/api/collection/export.csv").text
    assert csv_text.splitlines()[0].startswith("card_id,name,set")
    assert "Pikachu" in csv_text and len(csv_text.splitlines()) == 3

    item_id = data["items"][0]["id"]
    assert client.patch(f"/api/collection/{item_id}", json={"quantity": 0}).json()["deleted"]
    assert len(client.get("/api/collection").json()["items"]) == 1


def test_search_and_token(api, tmp_path, monkeypatch):
    client, recognizer, _ = api
    assert client.get("/api/search?q=pika").json()["results"][0]["card_id"] == "s1-7"
    assert client.get("/api/search?q=chu 8").json()["total"] == 1
    monkeypatch.setenv("API_TOKEN", "s3cret")
    users = UserStore(":memory:")
    locked = create_app(recognizer, users, PricingService(users, None))
    with TestClient(locked) as secured:
        assert secured.get("/api/collection").status_code == 401
        assert secured.get("/api/health").status_code == 200
        assert secured.get("/api/collection", headers={"X-API-Token": "s3cret"}).status_code == 200
