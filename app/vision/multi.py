"""Detect several cards in one photo (loose cards or a nine-pocket binder page).

Same classic edge-and-contour approach as :mod:`app.vision.detect`, but every
plausible card quad is kept instead of only the largest. In binder mode the 3x3
grid is used as a prior: pockets the edge detector missed are inferred from the
rows and columns that were found and returned flagged ``inferred``, so a page
always accounts for every pocket it can locate rather than silently dropping one.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np

from app.core import constants
from app.vision import geometry
from app.vision.imaging import cap_long_side, to_gray

MAX_CARDS = 9
# A card on a 3x3 page fills roughly 5-9% of a well-framed photo; allow margin.
MULTI_MIN_AREA_FRACTION = 0.012
MULTI_DETECT_MAX_SIDE = 1600
_MAX_CONTOURS = 80
_EPSILONS = (0.02, 0.04, 0.08)
# Quads inside a container (page, mat) are at most this fraction of its area;
# a card's own artwork window is larger than that.
_CONTAINER_CHILD_MAX = 0.25
_SIZE_TOLERANCE = 0.55  # accepted cards must be within this ratio of the median area


@dataclass(frozen=True, slots=True)
class DetectedCard:
    """One card location in a photo.

    Attributes:
        quad: ``(4, 2)`` corner points in source pixels (TL, TR, BR, BL).
        inferred: ``True`` when the location was predicted from the binder grid
            instead of being found by edge detection.
    """

    quad: np.ndarray
    inferred: bool = False


def _quad(contour: np.ndarray) -> np.ndarray | None:
    perimeter = cv2.arcLength(contour, True)
    for shape in (contour, cv2.convexHull(contour)):
        for epsilon in _EPSILONS:
            approx = cv2.approxPolyDP(shape, epsilon * perimeter, True)
            if len(approx) == 4 and cv2.isContourConvex(approx):
                return approx.reshape(4, 2).astype(np.float32)
    return None


def _inside(point: np.ndarray, quad: np.ndarray) -> bool:
    return (
        cv2.pointPolygonTest(quad.astype(np.float32), (float(point[0]), float(point[1])), False)
        >= 0
    )


def _candidates(image_rgb: np.ndarray) -> list[np.ndarray]:
    """Return plausible, de-duplicated card quads in working-image pixels, largest first."""
    gray = to_gray(image_rgb)
    blurred = cv2.bilateralFilter(gray, 9, 75, 75)
    median = float(np.median(np.asarray(blurred, dtype=np.uint8)))
    edged = cv2.Canny(
        blurred,
        int(max(0.0, constants.CANNY_MEDIAN_LO * median)),
        int(min(255.0, constants.CANNY_MEDIAN_HI * median)),
    )
    edged = cv2.dilate(edged, np.ones((3, 3), np.uint8), iterations=1)
    # RETR_LIST: in a binder the page outline encloses the cards, so external
    # contours alone would return the page and none of its pockets.
    contours, _ = cv2.findContours(edged, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    height, width = gray.shape[:2]
    # is_plausible_card applies DETECT_MIN_AREA_FRACTION; rescale the frame area
    # so the same shape checks run with the smaller multi-card minimum.
    frame_area = float(height * width) * (
        MULTI_MIN_AREA_FRACTION / constants.DETECT_MIN_AREA_FRACTION
    )
    found: list[np.ndarray] = []
    for contour in sorted(contours, key=cv2.contourArea, reverse=True)[:_MAX_CONTOURS]:
        quad = _quad(contour)
        if quad is not None and geometry.is_plausible_card(quad, frame_area):
            found.append(geometry.order_corners(quad))
    return _resolve_nesting(found)


def _resolve_nesting(quads: list[np.ndarray]) -> list[np.ndarray]:
    """Reduce nested quads to cards.

    Largest first, each quad either *is* a card or *holds* cards. It holds cards
    (a binder page, a play mat) when at least two separate, much smaller quads
    sit inside it; then it is dropped and its contents are judged on their own.
    Otherwise it is a card, and everything inside it (the doubled inner border
    edge, the artwork window, the text box) is discarded.
    """
    remaining = sorted(quads, key=geometry.polygon_area, reverse=True)
    cards: list[np.ndarray] = []
    while remaining:
        outer = remaining.pop(0)
        area = geometry.polygon_area(outer)
        inside = [q for q in remaining if _inside(q.mean(axis=0), outer)]
        small = [q for q in inside if geometry.polygon_area(q) <= _CONTAINER_CHILD_MAX * area]
        separate = [
            q
            for q in small
            if not any(
                o is not q
                and _inside(q.mean(axis=0), o)
                and geometry.polygon_area(o) > geometry.polygon_area(q)
                for o in small
            )
        ]
        if len(separate) >= 2:
            continue
        cards.append(outer)
        remaining = [q for q in remaining if not any(q is i for i in inside)]
    return cards


def _reading_order(quads: list[DetectedCard]) -> list[DetectedCard]:
    """Sort top-to-bottom then left-to-right, grouping rows by card height."""
    if not quads:
        return []
    heights = [float(np.ptp(d.quad[:, 1])) for d in quads]
    row_height = float(np.median(heights)) * 0.5
    ordered = sorted(quads, key=lambda d: float(d.quad[:, 1].mean()))
    rows: list[list[DetectedCard]] = [[ordered[0]]]
    for item in ordered[1:]:
        if float(item.quad[:, 1].mean()) - float(rows[-1][-1].quad[:, 1].mean()) > row_height:
            rows.append([item])
        else:
            rows[-1].append(item)
    return [d for row in rows for d in sorted(row, key=lambda d: float(d.quad[:, 0].mean()))]


def _cluster(values: list[float], gap: float) -> list[float]:
    """Group 1-D positions closer than ``gap`` and return each group's mean."""
    groups: list[list[float]] = []
    for value in sorted(values):
        if groups and value - groups[-1][-1] <= gap:
            groups[-1].append(value)
        else:
            groups.append([value])
    return [float(np.mean(g)) for g in groups]


