"""Turn a recognition result into a cautious identity verdict.

The recognizer's fused score says how alike two images are; it is not proof of
which printing a card is. This layer decides what may be presented as an exact
identity and what the user must confirm:

* ``exact`` requires a confident match **and** a collector number read from the
  card that agrees with the catalogue. Artwork alone is never enough.
* ``exact`` also requires the artwork to agree. Measured on synthetic pages, one
  misread digit let a visually unrelated card (image similarity ~0.6) outrank
  the true card (~0.99) and come back "confident". A match that is not the
  visually closest candidate, or is visually weak, is therefore never exact, and
  the visually closest card is put first for the user to confirm.
* Variant attributes the catalogue leaves open (finish, 1st Edition, shadowless)
  are never chosen silently. They are returned unset, with a suggestion when the
  image gives a hint, and a follow-up telling the user what to confirm or
  re-photograph.
"""

from __future__ import annotations

from typing import Any

from app.models import CardRef
from app.reference.store import normalize_number

EXACT = "exact"
NEEDS_CONFIRMATION = "needs_confirmation"
AMBIGUOUS = "ambiguous"
NOT_IDENTIFIED = "not_identified"

_SHADOWLESS_SETS = frozenset({"base1"})
_SUGGEST_ABOVE = 0.5
# Image-similarity floor for an exact verdict. Reasoned from observed scores
# (true card ~0.95-1.0, unrelated card ~0.6-0.8), not fitted: revisit with real photos.
MIN_VISUAL_FOR_EXACT = 0.85
# An alternate this much closer visually than the match overrides the match.
VISUAL_CONFLICT_MARGIN = 0.10


def _visual(candidate: dict[str, Any]) -> float | None:
    """Return a candidate's image-similarity score, independent of any text read."""
    signals = candidate.get("signals") or {}
    for key in ("emb_full", "hash"):
        if key in signals:
            return float(signals[key])
    return None


def prefer_visual(result: dict[str, Any]) -> dict[str, Any]:
    """Put the visually closest candidate first when a text read contradicts the artwork.

    The result is demoted to ``uncertain`` so the user confirms the card; nothing
    is selected on their behalf.

    Args:
        result: ``RecognitionResult.as_dict()`` output (modified in place).

    Returns:
        The same dict, with ``visual_conflict`` set when a swap happened.
    """
    match = result.get("match")
    if not match:
        return result
    own = _visual(match)
    best, best_score = None, own if own is not None else 0.0
    for alternate in result.get("alternates") or []:
        score = _visual(alternate)
        if score is not None and score >= best_score + VISUAL_CONFLICT_MARGIN:
            best, best_score = alternate, score
    if best is None:
        return result
    alternates = [a for a in result["alternates"] if a is not best]
    demoted = {k: v for k, v in match.items() if k != "variants"}
    result["match"] = {**best, "variants": []}
    result["alternates"] = [demoted, *alternates]
    result["status"] = "uncertain"
    result["visual_conflict"] = True
    return result


def _guess(variants: list[dict[str, Any]], kind: str) -> bool | None:
    """Return the detector's hint for a variant kind, if it is strong enough."""
    for guess in variants:
        if guess.get("kind") == kind and float(guess.get("confidence", 0.0)) >= _SUGGEST_ABOVE:
            return bool(guess.get("present"))
    return None


def finish_options(card: CardRef) -> list[str]:
    """Return the finishes the catalogue lists for a card."""
    options = []
    if card.has_normal:
        options.append("normal")
    if card.has_holo:
        options.append("holo")
    if card.has_reverse:
        options.append("reverse_holo")
    return options or ["normal"]


