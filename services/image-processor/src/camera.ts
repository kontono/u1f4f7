import { cameraSchema, type ImageInfo } from "@u1f4f7/core/photo";
import readExif from "exif-reader";

/**
 * Picks the camera details worth showing (IMG-4) from a photo's metadata.
 * Everything else, including location, is ignored. Cameras write all sorts of
 * values, so anything missing or odd is left out instead of failing the photo.
 */
export function readCamera(exif: Buffer | undefined): ImageInfo["camera"] {
  if (!exif) return {};
  let tags: ReturnType<typeof readExif>;
  try {
    tags = readExif(exif);
  } catch {
    return {};
  }

  const make = text(tags.Image?.Make);
  const model = text(tags.Image?.Model);
  const iso: unknown = tags.Photo?.ISOSpeedRatings;
  const found = {
    camera: cameraName(make, model),
    lens: text(tags.Photo?.LensModel),
    focalLengthMm: tags.Photo?.FocalLength,
    aperture: tags.Photo?.FNumber,
    shutterSeconds: tags.Photo?.ExposureTime,
    iso: Array.isArray(iso) ? iso[0] : iso,
  };
  return cameraSchema.parse(
    Object.fromEntries(
      Object.entries(found).filter(
        ([name, value]) =>
          value !== undefined &&
          cameraSchema.shape[name as keyof typeof found].safeParse(value)
            .success,
      ),
    ),
  );
}

/** Many models already start with the make, as in "Canon EOS R5". */
function cameraName(make?: string, model?: string): string | undefined {
  if (!make || !model) return model ?? make;
  const brand = make.split(" ")[0]!.toLowerCase();
  return model.toLowerCase().startsWith(brand) ? model : `${make} ${model}`;
}

function text(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  // Fixed-length fields are padded with null characters.
  return value.split("\0")[0]!.trim() || undefined;
}
