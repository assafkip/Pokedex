import { describe, expect, it, vi } from "vitest";

vi.mock("@/recognizer/detect", () => ({ CARD_HEIGHT: 880, CARD_WIDTH: 630 }));

import { decide, numberKey, type Candidate } from "@/recognizer/recognize";
import type { IndexedCard } from "@/recognizer/search";

const card = (id: string, name: string, number: string): IndexedCard => ({
  id, lang: "en", name, set_id: id.split("-")[0], set_name: "Set", number, total: 100, year: 2020,
  rarity: null, normal: true, holo: false, reverse: false, first_edition: false, image: null,
});
const c = (id: string, name: string, number: string, visual: number, numberAgrees = false): Candidate =>
  ({ card: card(id, name, number), visual, numberAgrees });
const read = (number: string | null) => ({ rawText: "", number, total: 100, setCode: null, confidence: 0.9 });

describe("decide", () => {
  it("is exact only with a strong picture match and an agreeing number", () => {
    expect(decide([c("a-7", "Pikachu", "7", 0.97, true), c("b-9", "Eevee", "9", 0.7)], read("7")).status).toBe("exact");
    expect(decide([c("a-7", "Pikachu", "7", 0.97)], read(null)).status).toBe("needs_confirmation");
    expect(decide([c("a-7", "Pikachu", "7", 0.8, true)], read("7")).status).toBe("needs_confirmation");
  });

  it("never lets a misread number promote a visually distant card", () => {
    // The measured server failure: number read as "1", true card 081 at 0.99, card 001 at 0.64.
    const out = decide([c("s-81", "Wattrel", "81", 0.99), c("s-1", "Hoppip", "1", 0.64, true)], read("1"));
    expect(out.match?.card.id).toBe("s-81");
    expect(out.status).toBe("needs_confirmation");
    expect(out.reasons.join(" ")).toContain("does not match");
  });

  it("uses the number to choose between printings of the same artwork", () => {
    const out = decide(
      [c("base1-4", "Charizard", "4", 0.962), c("base4-4", "Charizard", "4", 0.96), c("lc-3", "Charizard", "3", 0.95, true)],
      read("3"),
    );
    expect(out.match?.card.id).toBe("lc-3");
    expect(out.status).toBe("exact");
  });

  it("reports ambiguity instead of guessing between look-alike printings", () => {
    const tied = [c("base1-4", "Charizard", "4", 0.962, true), c("base4-4", "Charizard", "4", 0.96, true)];
    expect(decide(tied, read("4")).status).toBe("ambiguous");
    const unread = [c("base1-4", "Charizard", "4", 0.962), c("base4-4", "Charizard", "4", 0.96)];
    expect(decide(unread, read(null)).status).toBe("ambiguous");
  });

  it("gives no identity for a weak best match", () => {
    expect(decide([c("a-7", "Pikachu", "7", 0.4)], read(null)).status).toBe("not_identified");
    expect(decide([], null).match).toBeNull();
  });

  it("normalises collector numbers", () => {
    expect(numberKey("025")).toBe("25");
    expect(numberKey(" tg01 ")).toBe("TG01");
  });
});
