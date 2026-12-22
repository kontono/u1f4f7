import { expect, test } from "bun:test";
import { newPhotoSchema, photoDetailsSchema, photoSchema } from "./photo.ts";

const base = {
  id: "0b8f1c1e-6a53-4c0e-9d57-3f1f6f0f2a11",
  fileName: "beach.jpg",
  contentType: "image/jpeg",
  title: "",
  caption: "",
  alt: "",
  version: 1,
  createdAt: "2026-12-22T14:30:00.000Z",
};
const image = {
  width: 6000,
  height: 4000,
  placeholder: "data:image/webp;base64,AAAA",
  camera: { iso: 200 },
};

test.each([
  [{ status: "uploading" }, true],
  [{ status: "ready", ...image }, true],
  [{ status: "ready" }, false],
  [{ status: "ready", ...image, width: 0 }, false],
  [{ status: "failed", failureReason: "The file is damaged." }, true],
  [{ status: "failed" }, false],
  [{ status: "archived" }, false],
])("photo with %j is valid: %p", (fields, valid) => {
  expect(photoSchema.safeParse({ ...base, ...fields }).success).toBe(valid);
});

const other = "7d5f1c7e-90a3-4f7e-8d0c-3f7b2f0f9b22";
const file = { fileName: "a.tif", contentType: "image/tiff" };

test.each([
  [{ ...file, collectionIds: ["untitled"] }, true],
  [{ ...file, collectionIds: ["untitled", other] }, true],
  [{ ...file, collectionIds: [] }, false],
  [{ ...file, collectionIds: [other, other] }, false],
  [file, false],
  [
    { fileName: "a.svg", contentType: "image/svg+xml", collectionIds: [other] },
    false,
  ],
  [{ ...file, fileName: " ", collectionIds: [other] }, false],
  [{ ...file, collectionIds: [other], status: "ready" }, false],
])("new photo %j is valid: %p", (input, valid) => {
  expect(newPhotoSchema.safeParse(input).success).toBe(valid);
});

test("details are trimmed, optional, and limited to editable fields", () => {
  expect(photoDetailsSchema.parse({ title: "  Beach " })).toEqual({
    title: "Beach",
  });
  expect(photoDetailsSchema.safeParse({}).success).toBe(false);
  expect(photoDetailsSchema.safeParse({ title: undefined }).success).toBe(
    false,
  );
  expect(photoDetailsSchema.safeParse({ version: 2 }).success).toBe(false);
});
