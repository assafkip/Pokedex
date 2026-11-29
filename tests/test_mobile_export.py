"""The on-device index export: files, layout and manifest."""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest

from app.reference import index as index_module
from app.reference.mobile_export import CARD_FIELDS, export_mobile_index
from app.reference.store import ReferenceStore, reference_db_path


def _catalogue(data_dir: Path) -> None:
    store = ReferenceStore(reference_db_path(data_dir))
    store.upsert_set(
        set_id="s1",
        name="Set One",
        series="X",
        release_date="2020-01-01",
        card_count_total=2,
        card_count_official=2,
        set_code="ST1",
        symbol_url=None,
        synced_at="now",
    )
    for number, name in (("1", "Pikachu"), ("2", "Raichu")):
        store.upsert_card(
            card_id=f"s1-{number}",
            set_id="s1",
            name=name,
            number=number,
            number_total=2,
            rarity="Common",
            release_year=2020,
            image_url=f"https://example.invalid/{number}",
            has_reverse=True,
            has_first_edition=False,
            has_holo=False,
            has_normal=True,
        )
    store.close()


def test_export_writes_rows_in_index_order(tmp_path: Path):
    _catalogue(tmp_path)
    root = index_module.index_dir(tmp_path)
    root.mkdir(parents=True)
    full = np.array([[1.0, 0.0, 0.0], [0.0, 0.5, -0.25]], dtype=np.float32)
    np.save(root / "emb_full.npy", full)
    np.save(root / "emb_art.npy", full[::-1].copy())
    (root / "row_ids.json").write_text(json.dumps(["s1-2", "s1-1"]))
    index_module.manifest_path(tmp_path).write_text(json.dumps({"embedder_id": "onnx:test"}))

    out = tmp_path / "mobile"
    manifest = export_mobile_index(tmp_path, out)

    assert manifest["rows"] == 2 and manifest["dim"] == 3
    assert manifest["embedder_id"] == "onnx:test" and manifest["resample"] == "pil-bicubic"
    listed = {f["name"]: f for f in manifest["files"]}
    assert {"cards.json", "emb_full.i8", "emb_art.i8"} <= set(listed)
    assert listed["emb_full.i8"]["bytes"] == 6 and len(listed["emb_full.i8"]["sha256"]) == 64
    assert manifest["fingerprint_format"] == "int8"
    assert json.loads((out / "manifest.json").read_text())["files"] == manifest["files"]
    decoded = np.fromfile(out / "emb_full.i8", dtype=np.int8).reshape(2, 3)
    # Values are clipped at 0.3 and stored at a fixed scale.
    expected = np.clip(full, -0.3, 0.3)
    assert np.allclose(decoded / manifest["fingerprint_scale"], expected, atol=0.002)
    assert (out / "emb_art.i8").stat().st_size == 2 * 3
    cards = json.loads((out / "cards.json").read_text())
    assert cards["fields"] == CARD_FIELDS
    assert [row[0] for row in cards["rows"]] == ["s1-2", "s1-1"]
    first = dict(zip(cards["fields"], cards["rows"][0], strict=True))
    assert first["name"] == "Raichu" and first["lang"] == "en" and first["reverse"] == 1


def test_export_needs_a_built_index(tmp_path: Path):
    _catalogue(tmp_path)
    with pytest.raises(RuntimeError, match="index build"):
        export_mobile_index(tmp_path, tmp_path / "mobile")
