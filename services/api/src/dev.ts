/**
 * Runs the whole back end locally: the API, uploads, and image processing.
 * DynamoDB runs in Docker, and a temporary folder stands in for S3.
 */
import { mkdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CollectionStore, PhotoStore } from "@u1f4f7/core/db";
import { createLocalDb, createLocalTable } from "@u1f4f7/core/db/local";
import { MAX_UPLOAD_BYTES } from "@u1f4f7/core/image";
import { createHandler } from "@u1f4f7/image-processor/handler";
import { type Bindings, createApp } from "./app.ts";
import { imageKeys } from "./files.ts";

const TABLE_NAME = "dev";
const ORIGINALS = join(tmpdir(), "u1f4f7-dev/originals");
const PUBLIC = join(tmpdir(), "u1f4f7-dev/public");
await mkdir(ORIGINALS, { recursive: true });
await mkdir(PUBLIC, { recursive: true });

const db = createLocalDb();
await createLocalTable(db, TABLE_NAME);
const photos = new PhotoStore(db, TABLE_NAME);

const deleteImages = async (keys: string[]) => {
  for (const key of keys) await rm(join(PUBLIC, key), { force: true });
};

const app = createApp({
  photos,
  collections: new CollectionStore(db, TABLE_NAME),
  files: {
    createUpload: async ({ id }) => ({
      url: "/api/dev/upload",
      fields: { key: id },
    }),
    async delete(photo) {
      await deleteImages(imageKeys(photo));
      await rm(join(ORIGINALS, photo.id), { force: true });
    },
  },
});

const processImages = createHandler({
  photos,
  storage: {
    async readOriginal(key) {
      const file = Bun.file(join(ORIGINALS, key));
      if (!(await file.exists())) return undefined;
      return Buffer.from(await file.arrayBuffer());
    },
    async writeImage(key, data) {
      await Bun.write(join(PUBLIC, key), data);
    },
    deleteImages,
  },
});

/** Processes one photo at a time, as the queue would. */
let queue = Promise.resolve();
function enqueue(key: string) {
  const body = JSON.stringify({ Records: [{ s3: { object: { key } } }] });
  const event = { Records: [{ body }] } as Parameters<typeof processImages>[0];
  queue = queue.then(() => processImages(event)).catch(console.error);
}

/** Stands in for S3's form upload. */
async function receiveUpload(request: Request): Promise<Response> {
  const form = await request.formData();
  const key = form.get("key");
  const file = form.get("file");
  const known = typeof key === "string" && (await photos.get(key));
  if (!known || !(file instanceof Blob) || file.size > MAX_UPLOAD_BYTES) {
    return new Response("Upload refused", { status: 403 });
  }
  await Bun.write(join(ORIGINALS, known.id), file);
  enqueue(known.id);
  return new Response(null, { status: 204 });
}

/** Stands in for API Gateway, with an admin who is always signed in. */
const env: Bindings = {
  event: {
    requestContext: { authorizer: { jwt: { claims: { sub: "dev" } } } },
  },
};

const server = Bun.serve({
  hostname: "localhost",
  port: 3001,
  routes: {
    "/api/dev/upload": { POST: receiveUpload },
    "/images/:id/:version/:file": async ({ params }) => {
      const { id, version, file } = params;
      // Names can't contain "/", so they can't lead outside the folder.
      if ([id, version, file].some((name) => /[/\\]|^\.+$/.test(name))) {
        return new Response("Not found", { status: 404 });
      }
      const image = Bun.file(join(PUBLIC, "images", id, version, file));
      return (await image.exists())
        ? new Response(image)
        : new Response("Not found", { status: 404 });
    },
  },
  fetch: (request) => app.fetch(request, env),
});

console.log(`API: ${server.url}api/health`);
