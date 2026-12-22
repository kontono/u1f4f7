import { expect, test } from "bun:test";
import sharp from "sharp";
import { readCamera } from "./camera.ts";

async function exif(IFD0: Record<string, string>, IFD2 = {}) {
  const image = await sharp({
    create: { width: 1, height: 1, channels: 3, background: "teal" },
  })
    .withExif({ IFD0, IFD2 })
    .jpeg()
    .toBuffer();
  return (await sharp(image).metadata()).exif;
}

test.each([
  [{ Make: "Canon", Model: "Canon EOS R5" }, "Canon EOS R5"],
  [{ Make: "NIKON CORPORATION", Model: "NIKON Z 8" }, "NIKON Z 8"],
  [{ Make: "SONY", Model: "ILCE-7M4" }, "SONY ILCE-7M4"],
  [{ Model: "X100V" }, "X100V"],
])("%j is named %p", async (tags, expected) => {
  expect(readCamera(await exif(tags)).camera).toBe(expected);
});

test("impossible values are left out without losing the rest", async () => {
  const camera = readCamera(
    await exif({ Model: "X100V" }, { FNumber: "0/1", FocalLength: "23/1" }),
  );
  expect(camera).toEqual({ camera: "X100V", focalLengthMm: 23 });
});

test("missing or damaged metadata is ignored", () => {
  expect(readCamera(undefined)).toEqual({});
  expect(readCamera(Buffer.from("not exif"))).toEqual({});
});
