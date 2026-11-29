"""Routes beyond single-card recognition: batch scans, pricing and the collection."""

from __future__ import annotations

import asyncio
import csv
import io
import logging
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime
from typing import Any, Literal

import numpy as np
from fastapi import APIRouter, HTTPException, Query, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import Response
from pydantic import BaseModel, Field

from app.api.routes import _with_identity as with_identity
from app.collection.store import UserStore
from app.core import config, constants
from app.models import CardRef
from app.pricing.matcher import match_title
from app.pricing.models import Finish, Sale, Valuation, ValuationStatus, VariantKey
from app.pricing.service import PricingService, utc_now, validate_sale
from app.recognize.pipeline import Recognizer
from app.recognize.verdict import empty_pocket, finish_options
from app.vision.imaging import cap_long_side, decode_bytes
from app.vision.multi import detect_card_quads
from app.vision.rectify import rectify

logger = logging.getLogger(__name__)
router = APIRouter()

BATCH_INGEST_MAX_SIDE = 3200
REFRESH_BATCH = 10


def _recognizer(request: Request) -> Recognizer:
    return request.app.state.recognizer


def _users(request: Request) -> UserStore:
    return request.app.state.user_store


def _pricing(request: Request) -> PricingService:
    return request.app.state.pricing


def _card_or_404(request: Request, card_id: str) -> CardRef:
    card = _recognizer(request).store.get_card(card_id)
    if card is None:
        raise HTTPException(status_code=404, detail=f"unknown card: {card_id}")
    return card


def _variant(card: CardRef, finish: str, first_edition: bool, shadowless: bool) -> VariantKey:
    """Validate a requested variant against what the catalogue lists for the card."""
    if finish not in finish_options(card):
        raise HTTPException(status_code=422, detail=f"{card.card_id} has no '{finish}' finish")
    if first_edition and not card.has_first_edition:
        raise HTTPException(status_code=422, detail=f"{card.card_id} has no 1st Edition print")
    return VariantKey(Finish(finish), first_edition, shadowless)


# --- batch identification --------------------------------------------------
def _identify_batch(recognizer: Recognizer, payload: bytes, binder: bool, top_k: int) -> dict:
    image = cap_long_side(decode_bytes(payload), BATCH_INGEST_MAX_SIDE)
    height, width = image.shape[:2]
    detected = detect_card_quads(image, binder=binder)

    def one(index: int) -> dict[str, Any]:
        item = detected[index]
        box = (item.quad / np.array([width, height], dtype=np.float32)).round(4).tolist()
        entry: dict[str, Any] = {"slot": index + 1, "box": box, "inferred": item.inferred}
        try:
            crop = rectify(image, item.quad)
            data = recognizer.identify(crop, top_k=top_k).as_dict()
            blank = empty_pocket(data) if item.inferred else None
            entry["result"] = blank or with_identity(recognizer, data)
        except Exception as error:  # noqa: BLE001 - one bad crop must not fail the batch
            logger.exception("batch slot %d failed", index + 1)
            entry["error"] = f"Identification failed: {type(error).__name__}"
        return entry

    with ThreadPoolExecutor(max_workers=config.identify_max_concurrency()) as pool:
        cards = list(pool.map(one, range(len(detected))))

    groups: dict[str, list[int]] = defaultdict(list)
    for entry in cards:
        match = (entry.get("result") or {}).get("match")
        if match:
            groups[match["card_id"]].append(entry["slot"])
    return {
        "mode": "binder" if binder else "multi",
        "detected": len(cards),
        "expected": 9 if binder else None,
        "complete": (len(cards) == 9) if binder else None,
        "cards": cards,
        "duplicates": [{"card_id": k, "slots": v} for k, v in groups.items() if len(v) > 1],
        "note": (
            None
            if cards
            else "No cards detected. Use a plain contrasting background and avoid glare."
        ),
    }