def _fill_grid(found: list[np.ndarray]) -> list[DetectedCard]:
    """Predict binder pockets missed by detection when a full 3x3 grid is evident."""
    cards = [DetectedCard(q) for q in found]
    if not 4 <= len(found) < MAX_CARDS:
        return cards
    centres = np.array([q.mean(axis=0) for q in found])
    widths = [float(np.ptp(q[:, 0])) for q in found]
    heights = [float(np.ptp(q[:, 1])) for q in found]
    width, height = float(np.median(widths)), float(np.median(heights))
    columns = _cluster(list(centres[:, 0]), width * 0.5)
    rows = _cluster(list(centres[:, 1]), height * 0.5)
    if len(columns) != 3 or len(rows) != 3:
        return cards
    for y in rows:
        for x in columns:
            if any(abs(c[0] - x) < width * 0.5 and abs(c[1] - y) < height * 0.5 for c in centres):
                continue
            half_w, half_h = width / 2, height / 2
            quad = np.array(
                [
                    [x - half_w, y - half_h],
                    [x + half_w, y - half_h],
                    [x + half_w, y + half_h],
                    [x - half_w, y + half_h],
                ],
                dtype=np.float32,
            )
            cards.append(DetectedCard(quad, inferred=True))
    return cards


def detect_card_quads(image_rgb: np.ndarray, *, binder: bool = False) -> list[DetectedCard]:
    """Detect up to nine cards in a photo, in reading order.

    Args:
        image_rgb: RGB photo.
        binder: Treat the photo as a nine-pocket page and infer missed pockets.

    Returns:
        The detected (and, in binder mode, inferred) card locations in source
        pixel coordinates. Empty when nothing card-like was found.
    """
    working = cap_long_side(image_rgb, MULTI_DETECT_MAX_SIDE)
    scale = image_rgb.shape[1] / float(working.shape[1])
    quads = _candidates(working)
    if len(quads) > 1:
        areas = [geometry.polygon_area(q) for q in quads]
        typical = float(np.median(areas))
        quads = [
            q
            for q, a in zip(quads, areas, strict=True)
            if _SIZE_TOLERANCE <= a / typical <= 1 / _SIZE_TOLERANCE
        ]
    quads = quads[:MAX_CARDS]
    cards = _fill_grid(quads) if binder else [DetectedCard(q) for q in quads]
    scaled = [DetectedCard((c.quad * scale).astype(np.float32), c.inferred) for c in cards]
    return _reading_order(scaled)[:MAX_CARDS]
