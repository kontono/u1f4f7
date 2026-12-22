/** How image files are named and sized. The processor writes them; the site links to them. */

/** The file types an admin can upload (PHO-1). */
export const UPLOAD_TYPES = ["image/jpeg", "image/png", "image/tiff"] as const;

/** The largest file an admin can upload (PHO-1). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** AVIF for nearly everyone; JPEG for old browsers and link previews. */
export const IMAGE_FORMATS = ["avif", "jpeg"] as const;
export type ImageFormat = (typeof IMAGE_FORMATS)[number];

const WIDTHS = [400, 800, 1200, 1600, 2400];

/**
 * The widths that exist for a photo (IMG-1). A photo narrower than the largest
 * size also gets one at its own width, so nothing is upscaled or lost.
 */
export function imageWidths(photoWidth: number): number[] {
  const largest = Math.min(photoWidth, Math.max(...WIDTHS));
  return [...WIDTHS.filter((width) => width < largest), largest];
}

/** The S3 key of an image file. With a leading slash, it is also the URL path. */
export function imageKey(
  photo: { id: string; version: number },
  width: number,
  format: ImageFormat,
): string {
  return `images/${photo.id}/${photo.version}/${width}.${format}`;
}
