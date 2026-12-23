import { expect, test } from "bun:test";
import { bottomRank, rankBetween, topRank } from "./rank.ts";

test("newer items rank higher", () => {
  const older = topRank(new Date("2026-01-01T00:00:00.000Z"));
  const newer = topRank(new Date("2026-01-01T00:00:00.001Z"));
  expect(newer > older).toBe(true);
});

test.each([
  ["3", "1", "2"],
  ["2", "1", "15"],
  ["1", undefined, "05"],
])("between %p and %p is %p", (above, below, expected) => {
  expect(rankBetween(above, below)).toBe(expected);
});

test("there is always room for another move into the same place", () => {
  const above = topRank(new Date("2026-01-01T00:00:00.001Z"));
  const below = topRank(new Date("2026-01-01T00:00:00.000Z"));

  let fromBelow = below;
  let fromAbove = above;
  let bottom = below;
  for (let i = 0; i < 200; i++) {
    const up = rankBetween(above, fromBelow);
    expect(up > fromBelow && up < above).toBe(true);
    fromBelow = up;

    const down = rankBetween(fromAbove, below);
    expect(down > below && down < fromAbove).toBe(true);
    fromAbove = down;

    const lower = rankBetween(bottom);
    expect(lower < bottom).toBe(true);
    bottom = lower;
  }
});

test("items can be added to the bottom again and again", () => {
  let last = topRank(new Date("2026-01-01T00:00:00.000Z"));
  const { length } = last;
  for (let i = 0; i < 5000; i++) {
    const next = bottomRank(last);
    expect(next < last).toBe(true);
    last = next;
  }
  // Ranks are part of a key, which has a size limit.
  expect(last).toHaveLength(length);
});

test.each(["5", "05", "0000000000000000001", "00000000000000000000001"])(
  "there is room below %p",
  (last) => {
    const rank = bottomRank(last);
    expect(rank < last).toBe(true);
    expect(rankBetween(last, rank) > rank).toBe(true);
  },
);

test.each([
  ["1", "2"],
  ["1", "1"],
  ["10", "1"],
  ["1", "x"],
])("ranks %p and %p are rejected", (above, below) => {
  expect(() => rankBetween(above, below)).toThrow(RangeError);
});
