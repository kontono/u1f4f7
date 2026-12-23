import { expect, test } from "bun:test";
import { applyMove, moveTo } from "./order.ts";

const items = ["a", "b", "c", "d"].map((id) => ({ id }));

test.each([
  ["a", "c", "bcad"],
  ["a", "d", "bcda"],
  ["d", "a", "dabc"],
  ["c", "b", "acbd"],
])("dropping %s on %s gives %s", (photoId, targetId, expected) => {
  const move = moveTo(items, photoId, targetId)!;
  const moved = applyMove(items, move);

  expect(moved.map(({ id }) => id).join("")).toBe(expected);
  // The server may already have the new order while the move is still pending.
  expect(applyMove(moved, move)).toEqual(moved);
});

test("nothing moves without a different place to go", () => {
  expect(moveTo(items, "a", "a")).toBeUndefined();
  expect(moveTo(items, "a", "gone")).toBeUndefined();
  expect(applyMove(items, { photoId: "gone", afterId: null })).toBe(items);
  expect(applyMove(items, { photoId: "a", afterId: "gone" })).toBe(items);
});
