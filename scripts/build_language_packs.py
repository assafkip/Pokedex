"""Build optional language packs for the on-device app.

Each pack holds one language's cards and fingerprints and is published beside
the English base data, under ``packs/<lang>/``. The base manifest lists the
packs so the app can offer them in Settings and download only what is chosen.

Input: ``data/l10n/manifest.jsonl`` and the pictures it points to, written by
``scripts/fetch_language_cards.py``. Fingerprints are cached per language in
``data/l10n/fingerprints/`` so a rerun only does new work.

    python scripts/build_language_packs.py            # all languages found
    python scripts/build_language_packs.py --lang ja
"""

from __future__ import annotations

import argparse
import hashlib
import json
from pathlib import Path

import httpx
import numpy as np

from app.core import config
from app.reference.mobile_export import quantize
from app.signals.embedding import load_embedder
from app.vision.imaging import load_image
from app.vision.rectify import center_crop_to_card
from app.vision.regions import artwork

NAMES = {"ja": "Japanese", "zh-tw": "Traditional Chinese", "zh-cn": "Simplified Chinese"}
FIELDS = [
    "id",
    "lang",
    "name",
    "set_id",
    "set_name",
    "number",
    "total",
    "year",
    "rarity",
    "normal",
    "holo",
    "reverse",
    "first_edition",
    "image",
]


def _rows(manifest: Path) -> dict[str, list[dict]]:
    """Return the manifest's cards grouped by language, de-duplicated, in a stable order."""
    seen: dict[str, dict] = {}
    for line in manifest.read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        seen[row["path"]] = row
    grouped: dict[str, list[dict]] = {}
    for path in sorted(seen):
        grouped.setdefault(seen[path]["language"], []).append(seen[path])
    return grouped


def _fingerprints(rows: list[dict], cache: Path) -> tuple[np.ndarray, np.ndarray]:
    """Return ``(full, art)`` half-precision fingerprints for rows, using and updating a cache."""
    ids = [r["tcgdex_id"] for r in rows]
    if cache.exists():
        saved = np.load(cache, allow_pickle=False)
        if list(saved["ids"]) == ids:
            return saved["full"], saved["art"]
    embedder = load_embedder(config.embed_model_path())
    full, art = [], []
    for start in range(0, len(rows), 32):
        cards = [center_crop_to_card(load_image(r["path"])) for r in rows[start : start + 32]]
        full.extend(embedder.embed_batch(cards))
        art.extend(embedder.embed_batch([artwork(c) for c in cards]))
    out = np.stack(full).astype(np.float16), np.stack(art).astype(np.float16)
    cache.parent.mkdir(parents=True, exist_ok=True)
    np.savez(cache, ids=np.array(ids), full=out[0], art=out[1])
    return out


def _picture_links(language: str) -> dict[str, str]:
    """Return TCGdex picture links for a language (many cards have none); empty on failure."""
    try:
        cards = httpx.get(f"{config.tcgdex_base_url()}/{language}/cards", timeout=60).json()
    except (httpx.HTTPError, ValueError):
        return {}
    return {c["id"]: f"{c['image']}/low.webp" for c in cards if c.get("image")}


def _sha256(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def build(data_dir: Path, languages: list[str] | None) -> list[dict]:
    """Write the packs and list them in the base manifest; returns the pack entries."""
    base = data_dir / "mobile"
    manifest_path = base / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    grouped = _rows(data_dir / "l10n" / "manifest.jsonl")
    packs = {p["lang"]: p for p in manifest.get("packs", [])}
    for language in languages or sorted(grouped):
        rows = grouped[language]
        full, art = _fingerprints(rows, data_dir / "l10n" / "fingerprints" / f"{language}.npz")
        links = _picture_links(language)
        out = base / "packs" / language
        out.mkdir(parents=True, exist_ok=True)
        cards = []
        for row in rows:
            variants = set(row.get("variants") or [])
            entry = {
                # Ids carry the language so they never collide with another language's ids.
                "id": f"{language}:{row['tcgdex_id']}",
                "lang": language,
                "name": row["name"],
                "set_id": row["set_id"],
                "set_name": row["set_name"],
                "number": row["number"],
                "total": None,
                "year": None,
                "rarity": row["rarity"],
                "normal": int("normal" in variants or not variants),
                "holo": int("holo" in variants),
                "reverse": int("reverse" in variants),
                "first_edition": int("firstEdition" in variants),
                "image": links.get(row["tcgdex_id"]),
            }
            cards.append([entry[field] for field in FIELDS])
        (out / "cards.json").write_text(
            json.dumps(
                {"fields": FIELDS, "rows": cards}, ensure_ascii=False, separators=(",", ":")
            ),
            encoding="utf-8",
        )
        quantize(full).tofile(out / "emb_full.i8")
        quantize(art).tofile(out / "emb_art.i8")
        for stale in ("emb_full.f16", "emb_art.f16"):
            (out / stale).unlink(missing_ok=True)
        packs[language] = {
            "lang": language,
            "name": NAMES.get(language, language),
            "rows": len(rows),
            "with_picture": sum(1 for r in rows if r["tcgdex_id"] in links),
            "files": [
                {
                    "name": f"packs/{language}/{name}",
                    "bytes": (out / name).stat().st_size,
                    "sha256": _sha256(out / name),
                }
                for name in ("cards.json", "emb_full.i8", "emb_art.i8")
            ],
        }
        print(
            f"{language}: {len(rows)} cards, {packs[language]['with_picture']} with a picture link"
        )
    manifest["packs"] = [packs[k] for k in sorted(packs)]
    manifest_path.write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest["packs"]


def main() -> None:
    """Parse arguments and build the packs."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--data-dir", default=config.data_dir())
    parser.add_argument("--lang", action="append", help="language to build (repeatable)")
    args = parser.parse_args()
    build(Path(args.data_dir), args.lang)


if __name__ == "__main__":
    main()
