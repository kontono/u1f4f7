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

export const collectionStatusSchema = z.strictObject({ status });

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
