"""Generate labelled multi-card test photos from cached reference images.

Two layouts, both written with a JSON label file per photo for
``python main.py eval <folder> --batch multi|binder``:

* ``binder``: a 3x3 page of cards in pockets on a dark page, with a little page
  tilt, per-card jitter, sleeve glare stripes and (optionally) empty pockets.
* ``multi``: two to six loose cards at arbitrary rotations on a noisy surface.

These are synthetic: they exercise the detector and the per-crop recognition
path, but they are not a substitute for real photographs.

    python scripts/make_batch_eval.py --layout binder --count 20 --out data/eval/binder
"""

from __future__ import annotations

import argparse
import json
import random
from pathlib import Path

import cv2
import numpy as np

CARD_W, CARD_H = 500, 698


def _background(rng: random.Random, width: int, height: int, base: int) -> np.ndarray:
    noise = np.random.default_rng(rng.randrange(1 << 30)).normal(0, 6, (height, width, 3))
    tint = np.array([base + rng.randint(-10, 10) for _ in range(3)], dtype=np.float32)
    return np.clip(noise + tint, 0, 255).astype(np.uint8)


def _card(path: Path, rng: random.Random) -> np.ndarray:
    image = cv2.imread(str(path))
    image = cv2.resize(image, (CARD_W, CARD_H), interpolation=cv2.INTER_CUBIC)
    gain = rng.uniform(0.8, 1.1)
    return np.clip(image.astype(np.float32) * gain, 0, 255).astype(np.uint8)


def _paste(canvas: np.ndarray, card: np.ndarray, cx: float, cy: float, angle: float) -> None:
    matrix = cv2.getRotationMatrix2D((CARD_W / 2, CARD_H / 2), angle, 1.0)
    matrix[0, 2] += cx - CARD_W / 2
    matrix[1, 2] += cy - CARD_H / 2
    size = (canvas.shape[1], canvas.shape[0])
    warped = cv2.warpAffine(card, matrix, size, flags=cv2.INTER_LINEAR)
    mask = cv2.warpAffine(np.full((CARD_H, CARD_W), 255, np.uint8), matrix, size)
    canvas[mask > 127] = warped[mask > 127]


def _glare(canvas: np.ndarray, rng: random.Random, stripes: int) -> None:
    height, width = canvas.shape[:2]
    overlay = np.zeros((height, width), np.float32)
    for _ in range(stripes):
        x = rng.randint(0, width)
        cv2.line(overlay, (x, 0), (x + rng.randint(-400, 400), height), 1.0, rng.randint(30, 90))
    overlay = cv2.GaussianBlur(overlay, (0, 0), 40)[..., None] * rng.uniform(40, 90)
    canvas[:] = np.clip(canvas.astype(np.float32) + overlay, 0, 255).astype(np.uint8)


def _finish(canvas: np.ndarray, labels: list[dict], rng: random.Random, tilt: float):
    height, width = canvas.shape[:2]
    matrix = cv2.getRotationMatrix2D((width / 2, height / 2), rng.uniform(-tilt, tilt), 1.0)
    canvas = cv2.warpAffine(canvas, matrix, (width, height), borderMode=cv2.BORDER_REPLICATE)
    for label in labels:
        x, y = label.pop("px")
        px = matrix @ np.array([x, y, 1.0])
        label["center"] = [round(float(px[0]) / width, 4), round(float(px[1]) / height, 4)]
    return cv2.GaussianBlur(canvas, (0, 0), rng.uniform(0.6, 1.4)), labels


def binder_page(cards: list[tuple[str, Path]], rng: random.Random, empty: int):
    """Compose a 3x3 binder page, leaving ``empty`` random pockets without a card."""
    gap, margin = 70, 140
    width = margin * 2 + CARD_W * 3 + gap * 2
    height = margin * 2 + CARD_H * 3 + gap * 2
    canvas = _background(rng, width, height, 38)
    skip = set(rng.sample(range(9), empty))
    labels = []
    for slot in range(9):
        if slot in skip:
            continue
        card_id, path = cards[slot]
        cx = margin + CARD_W / 2 + (slot % 3) * (CARD_W + gap) + rng.uniform(-8, 8)
        cy = margin + CARD_H / 2 + (slot // 3) * (CARD_H + gap) + rng.uniform(-8, 8)
        _paste(canvas, _card(path, rng), cx, cy, rng.uniform(-2.0, 2.0))
        labels.append({"card_id": card_id, "px": [cx, cy]})
    _glare(canvas, rng, stripes=2)
    return _finish(canvas, labels, rng, tilt=3.0)


def loose_cards(cards: list[tuple[str, Path]], rng: random.Random):
    """Scatter two to six cards at arbitrary rotations without overlap."""
    width, height = 2600, 3200
    canvas = _background(rng, width, height, rng.choice([45, 70, 95]))
    labels: list[dict] = []
    placed: list[tuple[float, float]] = []
    for card_id, path in cards[: rng.randint(2, 6)]:
        for _ in range(200):
            cx, cy = rng.uniform(520, width - 520), rng.uniform(520, height - 520)
            if all((cx - x) ** 2 + (cy - y) ** 2 > 900**2 for x, y in placed):
                break
        else:
            continue
        placed.append((cx, cy))
        _paste(canvas, _card(path, rng), cx, cy, rng.uniform(0, 360))
        labels.append({"card_id": card_id, "px": [cx, cy]})
    _glare(canvas, rng, stripes=1)
    return _finish(canvas, labels, rng, tilt=0.0)


def main() -> None:
    """Write the requested number of labelled photos."""
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--images", default="data/images", help="cached reference images root")
    parser.add_argument("--out", required=True, help="output directory")
    parser.add_argument("--layout", choices=["binder", "multi"], default="binder")
    parser.add_argument("--count", type=int, default=20)
    parser.add_argument("--seed", type=int, default=1)
    args = parser.parse_args()

    rng = random.Random(args.seed)
    pool = sorted(Path(args.images).rglob("*.webp"))
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    for index in range(args.count):
        picks = [(p.stem, p) for p in rng.sample(pool, 9)]
        if args.layout == "binder":
            # Every third page repeats a card and leaves pockets empty.
            if index % 3 == 2:
                picks[5] = picks[0]
            image, labels = binder_page(picks, rng, empty=(index % 3))
        else:
            image, labels = loose_cards(picks, rng)
        name = f"{args.layout}-{index:03d}"
        cv2.imwrite(str(out / f"{name}.jpg"), image, [cv2.IMWRITE_JPEG_QUALITY, 88])
        (out / f"{name}.json").write_text(json.dumps(labels))
    print(f"wrote {args.count} {args.layout} photos to {out}")


if __name__ == "__main__":
    main()
