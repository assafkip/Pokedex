"""User data: collection inventory, user-verified sales and the price cache.

Kept in its own SQLite file (``user.db``), apart from the regenerable reference
catalogue, so a backup is one small file and a catalogue rebuild never touches it.
"""

from __future__ import annotations

import json
import sqlite3
import threading
from pathlib import Path
from typing import Any

from app.pricing.models import Finish, Sale, VariantKey

_SCHEMA = """
CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    card_id TEXT NOT NULL,
    finish TEXT NOT NULL,
    first_edition INTEGER NOT NULL DEFAULT 0,
    shadowless INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'en',
    condition TEXT NOT NULL DEFAULT '',
    quantity INTEGER NOT NULL CHECK (quantity > 0),
    purchase_price REAL,
    purchase_currency TEXT,
    notes TEXT NOT NULL DEFAULT '',
    added_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    UNIQUE (card_id, finish, first_edition, shadowless, language, condition)
);
CREATE TABLE IF NOT EXISTS sales (
    id INTEGER PRIMARY KEY,
    card_id TEXT NOT NULL,
    finish TEXT NOT NULL,
    first_edition INTEGER NOT NULL DEFAULT 0,
    shadowless INTEGER NOT NULL DEFAULT 0,
    language TEXT NOT NULL DEFAULT 'en',
    price REAL NOT NULL CHECK (price > 0),
    currency TEXT NOT NULL,
    shipping REAL,
    sold_on TEXT NOT NULL,
    condition TEXT,
    grader TEXT,
    grade TEXT,
    marketplace TEXT NOT NULL,
    url TEXT,
    title TEXT,
    provenance TEXT NOT NULL,
    recorded_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS sales_card ON sales (card_id);
CREATE TABLE IF NOT EXISTS price_cache (
    card_id TEXT NOT NULL,
    variant TEXT NOT NULL,
    payload TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    PRIMARY KEY (card_id, variant)
);
CREATE TABLE IF NOT EXISTS price_history (
    card_id TEXT NOT NULL,
    variant TEXT NOT NULL,
    metric TEXT NOT NULL,
    amount REAL NOT NULL,
    currency TEXT NOT NULL,
    source TEXT NOT NULL,
    provider_updated_at TEXT NOT NULL,
    retrieved_at TEXT NOT NULL,
    PRIMARY KEY (card_id, variant, metric, provider_updated_at)
);
"""


def user_db_path(data_dir: str | Path) -> Path:
    """Return the user database path under a data directory."""
    return Path(data_dir) / "user.db"


def variant_token(variant: VariantKey) -> str:
    """Return a stable string key for a variant."""
    return (
        f"{variant.finish.value}|{int(variant.first_edition)}|"
        f"{int(variant.shadowless)}|{variant.language}"
    )


def _variant_args(variant: VariantKey) -> tuple[str, int, int, str]:
    return (
        variant.finish.value,
        int(variant.first_edition),
        int(variant.shadowless),
        variant.language,
    )


def _row_variant(row: sqlite3.Row) -> VariantKey:
    return VariantKey(
        finish=Finish(row["finish"]),
        first_edition=bool(row["first_edition"]),
        shadowless=bool(row["shadowless"]),
        language=row["language"],
    )


