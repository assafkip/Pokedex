"""Value objects for pricing.

Two kinds of number exist and are never mixed: a :class:`Sale` is one completed
transaction; an :class:`AggregatePrice` is a provider's market summary. A
:class:`Valuation` carries both in separate fields.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field
from enum import StrEnum
from typing import Any


class Finish(StrEnum):
    """Print finish of a card."""

    NORMAL = "normal"
    HOLO = "holo"
    REVERSE_HOLO = "reverse_holo"


class ValuationStatus(StrEnum):
    """What a valuation is based on."""

    VERIFIED_SALES = "verified_sales"
    AGGREGATE_ONLY = "aggregate_only"
    INSUFFICIENT_DATA = "insufficient_data"


INSUFFICIENT_MESSAGE = "Insufficient verified sales data."


@dataclass(frozen=True, slots=True)
class VariantKey:
    """The exact print variant being priced.

    Attributes:
        finish: Normal, holo or reverse holo.
        first_edition: Whether the card carries a 1st Edition stamp.
        shadowless: Whether it is a shadowless Base Set print.
        language: ISO language code of the card.
    """

    finish: Finish = Finish.NORMAL
    first_edition: bool = False
    shadowless: bool = False
    language: str = "en"

    def label(self) -> str:
        """Return a short human-readable description."""
        parts = [self.finish.value.replace("_", " ")]
        if self.first_edition:
            parts.append("1st edition")
        if self.shadowless:
            parts.append("shadowless")
        return ", ".join(parts)


@dataclass(frozen=True, slots=True)
class Sale:
    """One completed transaction, as verified and recorded by the user.

    Attributes:
        price: Item price, excluding shipping.
        currency: ISO currency code.
        sold_on: Sale date, ``YYYY-MM-DD``.
        marketplace: Where it sold (e.g. ``ebay``).
        shipping: Shipping cost, if known.
        condition: Stated condition, if known.
        grader: Grading company for a graded card, else ``None``.
        grade: Grade for a graded card, else ``None``.
        url: Original listing URL, if known.
        title: Listing title, if recorded.
        provenance: How the record was obtained.
        recorded_at: When it was entered or retrieved (UTC ISO timestamp).
        sale_id: Storage id, if persisted.
    """

    price: float
    currency: str
    sold_on: str
    marketplace: str
    shipping: float | None = None
    condition: str | None = None
    grader: str | None = None
    grade: str | None = None
    url: str | None = None
    title: str | None = None
    provenance: str = "user_verified"
    recorded_at: str = ""
    sale_id: int | None = None

    def as_dict(self) -> dict[str, Any]:
        """Return a JSON-friendly dict."""
        return asdict(self)


@dataclass(frozen=True, slots=True)
class AggregatePrice:
    """A provider's aggregated market figure. Not a transaction.

    Attributes:
        amount: The figure.
        currency: ISO currency code.
        metric: What the figure is (e.g. ``TCGplayer market price``).
        source: Who served it (e.g. ``TCGdex``).
        provider_updated_at: When the provider says the figure was computed.
        retrieved_at: When this service fetched it (UTC ISO timestamp).
        low: Provider-reported low, if any.
        high: Provider-reported high, if any.
    """

    amount: float
    currency: str
    metric: str
    source: str
    provider_updated_at: str | None
    retrieved_at: str
    low: float | None = None
    high: float | None = None
    kind: str = "aggregated_market_price"

    def as_dict(self) -> dict[str, Any]:
        """Return a JSON-friendly dict."""
        return asdict(self)


@dataclass(frozen=True, slots=True)
class AggregateResult:
    """Outcome of asking an aggregate provider about one variant.

    Attributes:
        prices: Figures found for the exact variant (possibly empty).
        notes: Reasons a figure is absent or was withheld.
        error: Set when the provider could not be reached or parsed.
        retrieved_at: When the provider was asked (UTC ISO timestamp).
    """

    prices: tuple[AggregatePrice, ...] = ()
    notes: tuple[str, ...] = ()
    error: str | None = None
    retrieved_at: str = ""


@dataclass(frozen=True, slots=True)
class SalesSummary:
    """Statistics over qualifying completed sales of one currency."""

    count: int
    currency: str | None = None
    latest: Sale | None = None
    recent: tuple[Sale, ...] = ()
    median: float | None = None
    low: float | None = None
    high: float | None = None
    sufficient: bool = False
    excluded: tuple[str, ...] = ()


@dataclass(frozen=True, slots=True)
class Valuation:
    """Everything known about one card variant's value, with provenance.

    ``latest_sale`` and ``estimates`` are deliberately separate: the first is a
    transaction, the second is a provider aggregate.
    """

    card_id: str
    variant: VariantKey
    status: ValuationStatus
    sales: SalesSummary
    estimates: tuple[AggregatePrice, ...] = ()
    notes: tuple[str, ...] = ()
    provider_error: str | None = None
    from_cache: bool = False
    stale: bool = False
    retrieved_at: str = ""
    search_url: str | None = None
    message: str | None = field(default=None)

    def as_dict(self) -> dict[str, Any]:
        """Return the API representation."""
        sales = self.sales
        return {
            "card_id": self.card_id,
            "variant": {**asdict(self.variant), "label": self.variant.label()},
            "status": self.status.value,
            "message": self.message,
            "latest_sale": sales.latest.as_dict() if sales.latest else None,
            "comparable_sales": [s.as_dict() for s in sales.recent],
            "sales_count": sales.count,
            "sales_median": sales.median,
            "sales_low": sales.low,
            "sales_high": sales.high,
            "sales_currency": sales.currency,
            "sales_excluded": list(sales.excluded),
            "estimates": [e.as_dict() for e in self.estimates],
            "notes": list(self.notes),
            "provider_error": self.provider_error,
            "from_cache": self.from_cache,
            "stale": self.stale,
            "retrieved_at": self.retrieved_at,
            "search_url": self.search_url,
        }
