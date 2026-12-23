/**
 * Runs the whole API against DynamoDB Local, with a stand-in for S3. Run with
 * `bun run test:integration`.
 */
import { beforeEach, expect, test } from "bun:test";
import type {
  CollectionList,
  CollectionWithPhotos,
  PhotoCollections,
  StartedUpload,
} from "@u1f4f7/core/api";
import { CollectionStore, PhotoStore } from "@u1f4f7/core/db";
import { createLocalDb, createLocalTable } from "@u1f4f7/core/db/local";
import { type Bindings, createApp } from "../src/app.ts";

const env: Bindings = {
  event: { requestContext: { authorizer: { jwt: { claims: { sub: "a" } } } } },
};
const db = createLocalDb();
let app: ReturnType<typeof createApp>;
let photos: PhotoStore;
let deleted: string[];
let storageError: Error | undefined;

beforeEach(async () => {
  const tableName = `test-${crypto.randomUUID()}`;
  await createLocalTable(db, tableName);
  deleted = [];
  storageError = undefined;
  photos = new PhotoStore(db, tableName);
  app = createApp({
    photos,
    collections: new CollectionStore(db, tableName),
    files: {
      createUpload: async ({ id }) => ({ url: "https://s3", fields: { id } }),
      delete: async ({ id }) => {
        if (storageError) throw storageError;
        deleted.push(id);
      },
    },
  });
});

async function call<T>(method: string, path: string, body?: unknown) {
  const init = {
    method,
    ...(body !== undefined && { body: JSON.stringify(body) }),
  };
  const response = await app.request(`/api${path}`, init, env);
  const text = await response.text();
  return {
    status: response.status,
    data: (text ? JSON.parse(text) : undefined) as T,
  };
}

test("an empty site starts with the default collection", async () => {
  const { data } = await call<CollectionList>("GET", "/collections");
  expect(data.collections).toMatchObject([{ id: "untitled" }]);
  expect(data.featuredId).toBeUndefined();
});

test("a collection can be created, filled, published, and featured", async () => {
  const created = await call<{ id: string }>("POST", "/collections", {
    title: "Iceland",
  });
  expect(created.status).toBe(201);
  const { id } = created.data;

  const added = await call<StartedUpload>("POST", "/photos", {
    fileName: "beach.jpg",
    contentType: "image/jpeg",
    collectionIds: [id],
  });
  expect(added.status).toBe(201);
  const { photo, upload } = added.data;
  expect(upload.fields).toEqual({ id: photo.id });

  await call("PATCH", `/photos/${photo.id}`, { alt: "Black sand" });
  const shown = await call<CollectionWithPhotos>("GET", `/collections/${id}`);
  expect(shown.data.photos).toMatchObject([
    { id: photo.id, alt: "Black sand" },
  ]);

  const second = await call<StartedUpload>("POST", "/photos", {
    fileName: "ice.jpg",
    contentType: "image/jpeg",
    collectionIds: [id],
  });
  const moved = await call("PUT", `/collections/${id}/photos/${photo.id}`, {
    afterId: null,
  });
  expect(moved.status).toBe(204);
  await call("PATCH", `/collections/${id}`, { title: "Iceland 2026" });
  const changed = await call<CollectionWithPhotos>("GET", `/collections/${id}`);
  expect(changed.data.collection).toMatchObject({
    title: "Iceland 2026",
    slug: "iceland",
  });
  expect(changed.data.photos.map((p) => p.id)).toEqual([
    photo.id,
    second.data.photo.id,
  ]);

  expect((await call("PUT", `/settings/featured/${id}`)).status).toBe(409);
  await call("PATCH", `/collections/${id}`, { status: "published" });
  expect((await call("PUT", `/settings/featured/${id}`)).status).toBe(204);
  const { data } = await call<CollectionList>("GET", "/collections");
  expect(data.featuredId).toBe(id);
  const refused = await call("PATCH", `/collections/${id}`, {
    status: "draft",
  });
  expect(refused.status).toBe(409);
});

test("a photo is only forgotten once its files are deleted", async () => {
  await call("GET", "/collections");
  const { data } = await call<StartedUpload>("POST", "/photos", {
    fileName: "a.png",
    contentType: "image/png",
    collectionIds: ["untitled"],
  });
  const { id } = data.photo;

  storageError = new Error("S3 is unavailable (expected in this test)");
  expect((await call("DELETE", `/photos/${id}`)).status).toBe(500);
  expect(await photos.get(id)).toBeDefined();

  storageError = undefined;
  expect((await call("DELETE", `/photos/${id}`)).status).toBe(204);
  expect(deleted).toEqual([id]);
  expect(await photos.get(id)).toBeUndefined();
  expect((await call("DELETE", `/photos/${id}`)).status).toBe(204);
});

test("a photo's collections can be changed", async () => {
  await call("GET", "/collections");
  const created = await call<{ id: string }>("POST", "/collections", {
    title: "Street",
  });
  const street = created.data.id;
  const { data } = await call<StartedUpload>("POST", "/photos", {
    fileName: "a.png",
    contentType: "image/png",
    collectionIds: ["untitled"],
  });
  const photoId = data.photo.id;
  const chosen = async () =>
    (await call<PhotoCollections>("GET", `/photos/${photoId}/collections`)).data
      .collectionIds;

  const added = await call("POST", `/collections/${street}/photos`, {
    photoId,
  });
  expect(added.status).toBe(204);
  expect(await chosen()).toEqual([street, "untitled"]);

  const remove = (id: string) =>
    call("DELETE", `/collections/${id}/photos/${photoId}`);
  expect((await remove("untitled")).status).toBe(204);
  expect((await remove(street)).status).toBe(409);
  expect(await chosen()).toEqual([street]);
});

test("bad requests explain what's wrong", async () => {
  const missing = crypto.randomUUID();
  const file = { fileName: "a.gif", contentType: "image/gif" };
  const cases = [
    [400, "POST", "/collections", { title: " " }],
    [400, "POST", "/collections", undefined],
    [400, "POST", "/photos", { ...file, collectionIds: ["untitled"] }],
    [
      404,
      "POST",
      "/photos",
      { ...file, contentType: "image/png", collectionIds: [missing] },
    ],
    [404, "GET", `/collections/${missing}`, undefined],
    [404, "PATCH", `/collections/${missing}`, { status: "draft" }],
    [400, "PATCH", `/collections/${missing}`, {}],
    [404, "POST", `/collections/${missing}/photos`, { photoId: missing }],
    [400, "POST", `/collections/${missing}/photos`, {}],
    [404, "PATCH", `/photos/${missing}`, { alt: "x" }],
    [
      404,
      "PUT",
      `/collections/${missing}/photos/${missing}`,
      { afterId: null },
    ],
    [400, "PUT", `/collections/${missing}/photos/${missing}`, {}],
  ] as const;
  for (const [status, method, path, body] of cases) {
    const response = await call<{ message: string }>(method, path, body);
    expect([path, response.status]).toEqual([path, status]);
    expect(response.data.message.length).toBeGreaterThan(5);
  }
});
