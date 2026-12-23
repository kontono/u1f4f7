import { z } from "zod";

/**
 * The collection for photos that don't belong anywhere else. It always exists,
 * so every photo can be in at least one collection (COL-9).
 */
export const DEFAULT_COLLECTION_ID = "untitled";

export const collectionIdSchema = z.union([
  z.literal(DEFAULT_COLLECTION_ID),
  z.uuid(),
]);

const title = z.string().trim().min(1).max(200);
const status = z.enum(["draft", "published"]);

export const newCollectionSchema = z.strictObject({ title });
export type NewCollection = z.infer<typeof newCollectionSchema>;

/** What an admin can change. Fields left out stay as they are. */
export const collectionChangesSchema = z
  .strictObject({ title, status })
  .partial()
  .refine((changes) => Object.values(changes).some((v) => v !== undefined), {
    error: "Provide a title or a status.",
  });
export type CollectionChanges = z.infer<typeof collectionChangesSchema>;

/** Which photo to add to a collection. */
export const addedPhotoSchema = z.strictObject({ photoId: z.uuid() });

/** Where to move a photo: right after another one, or null for the top. */
export const photoPositionSchema = z.strictObject({
  afterId: z.uuid().nullable(),
});

export const collectionSchema = z.object({
  id: collectionIdSchema,
  title,
  slug: z
    .string()
    .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/)
    .max(100),
  description: z.string().trim().max(2000),
  status,
  createdAt: z.iso.datetime(),
});
export type Collection = z.infer<typeof collectionSchema>;