def build_identity(result: dict[str, Any], card: CardRef | None) -> dict[str, Any]:
    """Build the identity verdict for one recognition result.

    Args:
        result: ``RecognitionResult.as_dict()`` output.
        card: The catalogue entry of the matched card, if there is a match.

    Returns:
        A dict with ``status``, ``reasons``, ``follow_ups`` and ``variant``
        (each variant attribute is a value or ``None`` for "must be confirmed").
    """
    status = result.get("status")
    if card is None or status in ("no_match", "no_card_detected"):
        follow = (
            "No card outline found. Retake on a plain, contrasting background."
            if status == "no_card_detected"
            else "No match. Retake with less glare, or search for the card manually."
        )
        return {"status": NOT_IDENTIFIED, "reasons": [], "follow_ups": [follow], "variant": None}

    reasons: list[str] = []
    follow_ups: list[str] = []
    ocr = result.get("ocr") or {}
    read = ocr.get("number")
    number_agrees = bool(read) and normalize_number(str(read)) == normalize_number(card.number)
    total = ocr.get("number_total")
    if number_agrees and total and card.number_total and int(total) != card.number_total:
        number_agrees = False
        reasons.append("The set total read from the card differs from the catalogue.")

    own_visual = _visual(result.get("match") or {})
    visual_ok = own_visual is None or own_visual >= MIN_VISUAL_FOR_EXACT

    if status == "ambiguous":
        verdict = AMBIGUOUS
        reasons.append("Several printings share this artwork and could not be told apart.")
        follow_ups.append("Choose the printing, or take a close-up of the collector number.")
    elif status == "confident" and number_agrees and visual_ok:
        verdict = EXACT
    else:
        verdict = NEEDS_CONFIRMATION
        if result.get("visual_conflict"):
            reasons.append(
                "The number read from the card pointed to a different card than the artwork."
            )
        elif not visual_ok:
            reasons.append("The artwork match is too weak to rely on.")
        elif status != "confident":
            reasons.append("The visual match is below the confident threshold.")
        if not number_agrees:
            reasons.append(
                "The collector number could not be read."
                if not read
                else "The collector number read from the card does not match."
            )
            follow_ups.append("Confirm the card, or take a close-up of the collector number.")

    guesses = (result.get("match") or {}).get("variants") or []
    options = finish_options(card)
    variant: dict[str, Any] = {
        "finish": options[0] if len(options) == 1 else None,
        "finish_options": options,
        "finish_suggestion": None,
        "first_edition": False if not card.has_first_edition else None,
        "first_edition_suggestion": None,
        "shadowless": False if card.set_id not in _SHADOWLESS_SETS else None,
        "shadowless_suggestion": None,
        "language": "en",
    }
    if variant["finish"] is None:
        reverse = _guess(guesses, "reverse_holo")
        if reverse and "reverse_holo" in options:
            variant["finish_suggestion"] = "reverse_holo"
        follow_ups.append(
            "Confirm the finish (" + " / ".join(o.replace("_", " ") for o in options) + ")."
            " Tilting the card under a light shows foil; one photo cannot establish it."
        )
    if variant["first_edition"] is None:
        variant["first_edition_suggestion"] = _guess(guesses, "first_edition")
        follow_ups.append("Confirm whether the card has a 1st Edition stamp.")
    if variant["shadowless"] is None:
        variant["shadowless_suggestion"] = _guess(guesses, "shadowless")
        follow_ups.append("Confirm whether the card is a shadowless print.")

    return {"status": verdict, "reasons": reasons, "follow_ups": follow_ups, "variant": variant}


def empty_pocket(result: dict[str, Any]) -> dict[str, Any] | None:
    """Return a "nothing here" result when an inferred binder pocket shows no real card.

    A pocket whose position was only estimated from the grid may be empty; the
    recognizer still returns its nearest card for the blank page. Unless the
    artwork match is strong, that guess is replaced by an explicit non-result.

    Args:
        result: ``RecognitionResult.as_dict()`` output for an inferred pocket.

    Returns:
        A replacement result dict, or ``None`` when the pocket does hold a card.
    """
    score = _visual(result.get("match") or {})
    if score is not None and score >= MIN_VISUAL_FOR_EXACT:
        return None
    return {
        "status": "no_match",
        "match": None,
        "alternates": [],
        "ocr": None,
        "name": None,
        "identity": {
            "status": NOT_IDENTIFIED,
            "reasons": ["This pocket looks empty, or its card could not be seen."],
            "follow_ups": ["If the pocket holds a card, rescan that card on its own."],
            "variant": None,
        },
    }
