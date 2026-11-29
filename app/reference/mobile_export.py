"""Export the catalogue and fingerprint index in the format the on-device recognizer loads.

The phone app has no Python and no SQLite catalogue: it downloads three small
files once and matches against them locally.

* ``cards.json``   — one compact row per indexed card, in index order
* ``emb_full.i8`` — full-card fingerprints as signed bytes, row-major
* ``emb_art.i8``  — artwork-window fingerprints, same layout
* ``manifest.json`` — sizes, the encoder the fingerprints were made with, and the
  exact preprocessing, so the app can refuse an index built for another model
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

from app.core import constants
from app.reference import index as index_module
from app.reference.store import ReferenceStore, reference_db_path

FORMAT_VERSION = 2
# Fingerprints are unit vectors whose components stay below 0.3 in magnitude
# (largest seen across four languages: 0.297), so one fixed scale maps them to
# signed bytes. Measured on 162 real photos: identical matches to half
# precision, top scores within 0.0013, at half the size and a quarter of the
# memory of 32-bit floats.
FINGERPRINT_CLIP = 0.3
FINGERPRINT_SCALE = 127.0 / FINGERPRINT_CLIP


def quantize(matrix: np.ndarray) -> np.ndarray:
    """Return fingerprints as signed bytes at the fixed scale."""
    return np.clip(np.rint(matrix.astype(np.float32) * FINGERPRINT_SCALE), -127, 127).astype(
        np.int8
    )


CARD_FIELDS = [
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


def export_mobile_index(data_dir: str | Path, out_dir: str | Path, language: str = "en") -> dict:
    """Write the on-device index files.

    Args:
        data_dir: Reference data root holding the catalogue and built index.
        out_dir: Directory to write into (created if needed).
        language: Language code recorded on every exported card.

    Returns:
        The manifest that was written.

    Raises:
        RuntimeError: When no embedding index has been built yet.
    """
    root = index_module.index_dir(data_dir)
    manifest = index_module.load_manifest(data_dir)
    if manifest is None or not (root / "emb_full.npy").exists():
        raise RuntimeError("no embedding index found; run `python main.py index build` first")
    ids: list[str] = index_module.load_row_ids(data_dir)
    full = np.load(root / "emb_full.npy")
    art = np.load(root / "emb_art.npy")
    if not (len(ids) == full.shape[0] == art.shape[0]):
        raise RuntimeError("index files disagree on the number of cards")

    store = ReferenceStore(reference_db_path(data_dir))
    try:
        cards = store.get_cards(ids)
    finally:
        store.close()
    rows: list[list[Any]] = []
    for card_id in ids:
        card = cards[card_id]
        rows.append(
            [
                card.card_id,
                language,
                card.name,
                card.set_id,
                card.set_name,
                card.number,
                card.number_total,
                card.release_year,
                card.rarity,
                int(card.has_normal),
                int(card.has_holo),
                int(card.has_reverse),
                int(card.has_first_edition),
                card.image_url,
            ]
        )

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    quantize(full).tofile(out / "emb_full.i8")
    quantize(art).tofile(out / "emb_art.i8")
    for stale in ("emb_full.f16", "emb_art.f16"):
        (out / stale).unlink(missing_ok=True)
    (out / "cards.json").write_text(
        json.dumps(
            {"fields": CARD_FIELDS, "rows": rows}, ensure_ascii=False, separators=(",", ":")
        ),
        encoding="utf-8",
    )
    result = {
        "format": FORMAT_VERSION,
        "rows": len(ids),
        "dim": int(full.shape[1]),
        "embedder_id": manifest.get("embedder_id"),
        "input_size": constants.EMBED_INPUT_SIZE,
        "card_size": [constants.CARD_WIDTH_PX, constants.CARD_HEIGHT_PX],
        "artwork_box": list(constants.ARTWORK_BOX),
        "resample": "pil-bicubic",
        "fingerprint_format": "int8",
        "fingerprint_scale": FINGERPRINT_SCALE,
        "mean": [0.485, 0.456, 0.406],
        "std": [0.229, 0.224, 0.225],
        "languages": [language],
        "built_at": datetime.now(UTC).isoformat(timespec="seconds"),
    }
    _copy_models(out)
    # Size and hash of every file, so the app downloads only what changed.
    result["files"] = [
        {"name": path.name, "bytes": path.stat().st_size, "sha256": _sha256(path)}
        for path in sorted(out.iterdir())
        if path.is_file() and path.name != "manifest.json"
    ]
    # Language packs are built separately (scripts/build_language_packs.py); keep their listing.
    previous = out / "manifest.json"
    if previous.exists():
        packs = json.loads(previous.read_text(encoding="utf-8")).get("packs")
        if packs:
            result["packs"] = packs
    (out / "manifest.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result


def _sha256(path: Path) -> str:
    """Return the SHA-256 of a file, read in chunks."""
    import hashlib

    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(1 << 20), b""):
            digest.update(chunk)
    return digest.hexdigest()


def _copy_models(out: Path) -> list[str]:
    """Copy the image encoder and the text-reading models beside the index.

    Returns:
        The names of the model files written (missing sources are skipped, so an
        index can still be exported on a machine without the OCR package).
    """
    import shutil

    from app.core import config

    written: list[str] = []
    encoder = Path(config.embed_model_path())
    if encoder.is_file():
        shutil.copyfile(encoder, out / "model.onnx")
        written.append("model.onnx")
    try:
        import onnxruntime
        import rapidocr
    except ImportError:
        return written
    models = Path(rapidocr.__file__).parent / "models"
    det = next(iter(sorted(models.glob("*_det_*.onnx"))), None)
    rec = next(iter(sorted(models.glob("*_rec_*.onnx"))), None)
    if det is None or rec is None:
        return written
    shutil.copyfile(det, out / "ocr_det.onnx")
    shutil.copyfile(rec, out / "ocr_rec.onnx")
    session = onnxruntime.InferenceSession(str(rec), providers=["CPUExecutionProvider"])
    keys = session.get_modelmeta().custom_metadata_map.get("character", "").splitlines()
    (out / "ocr_keys.json").write_text(json.dumps(keys, ensure_ascii=False), encoding="utf-8")
    return [*written, "ocr_det.onnx", "ocr_rec.onnx", "ocr_keys.json"]
