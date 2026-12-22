import { expect, test } from "bun:test";
import { imageKey, imageWidths } from "./image.ts";

test.each([
  [6000, [400, 800, 1200, 1600, 2400]],
  [2400, [400, 800, 1200, 1600, 2400]],
  [1000, [400, 800, 1000]],
  [400, [400]],
  [120, [120]],
])("a photo %p px wide gets widths %p", (width, expected) => {
  expect(imageWidths(width)).toEqual(expected);
});

test("keys include the photo, version, width, and format", () => {
  expect(imageKey({ id: "abc", version: 2 }, 800, "avif")).toBe(
    "images/abc/2/800.avif",
  );
});
