import {
  IMAGE_FORMATS,
  type ImageFormat,
  imageWidths,
} from "@u1f4f7/core/image";
import type { ImageInfo } from "@u1f4f7/core/photo";
import sharp, { type Sharp } from "sharp";
import { readCamera } from "./camera.ts";
import { PhotoError } from "./errors.ts";

export interface ConvertedImage {
  width: number;
  format: ImageFormat;
  data: Buffer;
}

/** The first bytes of each file type we accept. */
const SIGNATURES = [
  [0xff, 0xd8, 0xff], // JPEG
  [0x89, 0x50, 0x4e, 0x47], // PNG
  [0x49, 0x49, 0x2a, 0x00], // TIFF, little-endian
  [0x4d, 0x4d, 0x00, 0x2a], // TIFF, big-endian
];

/** The tallest image that AVIF encoding allows. */
const MAX_HEIGHT = 16_384;

const encode: Record<ImageFormat, (image: Sharp) => Sharp> = {
  avif: (image) => image.avif({ quality: 60 }),
  jpeg: (image) => image.jpeg({ quality: 80, mozjpeg: true }),
};

/**
 * Checks an uploaded file and makes every size and format of it (IMG-1), one
 * at a time to limit memory use. Throws PhotoError if the file is unusable.
 */
export async function convert(original: Buffer): Promise<{
  info: ImageInfo;
  images: AsyncGenerator<ConvertedImage>;
}> {
  // Check the contents before any decoder sees them (IMG-7).
  if (!SIGNATURES.some((bytes) => bytes.every((b, i) => original[i] === b))) {
    throw new PhotoError("This file is not a JPEG, PNG, or TIFF image.");
  }
  const source = await prepare(original);

  const { data: tiny } = await source.image
    .clone()
    .resize({ width: 20 })
    .webp({ quality: 40 })
    .toBuffer({ resolveWithObject: true });

  return {
    info: {
      width: source.width,
      height: source.height,
      placeholder: `data:image/webp;base64,${tiny.toString("base64")}`,
      camera: source.camera,
    },
    images: generate(source.image, imageWidths(source.width)),
  };
}

/**
 * Decodes the file once, at the largest size needed, so the other sizes don't
 * each have to decode a huge original.
 *
 * Working from plain pixels also guarantees that no metadata, such as GPS
 * location, can reach a public file (IMG-3).
 */
async function prepare(original: Buffer) {
  try {
    const input = sharp(original, { failOn: "error" });
    const { autoOrient, exif } = await input.metadata();
    const { width, height } = autoOrient;
    const largest = Math.max(...imageWidths(width));
    if ((height / width) * largest > MAX_HEIGHT) {
      throw new PhotoError("This image is too tall for its width.");
    }

    const { data, info } = await input
      // Turn the pixels the right way up (IMG-2).
      .autoOrient()
      .resize({ width: largest })
      .flatten({ background: "white" })
      .toColourspace("srgb")
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { channels } = info;
    return {
      image: sharp(data, {
        raw: { width: info.width, height: info.height, channels },
      }),
      width,
      height,
      camera: readCamera(exif),
    };
  } catch (error) {
    if (error instanceof PhotoError) throw error;
    throw new PhotoError("This image is damaged or can't be read.", {
      cause: error,
    });
  }
}

async function* generate(
  image: Sharp,
  widths: number[],
): AsyncGenerator<ConvertedImage> {
  for (const width of widths) {
    for (const format of IMAGE_FORMATS) {
      const resized = image.clone().resize({ width });
      yield { width, format, data: await encode[format](resized).toBuffer() };
    }
  }
}
