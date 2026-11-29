"""Decide whether a sold-listing title is a comparable for an exact card variant.

Pure text rules, no model. The matcher only ever *rejects with a reason* or
accepts; it is biased towards rejection, because one wrong comparable corrupts a
median while one missed comparable merely shrinks the sample.

It also builds the marketplace search link the user opens by hand. This service
never fetches marketplace pages itself.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from urllib.parse import urlencode

from app.models import CardRef
from app.pricing.models import Finish, VariantKey

_GRADED = re.compile(
    r"\b(psa|bgs|cgc|sgc|ace|tag|beckett|graded|slab(?:bed)?|gem\s*mint\s*10)\b", re.I
)
_JUNK = re.compile(
    r"\b(lot|bundle|bulk|playset|collection|binder|choose|pick|proxy|proxies|replica|fake|"
    r"custom|orica|reprint|digital|code\s*card|ptcgo|ptcgl|online\s*code|jumbo|oversized?|"
    r"empty|box|booster|pack|sealed|deck|sleeves?|playmat|sticker|coin|metal|gold\s*plated|"
    r"read\s*description|see\s*description)\b",
    re.I,
)
_MULTI = re.compile(r"\b(\d+)\s*x\b|\bx\s*(\d+)\b|\b(\d+)\s*(?:cards|pcs|pieces|copies)\b", re.I)
_LANGUAGES = {
    "ja": r"japanese|japan|jpn|jap",
    "ko": r"korean|kor",
    "zh": r"chinese|s-chinese|t-chinese",
    "de": r"german|deutsch",
    "fr": r"french|fran[cç]ais",
    "it": r"italian|italiano",
    "es": r"spanish|espa[nñ]ol",
    "pt": r"portuguese",
    "en": r"english",
}
_FIRST_EDITION = re.compile(r"\b(1st|first)\s*ed(?:ition)?\b", re.I)
_SHADOWLESS = re.compile(r"\bshadowless\b", re.I)
_REVERSE = re.compile(r"\b(reverse|rev)\s*(holo(?:foil)?|foil)?\b", re.I)
_HOLO = re.compile(r"\b(holo(?:foil|graphic)?|foil)\b", re.I)
_NON_HOLO = re.compile(r"\bnon[\s-]?holo(?:foil)?\b", re.I)
_NUMBER_SLASH = re.compile(r"\b([a-z]{0,3}\d{1,3}[a-z]?)\s*/\s*([a-z]{0,3}\d{1,3})\b", re.I)
_NUMBER_HASH = re.compile(r"#\s*([a-z]{0,3}\d{1,3}[a-z]?)\b", re.I)
_OTHER_STAMPS = re.compile(
    r"\b(staff|prerelease|pre-release|stamped|stamp|league|winner|error|misprint|miscut|"
    r"signed|autograph(?:ed)?|auto)\b",
    re.I,
)


@dataclass(frozen=True, slots=True)
class MatchDecision:
    """Result of matching one listing title.

    Attributes:
        accepted: Whether the listing is a comparable.
        reasons: Why it was rejected (empty when accepted).
    """

    accepted: bool
    reasons: tuple[str, ...] = ()


def _norm_number(value: str) -> str:
    """Normalize a collector number for comparison (case, leading zeros)."""
    text = value.strip().lower()
    match = re.fullmatch(r"([a-z]*)0*(\d+)([a-z]*)", text)
    return f"{match.group(1)}{match.group(2)}{match.group(3)}" if match else text


def _name_tokens(name: str) -> list[str]:
    return [t for t in re.split(r"[^a-z0-9é]+", name.lower()) if t]


def match_title(
    card: CardRef,
    variant: VariantKey,
    title: str,
    *,
    graded: bool = False,
) -> MatchDecision:
    """Judge a listing title against an exact card variant.

    Args:
        card: The catalogue card being valued.
        variant: The exact print variant being valued.
        title: The listing title.
        graded: ``True`` when valuing a graded card; raw cards are the default.

    Returns:
        The decision with every rejection reason found.
    """
    reasons: list[str] = []
    text = title.lower()
    own = card.name.lower()

    for token in _name_tokens(card.name):
        if token not in text:
            reasons.append("card name not in title")
            break

    junk = [m.group(0).lower() for m in _JUNK.finditer(text) if m.group(0).lower() not in own]
    if junk:
        reasons.append(f"lot, product or non-genuine term: {junk[0]}")
    for groups in _MULTI.findall(text):
        quantity = next((int(g) for g in groups if g), 1)
        if quantity > 1:
            reasons.append("multiple-quantity listing")
            break

    is_graded = bool(_GRADED.search(text))
    if is_graded and not graded:
        reasons.append("graded listing while valuing an ungraded card")
    if graded and not is_graded:
        reasons.append("ungraded listing while valuing a graded card")

    for code, pattern in _LANGUAGES.items():
        if code != variant.language and re.search(rf"\b({pattern})\b", text):
            reasons.append(f"different language: {code}")
            break

    wanted = _norm_number(card.number)
    slashed = _NUMBER_SLASH.findall(text)
    hashed = _NUMBER_HASH.findall(text)
    seen = {_norm_number(n) for n, _ in slashed} | {_norm_number(n) for n in hashed}
    if not seen:
        reasons.append("collector number not in title")
    elif wanted not in seen:
        reasons.append("different collector number")
    if card.number_total is not None:
        totals = {_norm_number(t) for n, t in slashed if _norm_number(n) == wanted}
        if totals and str(card.number_total) not in totals:
            reasons.append("different set total")

    has_first = bool(_FIRST_EDITION.search(text))
    if has_first != variant.first_edition:
        reasons.append("edition mismatch (1st edition)")
    if bool(_SHADOWLESS.search(text)) != variant.shadowless:
        reasons.append("edition mismatch (shadowless)")

    has_reverse = bool(_REVERSE.search(text))
    non_holo = bool(_NON_HOLO.search(text))
    has_holo = bool(_HOLO.search(text)) and not has_reverse and not non_holo
    multi_finish = sum((card.has_normal, card.has_holo, card.has_reverse)) > 1
    if variant.finish is Finish.REVERSE_HOLO:
        if not has_reverse:
            reasons.append("finish mismatch: title does not say reverse holo")
    elif has_reverse:
        reasons.append("finish mismatch: reverse holo listing")
    elif variant.finish is Finish.NORMAL and has_holo and multi_finish:
        reasons.append("finish mismatch: holo listing")
    elif variant.finish is Finish.HOLO and multi_finish and (non_holo or not has_holo):
        reasons.append("finish mismatch: title does not say holo")

    stamp = _OTHER_STAMPS.search(text)
    if stamp and stamp.group(0).lower() not in own:
        reasons.append(f"special print or altered card: {stamp.group(0).lower()}")

    return MatchDecision(accepted=not reasons, reasons=tuple(reasons))


def sold_search_url(card: CardRef, variant: VariantKey) -> str:
    """Build an eBay sold-and-completed search link for the user to open by hand.

    Args:
        card: The catalogue card.
        variant: The exact print variant.

    Returns:
        The URL. This service never requests it.
    """
    terms = [card.name, card.display_number]
    if variant.first_edition:
        terms.append('"1st edition"')
    if variant.shadowless:
        terms.append("shadowless")
    if variant.finish is Finish.REVERSE_HOLO:
        terms.append("reverse")
    negatives = ["lot", "proxy", "custom", "psa", "bgs", "cgc", "sgc", "graded", "japanese"]
    if variant.finish is not Finish.REVERSE_HOLO:
        negatives.append("reverse")
    if not variant.first_edition:
        negatives.append("1st")
    query = " ".join(terms) + " " + " ".join(f"-{n}" for n in negatives)
    params = {"_nkw": query, "LH_Sold": "1", "LH_Complete": "1", "_sop": "13"}
    return "https://www.ebay.com/sch/i.html?" + urlencode(params)
