"""Aggregated market prices from TCGdex (TCGplayer and Cardmarket summaries).

These are provider aggregates, never individual transactions. The parser is
written against recorded live responses (``tests/fixtures``) and withholds a
figure, with a note, whenever the response cannot tie it to the exact variant.
"""

from __future__ import annotations

import logging
from collections.abc import Callable
from typing import Any

from app.pricing.models import AggregatePrice, AggregateResult, Finish, VariantKey

logger = logging.getLogger(__name__)

SOURCE = "TCGdex"
_TYPE_FOR_FINISH = {Finish.NORMAL: "normal", Finish.HOLO: "holo", Finish.REVERSE_HOLO: "reverse"}
_TCGPLAYER_KEY = {
    Finish.NORMAL: "normal",
    Finish.HOLO: "holofoil",
    Finish.REVERSE_HOLO: "reverse-holofoil",
}


def _number(value: Any) -> float | None:
    """Return a positive float, or ``None`` for anything else."""
    if isinstance(value, bool) or not isinstance(value, int | float):
        return None
    return float(value) if value > 0 else None


def _ids(entry: dict[str, Any]) -> dict[str, Any]:
    """Return an entry's third-party product ids (empty when absent)."""
    ids = entry.get("thirdParty")
    return ids if isinstance(ids, dict) else {}


def _describe(entry: dict[str, Any]) -> tuple[str, bool, bool]:
    """Return ``(type, first_edition, shadowless)`` of a detailed-variant entry."""
    stamps = entry.get("stamp") or []
    first = any("1st" in str(s).lower() for s in stamps)
    shadowless = str(entry.get("subtype", "")).lower() == "shadowless"
    return str(entry.get("type", "")).lower(), first, shadowless


def parse_card_pricing(
    raw: dict[str, Any], variant: VariantKey, retrieved_at: str
) -> AggregateResult:
    """Extract aggregate prices for one exact variant from a TCGdex card document.

    Args:
        raw: Decoded ``GET /{lang}/cards/{id}`` response.
        variant: The exact print variant wanted.
        retrieved_at: When the document was fetched (UTC ISO timestamp).

    Returns:
        The prices found, plus notes explaining anything withheld.
    """
    notes: list[str] = []
    detailed = [e for e in raw.get("variants_detailed") or [] if isinstance(e, dict)]
    wanted = (_TYPE_FOR_FINISH[variant.finish], variant.first_edition, variant.shadowless)
    matches = [e for e in detailed if _describe(e) == wanted]
    if not matches:
        return AggregateResult(
            notes=(f"TCGdex lists no '{variant.label()}' variant for this card.",),
            retrieved_at=retrieved_at,
        )
    entry = next((e for e in matches if isinstance(e.get("pricing"), dict)), None)
    if entry is None:
        return AggregateResult(
            notes=(f"TCGdex has no price for the '{variant.label()}' variant.",),
            retrieved_at=retrieved_at,
        )

    third_party = _ids(entry)
    # A product id shared with a variant of a different edition means the figure
    # cannot be attributed to this edition (seen live: Base Set Charizard 1st
    # Edition and non-1st shadowless share one id).
    shared: set[str] = set()
    for other in detailed:
        if other is entry or _describe(other)[1:] == wanted[1:]:
            continue
        other_ids = _ids(other)
        shared |= {k for k, v in third_party.items() if other_ids.get(k) == v}

    pricing = entry["pricing"]
    prices: list[AggregatePrice] = []

    tcgplayer = pricing.get("tcgplayer")
    if isinstance(tcgplayer, dict):
        if "tcgplayer" in shared:
            notes.append("TCGplayer figure withheld: product id is shared with another edition.")
        else:
            raw_block = tcgplayer.get(_TCGPLAYER_KEY[variant.finish])
            block: dict[str, Any] = raw_block if isinstance(raw_block, dict) else {}
            market = _number(block.get("marketPrice"))
            if market is None:
                notes.append("TCGplayer has no market price for this finish.")
            else:
                prices.append(
                    AggregatePrice(
                        amount=market,
                        currency=str(tcgplayer.get("unit") or "USD"),
                        metric="TCGplayer market price",
                        source=SOURCE,
                        provider_updated_at=tcgplayer.get("updated"),
                        retrieved_at=retrieved_at,
                        low=_number(block.get("lowPrice")),
                        high=_number(block.get("highPrice")),
                    )
                )

    cardmarket = pricing.get("cardmarket")
    if isinstance(cardmarket, dict):
        types = {_describe(e)[0] for e in detailed}
        if "cardmarket" in shared:
            notes.append("Cardmarket figure withheld: product id is shared with another edition.")
        else:
            suffix: str | None = None
            if len(types) == 1 or variant.finish is Finish.NORMAL:
                suffix = ""
            elif variant.finish is Finish.REVERSE_HOLO and types == {"normal", "reverse"}:
                suffix = "-holo"
            else:
                notes.append("Cardmarket figure withheld: cannot be tied to this finish.")
            trend = _number(cardmarket.get(f"trend{suffix}")) if suffix is not None else None
            if suffix is None:
                pass
            elif trend is None:
                notes.append("Cardmarket has no trend price for this finish.")
            else:
                prices.append(
                    AggregatePrice(
                        amount=trend,
                        currency=str(cardmarket.get("unit") or "EUR"),
                        metric="Cardmarket trend price",
                        source=SOURCE,
                        provider_updated_at=cardmarket.get("updated"),
                        retrieved_at=retrieved_at,
                        low=_number(cardmarket.get(f"low{suffix}")),
                    )
                )

    if not prices and not notes:
        notes.append("TCGdex returned no usable price for this variant.")
    return AggregateResult(prices=tuple(prices), notes=tuple(notes), retrieved_at=retrieved_at)


class TCGdexAggregateProvider:
    """Fetches a card document and parses its aggregate prices.

    Args:
        fetch_card: Callable returning the decoded card document for a card id
            (``TCGdexClient.get_card`` in production; a fake in tests).
    """

    name = SOURCE
    kind = "aggregate"

    def __init__(self, fetch_card: Callable[[str], dict[str, Any]]) -> None:
        """Store the fetch function."""
        self._fetch_card = fetch_card

    def fetch(self, card_id: str, variant: VariantKey, retrieved_at: str) -> AggregateResult:
        """Return aggregate prices for a variant; never raises.

        Args:
            card_id: TCGdex card id.
            variant: The exact print variant.
            retrieved_at: Timestamp to stamp on the result.

        Returns:
            The result; ``error`` is set when the provider failed.
        """
        try:
            raw = self._fetch_card(card_id)
        except Exception as error:  # noqa: BLE001 - any provider failure is reported, not raised
            logger.warning("TCGdex pricing fetch failed for %s: %s", card_id, error)
            return AggregateResult(error="Pricing provider unavailable.", retrieved_at=retrieved_at)
        if not isinstance(raw, dict):
            return AggregateResult(
                error="Pricing provider returned an unexpected response.", retrieved_at=retrieved_at
            )
        return parse_card_pricing(raw, variant, retrieved_at)