class UserStore:
    """SQLite-backed store for the collection, verified sales and price cache."""

    def __init__(self, db_path: str | Path) -> None:
        """Open (creating if needed) the database.

        Args:
            db_path: SQLite file path, or ``:memory:``.
        """
        if str(db_path) != ":memory:":
            Path(db_path).parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(str(db_path), check_same_thread=False)
        self._conn.row_factory = sqlite3.Row
        self._lock = threading.Lock()
        self._conn.executescript(_SCHEMA)

    def close(self) -> None:
        """Close the connection."""
        self._conn.close()

    # --- collection -------------------------------------------------------
    def add_item(
        self,
        card_id: str,
        variant: VariantKey,
        now: str,
        *,
        quantity: int = 1,
        condition: str = "",
        purchase_price: float | None = None,
        purchase_currency: str | None = None,
    ) -> dict[str, Any]:
        """Add copies of a card variant; an identical entry gains quantity.

        Args:
            card_id: Catalogue card id.
            variant: Exact print variant.
            now: Current UTC ISO timestamp.
            quantity: Copies to add (at least 1).
            condition: User-entered condition.
            purchase_price: Price paid per copy, if known.
            purchase_currency: Currency of the purchase price.

        Returns:
            The stored item.
        """
        if quantity < 1:
            raise ValueError("quantity must be at least 1")
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT INTO items (card_id, finish, first_edition, shadowless, language,"
                " condition, quantity, purchase_price, purchase_currency, added_at, updated_at)"
                " VALUES (?,?,?,?,?,?,?,?,?,?,?)"
                " ON CONFLICT (card_id, finish, first_edition, shadowless, language, condition)"
                " DO UPDATE SET quantity = quantity + excluded.quantity,"
                " updated_at = excluded.updated_at",
                (
                    card_id,
                    *_variant_args(variant),
                    condition,
                    quantity,
                    purchase_price,
                    purchase_currency,
                    now,
                    now,
                ),
            )
            row = self._conn.execute(
                "SELECT * FROM items WHERE card_id=? AND finish=? AND first_edition=?"
                " AND shadowless=? AND language=? AND condition=?",
                (card_id, *_variant_args(variant), condition),
            ).fetchone()
        return self._item(row)

    def update_item(self, item_id: int, now: str, **fields: Any) -> dict[str, Any] | None:
        """Update editable fields of an item; quantity 0 deletes it.

        Args:
            item_id: Item id.
            now: Current UTC ISO timestamp.
            **fields: Any of ``quantity``, ``condition``, ``purchase_price``,
                ``purchase_currency``, ``notes``.

        Returns:
            The updated item, or ``None`` if it was deleted or does not exist.
        """
        allowed = {"quantity", "condition", "purchase_price", "purchase_currency", "notes"}
        unknown = set(fields) - allowed
        if unknown:
            raise ValueError(f"cannot update: {sorted(unknown)}")
        if fields.get("quantity") is not None and fields["quantity"] <= 0:
            self.delete_item(item_id)
            return None
        with self._lock, self._conn:
            for name, value in fields.items():
                self._conn.execute(
                    f"UPDATE items SET {name}=?, updated_at=? WHERE id=?",  # noqa: S608 # nosec B608
                    (value, now, item_id),
                )
            row = self._conn.execute("SELECT * FROM items WHERE id=?", (item_id,)).fetchone()
        return self._item(row) if row else None

    def delete_item(self, item_id: int) -> bool:
        """Delete an item; returns whether it existed."""
        with self._lock, self._conn:
            return self._conn.execute("DELETE FROM items WHERE id=?", (item_id,)).rowcount > 0

    def list_items(self) -> list[dict[str, Any]]:
        """Return every collection item, oldest first."""
        with self._lock:
            rows = self._conn.execute("SELECT * FROM items ORDER BY id").fetchall()
        return [self._item(r) for r in rows]

    @staticmethod
    def _item(row: sqlite3.Row) -> dict[str, Any]:
        data = dict(row)
        data["first_edition"] = bool(data["first_edition"])
        data["shadowless"] = bool(data["shadowless"])
        return data

    @staticmethod
    def item_variant(item: dict[str, Any]) -> VariantKey:
        """Return the variant of a stored item dict."""
        return VariantKey(
            Finish(item["finish"]), item["first_edition"], item["shadowless"], item["language"]
        )

    # --- verified sales ---------------------------------------------------
    def add_sale(self, card_id: str, variant: VariantKey, sale: Sale) -> Sale:
        """Persist a verified sale and return it with its id."""
        with self._lock, self._conn:
            cursor = self._conn.execute(
                "INSERT INTO sales (card_id, finish, first_edition, shadowless, language, price,"
                " currency, shipping, sold_on, condition, grader, grade, marketplace, url, title,"
                " provenance, recorded_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
                (
                    card_id,
                    *_variant_args(variant),
                    sale.price,
                    sale.currency,
                    sale.shipping,
                    sale.sold_on,
                    sale.condition,
                    sale.grader,
                    sale.grade,
                    sale.marketplace,
                    sale.url,
                    sale.title,
                    sale.provenance,
                    sale.recorded_at,
                ),
            )
            row = self._conn.execute(
                "SELECT * FROM sales WHERE id=?", (cursor.lastrowid,)
            ).fetchone()
        return self._sale(row)

    def delete_sale(self, sale_id: int) -> bool:
        """Delete a sale; returns whether it existed."""
        with self._lock, self._conn:
            return self._conn.execute("DELETE FROM sales WHERE id=?", (sale_id,)).rowcount > 0

    def sales_for(self, card_id: str, variant: VariantKey) -> list[Sale]:
        """Return the sales recorded for one exact variant, newest first."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT * FROM sales WHERE card_id=? AND finish=? AND first_edition=?"
                " AND shadowless=? AND language=? ORDER BY sold_on DESC, id DESC",
                (card_id, *_variant_args(variant)),
            ).fetchall()
        return [self._sale(r) for r in rows]

    @staticmethod
    def _sale(row: sqlite3.Row) -> Sale:
        return Sale(
            price=row["price"],
            currency=row["currency"],
            sold_on=row["sold_on"],
            marketplace=row["marketplace"],
            shipping=row["shipping"],
            condition=row["condition"],
            grader=row["grader"],
            grade=row["grade"],
            url=row["url"],
            title=row["title"],
            provenance=row["provenance"],
            recorded_at=row["recorded_at"],
            sale_id=row["id"],
        )

    # --- price cache ------------------------------------------------------
    def get_cached(self, card_id: str, variant: VariantKey) -> tuple[dict[str, Any], str] | None:
        """Return ``(payload, retrieved_at)`` of a cached provider result, if any."""
        with self._lock:
            row = self._conn.execute(
                "SELECT payload, retrieved_at FROM price_cache WHERE card_id=? AND variant=?",
                (card_id, variant_token(variant)),
            ).fetchone()
        return (json.loads(row["payload"]), row["retrieved_at"]) if row else None

    def set_cached(
        self, card_id: str, variant: VariantKey, payload: dict[str, Any], retrieved_at: str
    ) -> None:
        """Store a provider result with the time it was retrieved."""
        with self._lock, self._conn:
            self._conn.execute(
                "INSERT OR REPLACE INTO price_cache VALUES (?,?,?,?)",
                (card_id, variant_token(variant), json.dumps(payload), retrieved_at),
            )

    def record_prices(
        self, card_id: str, variant: VariantKey, prices: list[dict[str, Any]]
    ) -> None:
        """Append aggregate figures to the price history (one row per provider update)."""
        with self._lock, self._conn:
            for price in prices:
                self._conn.execute(
                    "INSERT OR IGNORE INTO price_history VALUES (?,?,?,?,?,?,?,?)",
                    (
                        card_id,
                        variant_token(variant),
                        price["metric"],
                        price["amount"],
                        price["currency"],
                        price["source"],
                        price.get("provider_updated_at") or price["retrieved_at"],
                        price["retrieved_at"],
                    ),
                )

    def price_history(self, card_id: str, variant: VariantKey) -> list[dict[str, Any]]:
        """Return recorded aggregate figures for a variant, newest first."""
        with self._lock:
            rows = self._conn.execute(
                "SELECT metric, amount, currency, source, provider_updated_at, retrieved_at"
                " FROM price_history WHERE card_id=? AND variant=?"
                " ORDER BY provider_updated_at DESC, metric",
                (card_id, variant_token(variant)),
            ).fetchall()
        return [dict(r) for r in rows]

    def backup_to(self, dest: str | Path) -> None:
        """Write a consistent copy of the database using SQLite's online backup."""
        target = sqlite3.connect(str(dest))
        try:
            with self._lock:
                self._conn.backup(target)
        finally:
            target.close()

    def _variant_of(self, row: sqlite3.Row) -> VariantKey:  # pragma: no cover - convenience
        return _row_variant(row)
