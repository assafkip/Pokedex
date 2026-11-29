"""Valuation: verified sales + labelled aggregates, with caching and freshness."""

from __future__ import annotations

import statistics
from collections import Counter
from dataclasses import asdict
from datetime import UTC, datetime, timedelta
from typing import Any, Protocol

from app.collection.store import UserStore
from app.models import CardRef
from app.pricing.matcher import match_title, sold_search_url
from app.pricing.models import (
    INSUFFICIENT_MESSAGE,
    AggregatePrice,
    AggregateResult,
    Sale,
    SalesSummary,
    Valuation,
    ValuationStatus,
    VariantKey,
)

MIN_COMPARABLE_SALES = 3
RECENT_SALES_SHOWN = 5
CACHE_MAX_AGE = timedelta(hours=24)
STALE_AFTER = timedelta(days=7)


class AggregateProvider(Protocol):
    """A source of aggregated market prices (never individual transactions)."""

    name: str

    def fetch(self, card_id: str, variant: VariantKey, retrieved_at: str) -> AggregateResult:
        """Return aggregate prices for a variant without raising."""
        ...


def utc_now() -> str:
    """Return the current UTC time as an ISO timestamp."""
    return datetime.now(UTC).isoformat(timespec="seconds")


def _age(timestamp: str, now: str) -> timedelta:
    return datetime.fromisoformat(now) - datetime.fromisoformat(timestamp)


def summarize_sales(sales: list[Sale], *, graded: bool = False) -> SalesSummary:
    """Summarize comparable sales of a single currency.

    Graded and ungraded sales are never mixed, and neither are currencies: the
    summary covers the currency with the most records and reports the rest as
    excluded.

    Args:
        sales: Recorded sales for one exact variant.
        graded: Summarize graded sales instead of ungraded ones.

    Returns:
        The summary; ``sufficient`` is false below ``MIN_COMPARABLE_SALES``.
    """
    excluded: list[str] = []
    pool = [s for s in sales if bool(s.grader) == graded]
    if len(pool) != len(sales):
        kind = "ungraded" if graded else "graded"
        excluded.append(f"{len(sales) - len(pool)} {kind} sale(s) not comparable")
    if not pool:
        return SalesSummary(count=0, excluded=tuple(excluded))
    currency = Counter(s.currency for s in pool).most_common(1)[0][0]
    same = [s for s in pool if s.currency == currency]
    if len(same) != len(pool):
        excluded.append(f"{len(pool) - len(same)} sale(s) in another currency")
    same.sort(key=lambda s: (s.sold_on, s.sale_id or 0), reverse=True)
    prices = [s.price for s in same]
    return SalesSummary(
        count=len(same),
        currency=currency,
        latest=same[0],
        recent=tuple(same[:RECENT_SALES_SHOWN]),
        median=round(statistics.median(prices), 2),
        low=min(prices),
        high=max(prices),
        sufficient=len(same) >= MIN_COMPARABLE_SALES,
        excluded=tuple(excluded),
    )


def validate_sale(card: CardRef, variant: VariantKey, sale: Sale, today: str) -> list[str]:
    """Return the reasons a user-entered sale must not be recorded (empty if fine).

    Args:
        card: The catalogue card.
        variant: The exact variant the sale is recorded against.
        sale: The sale as entered.
        today: Today's date, ``YYYY-MM-DD``.
    """
    problems: list[str] = []
    try:
        datetime.strptime(sale.sold_on, "%Y-%m-%d")
        if sale.sold_on > today:
            problems.append("sale date is in the future")
    except ValueError:
        problems.append("sale date must be YYYY-MM-DD")
    if sale.price <= 0:
        problems.append("price must be positive")
    if len(sale.currency) != 3 or not sale.currency.isalpha():
        problems.append("currency must be a 3-letter code")
    if sale.url and not sale.url.startswith(("https://", "http://")):
        problems.append("listing URL must start with http(s)://")
    if bool(sale.grader) != bool(sale.grade):
        problems.append("grader and grade must be given together")
    if sale.title:
        decision = match_title(card, variant, sale.title, graded=bool(sale.grader))
        problems.extend(f"title: {reason}" for reason in decision.reasons)
    return problems


class PricingService:
    """Builds :class:`Valuation` objects for exact card variants.

    Args:
        store: User data store (verified sales and price cache).
        provider: Aggregate price provider, or ``None`` to run without one.
    """

    def __init__(self, store: UserStore, provider: AggregateProvider | None) -> None:
        """Store collaborators."""
        self._store = store
        self._provider = provider

    def valuation(
        self,
        card: CardRef,
        variant: VariantKey,
        *,
        refresh: bool = False,
        allow_fetch: bool = True,
        now: str | None = None,
    ) -> Valuation:
        """Return the valuation of one exact variant.

        Cached aggregates are reused for ``CACHE_MAX_AGE`` and are always marked
        ``from_cache`` with their original retrieval time. A failed refresh keeps
        the old figures, marked as cached, and reports the failure.

        Args:
            card: The catalogue card.
            variant: The exact print variant.
            refresh: Force a provider request.
            allow_fetch: When ``False`` only cached figures are used (shown with
                their age) and the provider is never contacted.
            now: Current UTC ISO timestamp (injected in tests).

        Returns:
            The valuation.
        """
        now = now or utc_now()
        sales = summarize_sales(self._store.sales_for(card.card_id, variant))
        estimates: tuple[AggregatePrice, ...] = ()
        notes: tuple[str, ...] = ()
        error: str | None = None
        from_cache = False
        retrieved_at = now

        cached = self._store.get_cached(card.card_id, variant)
        fresh_enough = cached is not None and _age(cached[1], now) < CACHE_MAX_AGE
        if self._provider is None:
            notes = ("No aggregate price provider is configured.",)
        elif cached is not None and (not allow_fetch or (fresh_enough and not refresh)):
            estimates, notes = _load(cached[0])
            from_cache, retrieved_at = True, cached[1]
        elif not allow_fetch:
            notes = ("No price has been retrieved for this card yet.",)
        else:
            result = self._provider.fetch(card.card_id, variant, now)
            if result.error is None:
                estimates, notes = result.prices, result.notes
                payload: dict[str, Any] = {
                    "prices": [asdict(p) for p in estimates],
                    "notes": list(notes),
                }
                self._store.set_cached(card.card_id, variant, payload, now)
                self._store.record_prices(card.card_id, variant, payload["prices"])
            else:
                error = result.error
                if cached is not None:
                    estimates, notes = _load(cached[0])
                    from_cache, retrieved_at = True, cached[1]

        if sales.sufficient:
            status, message = ValuationStatus.VERIFIED_SALES, None
        elif estimates:
            status, message = ValuationStatus.AGGREGATE_ONLY, INSUFFICIENT_MESSAGE
        else:
            status, message = ValuationStatus.INSUFFICIENT_DATA, INSUFFICIENT_MESSAGE
        return Valuation(
            card_id=card.card_id,
            variant=variant,
            status=status,
            sales=sales,
            estimates=estimates,
            notes=notes,
            provider_error=error,
            from_cache=from_cache,
            stale=bool(estimates) and _age(retrieved_at, now) > STALE_AFTER,
            retrieved_at=retrieved_at,
            search_url=sold_search_url(card, variant),
            message=message,
        )


def _load(payload: dict) -> tuple[tuple[AggregatePrice, ...], tuple[str, ...]]:
    prices = tuple(AggregatePrice(**p) for p in payload.get("prices", []))
    return prices, tuple(payload.get("notes", []))
