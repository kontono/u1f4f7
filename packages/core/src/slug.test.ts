import { expect, test } from "bun:test";
import { slugify } from "./slug.ts";

test.each([
  ["Street Photography", "street-photography"],
  ["  Black & White  ", "black-white"],
  ["São Paulo, 2026", "sao-paulo-2026"],
  ["Winter’s End", "winters-end"],
  ["📷", ""],
])("slugify(%p) is %p", (title, slug) => {
  expect(slugify(title)).toBe(slug);
});