@router.post("/identify/batch")
async def identify_batch(
    request: Request,
    file: UploadFile,
    mode: Literal["multi", "binder"] = Query("multi"),
    top_k: int = Query(constants.DEFAULT_TOP_K, ge=1, le=20),
) -> dict:
    """Detect and identify up to nine cards in one photo.

    Every detected card gets its own result or its own error; one failure never
    fails the batch. In binder mode ``complete`` is false when fewer than nine
    pockets could be located.

    Raises:
        HTTPException: 400 for an undecodable image, 503 when the recognizer is busy.
    """
    payload = await file.read()
    semaphore: asyncio.Semaphore = request.app.state.identify_semaphore
    try:
        await asyncio.wait_for(semaphore.acquire(), timeout=30.0)
    except TimeoutError as error:
        raise HTTPException(status_code=503, detail="recognizer busy") from error
    try:
        return await run_in_threadpool(
            _identify_batch, _recognizer(request), payload, mode == "binder", top_k
        )
    except ValueError as error:
        raise HTTPException(status_code=400, detail=str(error)) from error
    finally:
        semaphore.release()


# --- manual search (correction) --------------------------------------------
@router.get("/search")
def search_cards(request: Request, q: str = Query(..., min_length=2), limit: int = 30) -> dict:
    """Find catalogue cards by name, optionally with a collector number.

    ``q`` is matched case-insensitively against card names; a trailing token
    containing a digit (``charizard 4``) also filters by collector number.
    """
    store = _recognizer(request).store
    tokens = q.lower().split()
    number = tokens.pop() if len(tokens) > 1 and any(c.isdigit() for c in tokens[-1]) else None
    needle = " ".join(tokens)
    ids = [card_id for card_id, name in store.card_names() if needle in name.lower()]
    cards = list(store.get_cards(ids[:2000]).values())
    if number:
        wanted = number.split("/")[0].lstrip("0") or "0"
        cards = [c for c in cards if c.number.lower().lstrip("0") == wanted]
    cards.sort(key=lambda c: (c.name, -(c.release_year or 0), c.set_name, c.number))
    return {
        "results": [
            {
                **c.as_dict(),
                "release_year": c.release_year,
                "finish_options": finish_options(c),
                "has_first_edition": c.has_first_edition,
            }
            for c in cards[:limit]
        ],
        "total": len(cards),
    }


@router.get("/cards/{card_id}/variants")
def card_variants(request: Request, card_id: str) -> dict:
    """Return the card with the print variants the catalogue lists for it."""
    card = _card_or_404(request, card_id)
    return {
        **card.as_dict(),
        "release_year": card.release_year,
        "language": "en",
        "finish_options": finish_options(card),
        "has_first_edition": card.has_first_edition,
        "may_be_shadowless": card.set_id == "base1",
    }


# --- pricing ---------------------------------------------------------------
class SaleIn(BaseModel):
    """A completed sale the user verified by hand."""

    finish: str
    first_edition: bool = False
    shadowless: bool = False
    price: float = Field(gt=0)
    currency: str = Field("USD", min_length=3, max_length=3)
    shipping: float | None = Field(None, ge=0)
    sold_on: str
    condition: str | None = None
    grader: str | None = None
    grade: str | None = None
    marketplace: str = "ebay"
    url: str | None = None
    title: str | None = None
    confirm_mismatch: bool = False


@router.get("/cards/{card_id}/valuation")
def get_valuation(
    request: Request,
    card_id: str,
    finish: str,
    first_edition: bool = False,
    shadowless: bool = False,
    refresh: bool = False,
) -> dict:
    """Return verified sales and labelled aggregate estimates for one exact variant."""
    card = _card_or_404(request, card_id)
    variant = _variant(card, finish, first_edition, shadowless)
    return _pricing(request).valuation(card, variant, refresh=refresh).as_dict()


@router.get("/cards/{card_id}/price-history")
def get_price_history(
    request: Request,
    card_id: str,
    finish: str,
    first_edition: bool = False,
    shadowless: bool = False,
) -> dict:
    """Return the aggregate figures recorded each time a price was retrieved.

    History starts when this installation first priced the card; no provider
    offers past aggregates for free.
    """
    card = _card_or_404(request, card_id)
    variant = _variant(card, finish, first_edition, shadowless)
    return {
        "kind": "aggregated_market_price",
        "points": _users(request).price_history(card_id, variant),
    }


