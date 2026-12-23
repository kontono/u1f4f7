import type {
  CollectionList,
  CollectionWithPhotos,
  PhotoCollections,
  StartedUpload,
} from "@u1f4f7/core/api";
import {
  addedPhotoSchema,
  type Collection,
  collectionChangesSchema,
  newCollectionSchema,
  photoPositionSchema,
} from "@u1f4f7/core/collection";
import {
  CollectionNotFoundError,
  type CollectionStore,
  FeaturedCollectionError,
  LastCollectionError,
  type PhotoStore,
} from "@u1f4f7/core/db";
import {
  newPhotoSchema,
  type Photo,
  photoDetailsSchema,
} from "@u1f4f7/core/photo";
import { type Context, Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import type { PhotoFiles } from "./files.ts";

/** The part of the API Gateway event that says who is signed in. */
export interface Bindings {
  event?: {
    requestContext?: {
      authorizer?: { jwt?: { claims?: Record<string, unknown> } };
    };
  };
}

export interface Dependencies {
  photos: PhotoStore;
  collections: CollectionStore;
  files: PhotoFiles;
}

const notFound = (what: string) =>
  new HTTPException(404, { message: `This ${what} doesn't exist.` });

export function createApp({ photos, collections, files }: Dependencies) {
  const app = new Hono<{ Bindings: Bindings }>().basePath("/api");

  app.onError((error, c) => {
    if (error instanceof HTTPException) {
      return c.json({ message: error.message }, error.status);
    }
    if (
      error instanceof FeaturedCollectionError ||
      error instanceof LastCollectionError
    ) {
      return c.json({ message: error.message }, 409);
    }
    if (error instanceof CollectionNotFoundError) {
      return c.json({ message: error.message }, 404);
    }
    console.error(error);
    return c.json({ message: "Something went wrong. Try again." }, 500);
  });
  app.notFound((c) => c.json({ message: "Not found." }, 404));

  app.get("/health", (c) => c.json({ status: "ok" }));

  // API Gateway verifies the token before a request gets here (AUTH-3). This
  // makes sure a route it was not set up to protect fails closed.
  app.use(async (c, next) => {
    const id = c.env?.event?.requestContext?.authorizer?.jwt?.claims?.sub;
    if (typeof id !== "string") {
      throw new HTTPException(401, { message: "Sign in to continue." });
    }
    await next();
  });

  app.get("/collections", async (c) => {
    // The default collection is created the first time it's needed.
    let list = await collections.list();
    if (list.length === 0) {
      await collections.ensureDefault();
      list = await collections.list();
    }
    const featuredId = await collections.getFeaturedId();
    return c.json<CollectionList>({ collections: list, featuredId });
  });

  app.post("/collections", async (c) => {
    const input = await readBody(c, newCollectionSchema);
    return c.json<Collection>(await collections.create(input), 201);
  });

  app.get("/collections/:id", async (c) => {
    const id = c.req.param("id");
    const collection = await collections.get(id);
    if (!collection) throw notFound("collection");
    return c.json<CollectionWithPhotos>({
      collection,
      photos: await photos.listInCollection(id),
    });
  });

  app.patch("/collections/:id", async (c) => {
    const changes = await readBody(c, collectionChangesSchema);
    const collection = await collections.update(c.req.param("id"), changes);
    if (!collection) throw notFound("collection");
    return c.json<Collection>(collection);
  });

  app.post("/collections/:id/photos", async (c) => {
    const { photoId } = await readBody(c, addedPhotoSchema);
    if (!(await photos.addToCollection(photoId, c.req.param("id")))) {
      throw new HTTPException(404, {
        message: "This photo or collection doesn't exist.",
      });
    }
    return c.body(null, 204);
  });

  app.delete("/collections/:id/photos/:photoId", async (c) => {
    const { id, photoId } = c.req.param();
    await photos.removeFromCollection(photoId, id);
    return c.body(null, 204);
  });

  app.put("/collections/:id/photos/:photoId", async (c) => {
    const { afterId } = await readBody(c, photoPositionSchema);
    const { id, photoId } = c.req.param();
    if (!(await photos.move(id, photoId, afterId))) {
      throw new HTTPException(404, {
        message: "This photo is no longer in the collection.",
      });
    }
    return c.body(null, 204);
  });

  app.put("/settings/featured/:id", async (c) => {
    await collections.setFeatured(c.req.param("id"));
    return c.body(null, 204);
  });

  app.post("/photos", async (c) => {
    const photo = await photos.create(await readBody(c, newPhotoSchema));
    const upload = await files.createUpload(photo);
    return c.json<StartedUpload>({ photo, upload }, 201);
  });

  app.get("/photos/:id/collections", async (c) => {
    const id = c.req.param("id");
    const all = (await collections.list()).map((collection) => collection.id);
    return c.json<PhotoCollections>({
      collectionIds: await photos.collectionsWith(id, all),
    });
  });

  app.patch("/photos/:id", async (c) => {
    const details = await readBody(c, photoDetailsSchema);
    const photo = await photos.updateDetails(c.req.param("id"), details);
    if (!photo) throw notFound("photo");
    return c.json<Photo>(photo);
  });

  app.delete("/photos/:id", async (c) => {
    const photo = await photos.get(c.req.param("id"));
    if (photo) {
      // Files first: if this fails, the photo is still listed to try again.
      await files.delete(photo);
      await photos.delete(photo.id);
    }
    return c.body(null, 204);
  });

  return app;
}

interface Schema<T> {
  safeParse(value: unknown):
    | { success: true; data: T }
    | {
        success: false;
        error: { issues: { path: PropertyKey[]; message: string }[] };
      };
}

async function readBody<T>(c: Context, schema: Schema<T>): Promise<T> {
  const body: unknown = await c.req.json().catch(() => undefined);
  const result = schema.safeParse(body);
  if (result.success) return result.data;
  const [issue] = result.error.issues;
  const field = issue?.path.join(".");
  throw new HTTPException(400, {
    message: [field, issue?.message ?? "Invalid request"]
      .filter(Boolean)
      .join(": "),
  });
}
