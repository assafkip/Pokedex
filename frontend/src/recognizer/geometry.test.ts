import { describe, expect, it } from "vitest";

import { aspectRatio, isPlausibleCard, isSideways, orderCorners, polygonArea, type Point } from "@/recognizer/geometry";

const card: Point[] = [[100, 100], [163, 100], [163, 188], [100, 188]];

describe("card geometry", () => {
  it("orders corners TL, TR, BR, BL whatever the input order", () => {
    expect(orderCorners([card[2], card[0], card[3], card[1]])).toEqual(card);
  });

  it("normalises a sideways card to portrait", () => {
    const sideways: Point[] = [[0, 0], [88, 0], [88, 63], [0, 63]];
    const ordered = orderCorners(sideways);
    expect(Math.hypot(ordered[1][0] - ordered[0][0], ordered[1][1] - ordered[0][1])).toBe(63);
    expect(isSideways(ordered)).toBe(true);
    expect(aspectRatio(sideways)).toBeCloseTo(63 / 88, 5);
  });

  it("measures area and aspect", () => {
    expect(polygonArea(card)).toBe(63 * 88);
    expect(aspectRatio(card)).toBeCloseTo(0.716, 3);
  });

  it("accepts cards and rejects small, square or skewed shapes", () => {
    const frame = 300 * 300;
    expect(isPlausibleCard(card, frame)).toBe(true);
    expect(isPlausibleCard(card, 1000 * 1000)).toBe(false); // under 5% of the frame
    expect(isPlausibleCard([[0, 0], [100, 0], [100, 100], [0, 100]], frame)).toBe(false);
    expect(isPlausibleCard([[100, 100], [163, 100], [253, 188], [190, 188]], frame)).toBe(false);
    expect(isPlausibleCard(card, 0)).toBe(false);
  });
});