@router.post("/cards/{card_id}/sales", status_code=201)
def add_sale(request: Request, card_id: str, body: SaleIn) -> dict:
    """Record a completed sale the user looked up and verified.

    The entry is validated (date, currency, URL) and, when a listing title is
    given, checked against the comparable rules. A title mismatch is rejected
    with its reasons unless ``confirm_mismatch`` is set.

    Raises:
        HTTPException: 422 with the list of problems.
    """
    card = _card_or_404(request, card_id)
    variant = _variant(card, body.finish, body.first_edition, body.shadowless)
    now = utc_now()
    sale = Sale(
        price=body.price,
        currency=body.currency.upper(),
        sold_on=body.sold_on,
        marketplace=body.marketplace,
        shipping=body.shipping,
        condition=body.condition,
        grader=body.grader or None,
        grade=body.grade or None,
        url=body.url or None,
        title=body.title or None,
        provenance="user_verified",
        recorded_at=now,
    )
    problems = validate_sale(card, variant, sale, now[:10])
    hard = [p for p in problems if not p.startswith("title: ")]
    if hard or (problems and not body.confirm_mismatch):
        raise HTTPException(status_code=422, detail={"problems": problems, "can_confirm": not hard})
    return _users(request).add_sale(card_id, variant, sale).as_dict()


@router.delete("/sales/{sale_id}", status_code=204)
def delete_sale(request: Request, sale_id: int) -> Response:
    """Delete a recorded sale."""
    if not _users(request).delete_sale(sale_id):
        raise HTTPException(status_code=404, detail="unknown sale")
    return Response(status_code=204)


class TitleCheckIn(BaseModel):
    """A listing title to test against the comparable rules."""

    finish: str
    first_edition: bool = False
    shadowless: bool = False
    title: str
    graded: bool = False


@router.post("/cards/{card_id}/match-title")
def check_title(request: Request, card_id: str, body: TitleCheckIn) -> dict:
    """Say whether a listing title is a comparable for the variant, and why not."""
    card = _card_or_404(request, card_id)
    variant = _variant(card, body.finish, body.first_edition, body.shadowless)
    decision = match_title(card, variant, body.title, graded=body.graded)
    return {"accepted": decision.accepted, "reasons": list(decision.reasons)}


# --- collection ------------------------------------------------------------
class ItemIn(BaseModel):
    """A card variant to add to the collection."""

    card_id: str
    finish: str
    first_edition: bool = False
    shadowless: bool = False
    quantity: int = Field(1, ge=1, le=999)
    condition: str = ""
    purchase_price: float | None = Field(None, ge=0)
    purchase_currency: str | None = None


class ItemPatch(BaseModel):
    """Editable fields of a collection item."""

    quantity: int | None = Field(None, ge=0, le=999)
    condition: str | None = None
    purchase_price: float | None = Field(None, ge=0)
    purchase_currency: str | None = None
    notes: str | None = None


def _unit_value(valuation: Valuation) -> dict[str, Any] | None:
    """Pick the figure used for collection totals, with its basis; ``None`` if unknown."""
    if valuation.status is ValuationStatus.VERIFIED_SALES and valuation.sales.median:
        return {
            "amount": valuation.sales.median,
            "currency": valuation.sales.currency,
            "basis": "verified_sales_median",
            "retrieved_at": None,
            "stale": False,
        }
    if valuation.estimates:
        price = valuation.estimates[0]
        return {
            "amount": price.amount,
            "currency": price.currency,
            "basis": f"aggregate: {price.metric} via {price.source}",
            "retrieved_at": price.retrieved_at,
            "stale": valuation.stale,
        }
    return None


def _collection(request: Request) -> dict[str, Any]:
    store, pricing = _users(request), _pricing(request)
    catalogue = _recognizer(request).store
    items = store.list_items()
    cards = catalogue.get_cards({i["card_id"] for i in items})
    totals: dict[str, dict[str, float]] = defaultdict(lambda: defaultdict(float))
    unvalued_items = unvalued_copies = copies = 0
    out = []
    for item in items:
        card = cards.get(item["card_id"])
        value = None
        if card is not None:
            valuation = pricing.valuation(card, store.item_variant(item), allow_fetch=False)
            value = _unit_value(valuation)
        copies += item["quantity"]
        if value is None:
            unvalued_items += 1
            unvalued_copies += item["quantity"]
        else:
            kind = "verified" if value["basis"] == "verified_sales_median" else "aggregate"
            totals[value["currency"]][kind] += value["amount"] * item["quantity"]
        out.append(
            {
                **item,
                "card": {**card.as_dict(), "release_year": card.release_year} if card else None,
                "unit_value": value,
            }
        )
    return {
        "items": out,
        "summary": {
            "entries": len(items),
            "copies": copies,
            "unvalued_entries": unvalued_items,
            "unvalued_copies": unvalued_copies,
            "totals": [
                {
                    "currency": currency,
                    "verified": round(parts.get("verified", 0.0), 2),
                    "aggregate": round(parts.get("aggregate", 0.0), 2),
                    "total": round(sum(parts.values()), 2),
                }
                for currency, parts in sorted(totals.items())
            ],
            "note": "Totals exclude unvalued cards and are never converted between currencies.",
        },
    }


