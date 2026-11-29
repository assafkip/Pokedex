/** Is a sold-listing title a fair comparable for an exact card variant?
 *
 * A line-for-line port of `app/pricing/matcher.py`. Text rules only; biased
 * towards rejection, because one wrong comparable corrupts a median while one
 * missed comparable merely shrinks the sample.
 */

import type { Variant } from "@/lib/app";

export interface MatchCard {
  name: string;
  number: string;
  total: number | null;
  normal: boolean;
  holo: boolean;
  reverse: boolean;
}

export interface MatchDecision {
  accepted: boolean;
  reasons: string[];
}

const GRADED = /\b(psa|bgs|cgc|sgc|ace|tag|beckett|graded|slab(?:bed)?|gem\s*mint\s*10)\b/i;
const JUNK =
  /\b(lot|bundle|bulk|playset|collection|binder|choose|pick|proxy|proxies|replica|fake|custom|orica|reprint|digital|code\s*card|ptcgo|ptcgl|online\s*code|jumbo|oversized?|empty|box|booster|pack|sealed|deck|sleeves?|playmat|sticker|coin|metal|gold\s*plated|read\s*description|see\s*description)\b/gi;
const MULTI = /\b(\d+)\s*x\b|\bx\s*(\d+)\b|\b(\d+)\s*(?:cards|pcs|pieces|copies)\b/gi;
const LANGUAGES: Record<string, string> = {
  ja: "japanese|japan|jpn|jap",
  ko: "korean|kor",
  zh: "chinese|s-chinese|t-chinese",
  de: "german|deutsch",
  fr: "french|fran[cç]ais",
  it: "italian|italiano",
  es: "spanish|espa[nñ]ol",
  pt: "portuguese",
  en: "english",
};
const FIRST_EDITION = /\b(1st|first)\s*ed(?:ition)?\b/i;
const SHADOWLESS = /\bshadowless\b/i;
const REVERSE = /\b(reverse|rev)\s*(holo(?:foil)?|foil)?\b/i;
const HOLO = /\b(holo(?:foil|graphic)?|foil)\b/i;
const NON_HOLO = /\bnon[\s-]?holo(?:foil)?\b/i;
const NUMBER_SLASH = /\b([a-z]{0,3}\d{1,3}[a-z]?)\s*\/\s*([a-z]{0,3}\d{1,3})\b/gi;
const NUMBER_HASH = /#\s*([a-z]{0,3}\d{1,3}[a-z]?)\b/gi;
const OTHER_STAMPS =
  /\b(staff|prerelease|pre-release|stamped|stamp|league|winner|error|misprint|miscut|signed|autograph(?:ed)?|auto)\b/i;

function normNumber(value: string): string {
  const text = value.trim().toLowerCase();
  const match = /^([a-z]*)0*(\d+)([a-z]*)$/.exec(text);
  return match ? `${match[1]}${match[2]}${match[3]}` : text;
}

/** Judge a listing title against an exact card variant; every rejection reason is returned. */
export function matchTitle(
  card: MatchCard,
  variant: Variant,
  title: string,
  graded = false,
  language = "en",
): MatchDecision {
  const reasons: string[] = [];
  const text = title.toLowerCase();
  const own = card.name.toLowerCase();

  for (const token of own.split(/[^a-z0-9é]+/).filter(Boolean)) {
    if (!text.includes(token)) {
      reasons.push("card name not in title");
      break;
    }
  }

  const junk = [...text.matchAll(JUNK)].map((m) => m[0].toLowerCase()).filter((w) => !own.includes(w));
  if (junk.length) reasons.push(`lot, product or non-genuine term: ${junk[0]}`);
  for (const match of text.matchAll(MULTI)) {
    const quantity = parseInt(match[1] ?? match[2] ?? match[3] ?? "1", 10);
    if (quantity > 1) {
      reasons.push("multiple-quantity listing");
      break;
    }
  }

  const isGraded = GRADED.test(text);
  if (isGraded && !graded) reasons.push("graded listing while valuing an ungraded card");
  if (graded && !isGraded) reasons.push("ungraded listing while valuing a graded card");

  for (const [code, pattern] of Object.entries(LANGUAGES)) {
    if (code !== language && new RegExp(`\\b(${pattern})\\b`).test(text)) {
      reasons.push(`different language: ${code}`);
      break;
    }
  }

  const wanted = normNumber(card.number);
  const slashed = [...text.matchAll(NUMBER_SLASH)].map((m) => [m[1], m[2]] as const);
  const hashed = [...text.matchAll(NUMBER_HASH)].map((m) => m[1]);
  const seen = new Set([...slashed.map(([n]) => normNumber(n)), ...hashed.map(normNumber)]);
  if (!seen.size) reasons.push("collector number not in title");
  else if (!seen.has(wanted)) reasons.push("different collector number");
  if (card.total !== null) {
    const totals = slashed.filter(([n]) => normNumber(n) === wanted).map(([, t]) => normNumber(t));
    if (totals.length && !totals.includes(String(card.total))) reasons.push("different set total");
  }

  if (FIRST_EDITION.test(text) !== variant.first_edition) reasons.push("edition mismatch (1st edition)");
  if (SHADOWLESS.test(text) !== variant.shadowless) reasons.push("edition mismatch (shadowless)");

  const hasReverse = REVERSE.test(text);
  const nonHolo = NON_HOLO.test(text);
  const hasHolo = HOLO.test(text) && !hasReverse && !nonHolo;
  const multiFinish = [card.normal, card.holo, card.reverse].filter(Boolean).length > 1;
  if (variant.finish === "reverse_holo") {
    if (!hasReverse) reasons.push("finish mismatch: title does not say reverse holo");
  } else if (hasReverse) {
    reasons.push("finish mismatch: reverse holo listing");
  } else if (variant.finish === "normal" && hasHolo && multiFinish) {
    reasons.push("finish mismatch: holo listing");
  } else if (variant.finish === "holo" && multiFinish && (nonHolo || !hasHolo)) {
    reasons.push("finish mismatch: title does not say holo");
  }

  const stamp = OTHER_STAMPS.exec(text);
  if (stamp && !own.includes(stamp[0].toLowerCase())) {
    reasons.push(`special print or altered card: ${stamp[0].toLowerCase()}`);
  }
  return { accepted: reasons.length === 0, reasons };
}

/** An eBay sold-and-completed search link for the person to open; the app never fetches it. */
export function soldSearchUrl(card: MatchCard, variant: Variant): string {
  const display = card.total ? `${card.number}/${card.total}` : card.number;
  const terms = [card.name, display];
  if (variant.first_edition) terms.push('"1st edition"');
  if (variant.shadowless) terms.push("shadowless");
  if (variant.finish === "reverse_holo") terms.push("reverse");
  const negatives = ["lot", "proxy", "custom", "psa", "bgs", "cgc", "sgc", "graded", "japanese"];
  if (variant.finish !== "reverse_holo") negatives.push("reverse");
  if (!variant.first_edition) negatives.push("1st");
  const query = `${terms.join(" ")} ${negatives.map((n) => `-${n}`).join(" ")}`;
  const params = new URLSearchParams({ _nkw: query, LH_Sold: "1", LH_Complete: "1", _sop: "13" });
  return `https://www.ebay.com/sch/i.html?${params}`;
}
