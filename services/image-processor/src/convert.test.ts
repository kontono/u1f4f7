import { expect, test } from "bun:test";
import sharp from "sharp";
import { type ConvertedImage, convert } from "./convert.ts";
import { PhotoError } from "./errors.ts";

const solid = (width: number, height: number, background: string) =>
  sharp({ create: { width, height, channels: 3, background } });

async function convertAll(original: Buffer) {
  const { info, images } = await convert(original);
  const files: ConvertedImage[] = [];
  for await (const image of images) files.push(image);
  return { info, files };
}

/** The color of the pixel at a point, as red, green, and blue. */
async function pixel(image: Buffer, left: number, top: number) {
  const { data } = await sharp(image)
    .extract({ left, top, width: 1, height: 1 })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return [...data.subarray(0, 3)];
}

test("makes every size in every format, without upscaling", async () => {
  const { info, files } = await convertAll(
    await solid(1000, 500, "teal").jpeg().toBuffer(),
  );

  expect(info).toMatchObject({ width: 1000, height: 500, camera: {} });
  expect(info.placeholder.length).toBeLessThan(500);
  expect(files.map(({ width, format }) => `${width}.${format}`)).toEqual(
    [400, 800, 1000].flatMap((w) => [`${w}.avif`, `${w}.jpeg`]),
  );
  for (const { width, format, data } of files) {
    const actual = await sharp(data).metadata();
    expect(actual.width).toBe(width);
    expect(actual.height).toBe(width / 2);
    // sharp reports AVIF by the name of its container.
    expect(actual.format).toBe(format === "avif" ? "heif" : format);
  }
});

test("removes location and all other metadata, keeping camera details", async () => {
  const original = await solid(500, 400, "teal")
    .withIccProfile("p3")
    .withExif({
      IFD0: { Make: "FUJIFILM", Model: "X-T5", Artist: "Someone Private" },
      IFD2: {
        FNumber: "28/10",
        ExposureTime: "1/250",
        ISOSpeedRatings: "200",
        FocalLength: "23/1",
        LensModel: "XF23mmF1.4",
      },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 30/1 0/1" },
    })
    .jpeg()
    .toBuffer();
  expect(original.includes("Someone Private")).toBe(true);
  expect((await sharp(original).metadata()).icc).toBeDefined();

  const { info, files } = await convertAll(original);

  expect(info.camera).toEqual({
    camera: "FUJIFILM X-T5",
    lens: "XF23mmF1.4",
    focalLengthMm: 23,
    aperture: 2.8,
    shutterSeconds: 1 / 250,
    iso: 200,
  });
  const placeholder = Buffer.from(info.placeholder.split(",")[1]!, "base64");
  for (const data of [placeholder, ...files.map((file) => file.data)]) {
    const { exif, icc, xmp, iptc } = await sharp(data).metadata();
    expect({ exif, icc, xmp, iptc }).toEqual({
      exif: undefined,
      icc: undefined,
      xmp: undefined,
      iptc: undefined,
    });
    expect(data.includes("Someone Private")).toBe(false);
  }
});

test("turns rotated photos the right way up", async () => {
  // Stored sideways: the left half is red, and it belongs at the top.
  const original = await solid(600, 400, "blue")
    .composite([
      {
        input: await solid(300, 400, "red").png().toBuffer(),
        gravity: "west",
      },
    ])
    .withMetadata({ orientation: 6 })
    .jpeg()
    .toBuffer();
  const { info, files } = await convertAll(original);

  expect(info).toMatchObject({ width: 400, height: 600 });
  const image = files.find(({ format }) => format === "jpeg")!.data;
  const [topRed] = await pixel(image, 200, 50);
  const [bottomRed] = await pixel(image, 200, 550);
  expect(topRed).toBeGreaterThan(200);
  expect(bottomRed).toBeLessThan(50);
});

test("converts wide-gamut colors to sRGB", async () => {
  const original = await solid(100, 100, "rgb(200, 100, 50)")
    .withIccProfile("p3")
    .png()
    .toBuffer();
  // The numbers in the file differ from sRGB, or this would prove nothing.
  const stored = await sharp(original, { ignoreIcc: true }).raw().toBuffer();
  expect(Math.abs(stored[0]! - 200)).toBeGreaterThan(5);

  const { files } = await convertAll(original);
  const color = await pixel(
    files.find(({ format }) => format === "jpeg")!.data,
    50,
    50,
  );
  [200, 100, 50].forEach((expected, i) => {
    expect(Math.abs(color[i]! - expected)).toBeLessThanOrEqual(6);
  });
});

test("accepts PNG with transparency, 16-bit TIFF, grayscale, and CMYK", async () => {
  const transparent = sharp({
    create: {
      width: 50,
      height: 50,
      channels: 4,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    },
  });
  const png = await convertAll(await transparent.png().toBuffer());
  for (const { data } of png.files) {
    expect((await pixel(data, 25, 25)).every((c) => c > 250)).toBe(true);
  }

  const others = [
    solid(50, 50, "teal").toColourspace("rgb16").tiff(),
    solid(50, 50, "teal").grayscale().jpeg(),
    solid(50, 50, "teal").toColourspace("cmyk").jpeg(),
  ];
  for (const original of others) {
    const { files } = await convertAll(await original.toBuffer());
    expect(files).toHaveLength(2);
  }
});

test("rejects files that aren't photos, whatever they claim to be", async () => {
  const jpeg = await sharp(
    crypto.getRandomValues(Buffer.alloc(300 * 300 * 3)),
    {
      raw: { width: 300, height: 300, channels: 3 },
    },
  )
    .jpeg()
    .toBuffer();
  const unusable = {
    "not a JPEG, PNG, or TIFF": [
      Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>"),
      await solid(10, 10, "teal").webp().toBuffer(),
      Buffer.alloc(0),
    ],
    damaged: [
      jpeg.subarray(0, jpeg.length / 2),
      Buffer.concat([jpeg.subarray(0, 3), Buffer.from("not really")]),
    ],
    "too tall": [await solid(10, 17_000, "teal").png().toBuffer()],
  };
  for (const [reason, files] of Object.entries(unusable)) {
    for (const file of files) {
      const error = await convert(file).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(PhotoError);
      expect((error as Error).message).toContain(reason);
    }
  }
});