@router.get("/collection")
def list_collection(request: Request) -> dict:
    """Return the collection with per-item value and an honest summary.

    Only cached prices are used here (each shown with its retrieval time);
    cards without a reliable value are counted, never treated as zero.
    """
    return _collection(request)


@router.post("/collection", status_code=201)
def add_to_collection(request: Request, body: ItemIn) -> dict:
    """Add copies of an exact card variant; identical entries gain quantity."""
    card = _card_or_404(request, body.card_id)
    variant = _variant(card, body.finish, body.first_edition, body.shadowless)
    return _users(request).add_item(
        body.card_id,
        variant,
        utc_now(),
        quantity=body.quantity,
        condition=body.condition,
        purchase_price=body.purchase_price,
        purchase_currency=body.purchase_currency,
    )


@router.patch("/collection/{item_id}")
def update_collection_item(request: Request, item_id: int, body: ItemPatch) -> dict:
    """Edit an item. Quantity 0 removes it."""
    fields = body.model_dump(exclude_unset=True)
    item = _users(request).update_item(item_id, utc_now(), **fields)
    return {"deleted": item is None, "item": item}


@router.delete("/collection/{item_id}", status_code=204)
def delete_collection_item(request: Request, item_id: int) -> Response:
    """Remove an item from the collection."""
    if not _users(request).delete_item(item_id):
        raise HTTPException(status_code=404, detail="unknown item")
    return Response(status_code=204)


@router.post("/collection/refresh-prices")
def refresh_prices(request: Request) -> dict:
    """Refresh aggregate prices for a few items whose cached price is old or missing.

    Works through at most ``REFRESH_BATCH`` items per call so the provider is
    never flooded; call again while ``remaining`` is above zero.
    """
    store, pricing = _users(request), _pricing(request)
    catalogue = _recognizer(request).store
    now = utc_now()
    today = datetime.now(UTC).date().isoformat()
    pending = []
    for item in store.list_items():
        cached = store.get_cached(item["card_id"], store.item_variant(item))
        if cached is None or cached[1][:10] != today:
            pending.append(item)
    refreshed = failed = 0
    for item in pending[:REFRESH_BATCH]:
        card = catalogue.get_card(item["card_id"])
        if card is None:
            failed += 1
            continue
        result = pricing.valuation(card, store.item_variant(item), refresh=True, now=now)
        if result.provider_error:
            failed += 1
        else:
            refreshed += 1
    return {
        "refreshed": refreshed,
        "failed": failed,
        "remaining": max(0, len(pending) - REFRESH_BATCH) + failed,
    }


@router.get("/collection/export.csv")
def export_collection(request: Request) -> Response:
    """Download the collection as CSV. Unknown values are left blank, not zero."""
    buffer = io.StringIO()
    writer = csv.writer(buffer)
    writer.writerow(
        [
            "card_id",
            "name",
            "set",
            "number",
            "release_year",
            "rarity",
            "finish",
            "first_edition",
            "shadowless",
            "language",
            "condition",
            "quantity",
            "purchase_price",
            "purchase_currency",
            "unit_value",
            "value_currency",
            "value_basis",
            "value_retrieved_at",
            "notes",
        ]
    )
    for item in _collection(request)["items"]:
        card, value = item["card"] or {}, item["unit_value"] or {}
        writer.writerow(
            [
                item["card_id"],
                card.get("name", ""),
                (card.get("set") or {}).get("name", ""),
                card.get("number", ""),
                card.get("release_year") or "",
                card.get("rarity") or "",
                item["finish"],
                item["first_edition"],
                item["shadowless"],
                item["language"],
                item["condition"],
                item["quantity"],
                "" if item["purchase_price"] is None else item["purchase_price"],
                item["purchase_currency"] or "",
                value.get("amount", ""),
                value.get("currency", ""),
                value.get("basis", ""),
                value.get("retrieved_at") or "",
                item["notes"],
            ]
        )
    return Response(
        content=buffer.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="collection.csv"'},
    )
