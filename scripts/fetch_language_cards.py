"""Download Japanese and Chinese card pictures and details from LeoTri/pokemon-card-catalogue.

The details are CC BY 4.0. The pictures are offered "for research and card
identification only"; they are used here solely to compute fingerprints and are
never shipped. Needs ``pyarrow`` and ``data/l10n/metadata.parquet`` (the
dataset's metadata file). Resumable: pictures already on disk are kept.

    python scripts/fetch_language_cards.py
"""

from __future__ import annotations

import io
import json
import re
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from typing import Any

import httpx
import pyarrow.parquet as pq
from PIL import Image

LANGUAGES = {"ja", "zh-tw", "zh-cn"}
ROOT = Path("data/l10n")
API = (
    "https://datasets-server.huggingface.co/rows"
    "?dataset=LeoTri/pokemon-card-catalogue&config=default&split=train"
)
KEEP = ("tcgdex_id", "language", "set_id", "set_name", "number", "name", "rarity", "variants")
client = httpx.Client(timeout=60, follow_redirects=True)


def _safe(text: str) -> str:
    """Return text usable as a file name."""
    return re.sub(r"[^A-Za-z0-9._-]", "_", text)


def get(url: str) -> httpx.Response | None:
    """GET with patient retries; ``None`` when the request keeps failing."""
    for attempt in range(6):
        try:
            response = client.get(url)
            if response.status_code == 429:
                time.sleep(15 * (attempt + 1))
                continue
            response.raise_for_status()
            return response
        except httpx.HTTPError:
            time.sleep(2 + 2 * attempt)
    return None


def save(row: dict[str, Any]) -> dict[str, Any] | None:
    """Store one card's picture at reference size and return its manifest entry."""
    dest = ROOT / row["language"] / _safe(row["set_id"] or "x") / f"{_safe(row['tcgdex_id'])}.webp"
    if not dest.exists():
        response = get(row["image"]["src"])
        if response is None:
            return None
        dest.parent.mkdir(parents=True, exist_ok=True)
        picture = Image.open(io.BytesIO(response.content)).convert("RGB")
        picture.resize((245, 337), Image.LANCZOS).save(dest, "WEBP", quality=80)
    return {key: row[key] for key in KEEP} | {"path": str(dest)}


def main() -> None:
    """Walk the dataset pages that hold the wanted languages and save each card."""
    table = pq.read_table(ROOT / "metadata.parquet", columns=["language", "kind"]).to_pylist()
    wanted = {i for i, r in enumerate(table) if r["language"] in LANGUAGES and r["kind"] == "card"}
    pages = sorted({i // 100 for i in wanted})
    print("cards", len(wanted), "pages", len(pages), flush=True)
    saved = 0
    with (ROOT / "manifest.jsonl").open("a", encoding="utf-8") as manifest:
        with ThreadPoolExecutor(8) as pool:
            for count, page in enumerate(pages, 1):
                response = get(f"{API}&offset={page * 100}&length=100")
                if response is None:
                    print("page failed", page, flush=True)
                    continue
                jobs = [
                    item["row"]
                    for item in response.json()["rows"]
                    if item["row_idx"] in wanted and item["row"]["language"] in LANGUAGES
                ]
                for entry in pool.map(save, jobs):
                    if entry:
                        manifest.write(json.dumps(entry, ensure_ascii=False) + "\n")
                        saved += 1
                if count % 25 == 0:
                    manifest.flush()
                    print(f"{count}/{len(pages)} pages, {saved} saved", flush=True)
                time.sleep(0.3)
    print("DONE", saved, flush=True)


if __name__ == "__main__":
    main()
