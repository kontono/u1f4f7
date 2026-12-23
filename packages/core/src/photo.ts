import { z } from "zod";
import { collectionIdSchema } from "./collection.ts";
import { UPLOAD_TYPES } from "./image.ts";

const title = z.string().trim().max(200);
const caption = z.string().trim().max(2000);
const alt = z.string().trim().max(1000);

const file = {
  fileName: z.string().trim().min(1).max(255),
  contentType: z.enum(UPLOAD_TYPES),
};

/** What the API needs to start an upload. */
export const newPhotoSchema = z.strictObject({
  ...file,
  /** Every photo belongs to at least one collection (COL-9). */
  collectionIds: z
    .array(collectionIdSchema)
    .min(1)
    .max(20)
    .refine((ids) => new Set(ids).size === ids.length, {
      error: "List each collection only once.",
    }),
});
export type NewPhoto = z.infer<typeof newPhotoSchema>;

/** The text an admin can edit (PHO-4). Fields left out are not changed. */
export const photoDetailsSchema = z
  .strictObject({ title, caption, alt })
  .partial()
  .refine((details) => Object.values(details).some((v) => v !== undefined), {
    error: "Provide at least one of title, caption, or alt.",
  });
export type PhotoDetails = z.infer<typeof photoDetailsSchema>;

/** Selected camera details (IMG-4). Location is deliberately not among them. */
export const cameraSchema = z.object({
  camera: z.string().max(200).optional(),
  lens: z.string().max(200).optional(),
  focalLengthMm: z.number().positive().optional(),
  aperture: z.number().positive().optional(),
  shutterSeconds: z.number().positive().optional(),
  iso: z.number().int().positive().optional(),
});

/** What the image processor learns about a photo. */
export const imageInfoSchema = z.object({
  /** Size in pixels after rotation, before resizing. */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  /** Tiny blurred preview, small enough to include in the page. */
  placeholder: z.string().startsWith("data:image/").max(4000),
  camera: cameraSchema,
});
export type ImageInfo = z.infer<typeof imageInfoSchema>;

/** Shown to the admin, so it must be readable (PHO-3). */
export const failureReasonSchema = z.string().min(1).max(500);

const base = z.object({
  id: z.uuid(),
  ...file,
  title,
  caption,
  alt,
  /** Part of the image URLs. Goes up when the resized files are replaced. */
  version: z.number().int().positive(),
  /** When the upload started, not when the photo was taken. */
  createdAt: z.iso.datetime(),
});

/** A photo. Its status decides which other fields exist (PHO-2). */
export const photoSchema = z.discriminatedUnion("status", [
  base.extend({ status: z.literal("uploading") }),
  base.extend({ status: z.literal("processing") }),
  base.extend({ status: z.literal("ready"), ...imageInfoSchema.shape }),
  base.extend({
    status: z.literal("failed"),
    failureReason: failureReasonSchema,
  }),
]);
export type Photo = z.infer<typeof photoSchema>;

/** A photo whose resized files exist, so it can be shown. */
export type ReadyPhoto = Extract<Photo, { status: "ready" }>;

export function isReady(photo: Photo): photo is ReadyPhoto {
  return photo.status === "ready";
}
