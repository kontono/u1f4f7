/**
 * Runs the photo store against DynamoDB Local. Run with
 * `bun run test:integration`; `bun test` skips it because it needs Docker.
 */
import { DeleteTableCommand } from "@aws-sdk/client-dynamodb";
import { afterEach, beforeEach, expect, test } from "bun:test";
import { DeleteCommand, GetCommand, QueryCommand } from "@aws-sdk/lib-dynamodb";
import { DEFAULT_COLLECTION_ID } from "../src/collection.ts";
import {
  CollectionNotFoundError,
  CollectionStore,
  FeaturedCollectionError,
  InvalidCursorError,
  LastCollectionError,
  PhotoStore,
} from "../src/db/index.ts";
import type { ImageInfo, NewPhoto } from "../src/photo.ts";
import { createLocalDb, createLocalTable } from "../src/db/local.ts";

const file = { fileName: "beach.jpg", contentType: "image/jpeg" } as const;
const upload: NewPhoto = { ...file, collectionIds: [DEFAULT_COLLECTION_ID] };
const info: ImageInfo = {
  width: 6000,
  height: 4000,
  placeholder: "data:image/webp;base64,AAAA",
  camera: { camera: "X-T5", iso: 200, lens: undefined },
};
const missing = crypto.randomUUID();

const table = { db: createLocalDb(), tableName: "" };
let photos: PhotoStore;
let collections: CollectionStore;
let clock: number;

beforeEach(async () => {
  table.tableName = `test-${crypto.randomUUID()}`;
  await createLocalTable(table.db, table.tableName);
  clock = Date.parse("2026-01-01T00:00:00Z");
  const now = () => new Date(clock);
  photos = new PhotoStore(table.db, table.tableName, now);
  collections = new CollectionStore(table.db, table.tableName, now);
  await collections.ensureDefault();
});
afterEach(async () => {
  await table.db.send(new DeleteTableCommand({ TableName: table.tableName }));
});

const remove = (id: string) =>
  table.db.send(
    new DeleteCommand({
      TableName: table.tableName,
      Key: { PK: `PHOTO#${id}`, SK: "META" },
    }),
  );

/** The default collection's memberships in display order. */
async function inOrder() {
  const { Items = [] } = await table.db.send(
    new QueryCommand({
      TableName: table.tableName,
      IndexName: "GSI1",
      KeyConditionExpression: "GSI1PK = :collection",
      ExpressionAttributeValues: {
        ":collection": `COL#${DEFAULT_COLLECTION_ID}`,
      },
      ScanIndexForward: false,
    }),
  );
  return Items.map((item) => ({
    id: (item.SK as string).replace("PHOTO#", ""),
    rank: item.rank as string,
  }));
}

test("the default collection is created once", async () => {
  const before = await collections.get(DEFAULT_COLLECTION_ID);
  clock += 1000;
  await collections.ensureDefault();

  expect(before).toMatchObject({ title: "Untitled", status: "draft" });
  expect(await collections.get(DEFAULT_COLLECTION_ID)).toEqual(before);
});

test("a photo can't be created without an existing collection", async () => {
  await expect(photos.create({ ...file, collectionIds: [] })).rejects.toThrow();
  await expect(
    photos.create({ ...file, collectionIds: [DEFAULT_COLLECTION_ID, missing] }),
  ).rejects.toThrow(CollectionNotFoundError);

  expect((await photos.list()).photos).toEqual([]);
  expect(await inOrder()).toEqual([]);
});

test("photos uploaded at the same time are all added", async () => {
  await Promise.all(Array.from({ length: 20 }, () => photos.create(upload)));
  expect(await inOrder()).toHaveLength(20);
});

test("a collection starts newest first and can be reordered", async () => {
  const create = async () => {
    clock += 1000;
    return (await photos.create(upload)).id;
  };
  const [first, second, third] = [
    await create(),
    await create(),
    await create(),
  ];
  const before = await inOrder();
  expect(before.map(({ id }) => id)).toEqual([third, second, first]);

  // Move the oldest photo between the other two, changing only its record.
  expect(await photos.move(DEFAULT_COLLECTION_ID, first, third)).toBe(true);
  const after = await inOrder();
  expect(after.map(({ id }) => id)).toEqual([third, first, second]);
  expect([after[0], after[2]]).toEqual([before[0], before[1]]);

  // A later upload goes on top and leaves the custom order alone.
  const fourth = await create();
  expect((await inOrder()).map(({ id }) => id)).toEqual([
    fourth,
    third,
    first,
    second,
  ]);
});

test("a photo can move to the top, the bottom, or after any other", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 4; i++) {
    clock += 1000;
    ids.unshift((await photos.create(upload)).id);
  }
  const [a, b, c, d] = ids as [string, string, string, string];
  const move = (id: string, afterId: string | null) => {
    clock += 1000;
    return photos.move(DEFAULT_COLLECTION_ID, id, afterId);
  };
  const listed = async () =>
    (await photos.listInCollection(DEFAULT_COLLECTION_ID)).map(({ id }) => id);

  await move(c, null);
  expect(await listed()).toEqual([c, a, b, d]);
  await move(c, d);
  expect(await listed()).toEqual([a, b, d, c]);
  // Staying in place is fine too.
  await move(b, a);
  expect(await listed()).toEqual([a, b, d, c]);
  // The public site picks covers through the index, which must agree.
  expect((await inOrder()).map(({ id }) => id)).toEqual([a, b, d, c]);

  expect(await move(missing, a)).toBe(false);
  expect(await move(a, missing)).toBe(false);
  expect(await move(a, a)).toBe(false);
  expect(await listed()).toEqual([a, b, d, c]);
});

test("a photo can be in several collections, but never in none", async () => {
  const street = await collections.create({ title: "Street" });
  const all = [DEFAULT_COLLECTION_ID, street.id];
  const older = await photos.create({ ...file, collectionIds: [street.id] });
  clock += 1000;
  const { id } = await photos.create(upload);
  const inStreet = async () =>
    (await photos.listInCollection(street.id)).map((photo) => photo.id);
  expect(await photos.collectionsWith(id, all)).toEqual([
    DEFAULT_COLLECTION_ID,
  ]);

  // It goes last, even though it's the newest. Again changes nothing.
  clock += 1000;
  expect(await photos.addToCollection(id, street.id)).toBe(true);
  expect(await photos.addToCollection(id, street.id)).toBe(true);
  expect(await inStreet()).toEqual([older.id, id]);
  expect(await photos.collectionsWith(id, all)).toEqual(all);

  await photos.removeFromCollection(id, DEFAULT_COLLECTION_ID);
  await photos.removeFromCollection(id, DEFAULT_COLLECTION_ID);
  expect(await photos.collectionsWith(id, all)).toEqual([street.id]);
  await expect(photos.removeFromCollection(id, street.id)).rejects.toThrow(
    LastCollectionError,
  );
  expect(await inStreet()).toEqual([older.id, id]);

  expect(await photos.addToCollection(id, missing)).toBe(false);
  expect(await photos.addToCollection(missing, street.id)).toBe(false);
  expect(await inStreet()).toEqual([older.id, id]);
});

test("photos added at the same time go last and can be reordered", async () => {
  const street = await collections.create({ title: "Street" });
  const ids: string[] = [];
  for (let i = 0; i < 3; i++) ids.push((await photos.create(upload)).id);
  const inStreet = async () =>
    (await photos.listInCollection(street.id)).map(({ id }) => id);

  // The first photo in an empty collection.
  expect(await photos.addToCollection(ids[0]!, street.id)).toBe(true);
  await Promise.all(
    ids.slice(1).map((id) => photos.addToCollection(id, street.id)),
  );
  const [first, second, third] = await inStreet();
  expect(first).toBe(ids[0]!);

  await photos.move(street.id, first!, second!);
  expect(await inStreet()).toEqual([second!, first!, third!]);

  // An upload still goes on top.
  clock += 1000;
  const { id } = await photos.create({ ...file, collectionIds: [street.id] });
  expect(await inStreet()).toEqual([id, second!, first!, third!]);
});

test("removing a photo from both its collections at once keeps one", async () => {
  const { id: other } = await collections.create({ title: "Other" });
  const all = [DEFAULT_COLLECTION_ID, other];
  const { id } = await photos.create({ ...file, collectionIds: all });

  const results = await Promise.allSettled(
    all.map((collectionId) => photos.removeFromCollection(id, collectionId)),
  );
  expect(results.map(({ status }) => status).sort()).toEqual([
    "fulfilled",
    "rejected",
  ]);
  expect(await photos.collectionsWith(id, all)).toHaveLength(1);
});

test("a new photo can be read back", async () => {
  const photo = await photos.create(upload);

  expect(photo).toMatchObject({ ...file, status: "uploading", version: 1 });
  expect(await photos.get(photo.id)).toEqual(photo);
  expect(await photos.get(missing)).toBeUndefined();
});

test("photos are listed newest first, one page at a time", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 5; i++) {
    // The last two share a timestamp.
    if (i < 4) clock += 1000;
    ids.push((await photos.create(upload)).id);
  }

  const seen: string[] = [];
  let cursor: string | undefined;
  let pages = 0;
  do {
    const page = await photos.list({ limit: 2, cursor });
    expect(page.photos.length).toBeLessThanOrEqual(2);
    seen.push(...page.photos.map((photo) => photo.id));
    cursor = page.cursor;
    pages++;
  } while (cursor !== undefined && pages < 10);

  expect(seen).toHaveLength(5);
  expect(seen.slice(0, 2).sort()).toEqual(ids.slice(3).sort());
  expect(seen.slice(2)).toEqual(ids.slice(0, 3).reverse());
});

test.each(["", "nonsense", `2026-01-01T00:00:00.000Z#${missing}#extra`])(
  "cursor %p is rejected",
  async (cursor) => {
    await expect(photos.list({ cursor })).rejects.toThrow(InvalidCursorError);
  },
);

test("editing changes only the given details", async () => {
  const photo = await photos.create(upload);
  await photos.updateDetails(photo.id, { title: "Beach", alt: "Dark sand" });
  const updated = await photos.updateDetails(photo.id, { title: "Shore" });

  expect(updated).toEqual({ ...photo, title: "Shore", alt: "Dark sand" });
  expect(await photos.get(photo.id)).toEqual(updated);
});

test("processing succeeds, and repeated messages change nothing", async () => {
  const { id } = await photos.create(upload);

  expect((await photos.startProcessing(id))?.status).toBe("processing");
  expect((await photos.startProcessing(id))?.status).toBe("processing");
  const ready = await photos.markReady(id, info);
  expect(ready).toMatchObject({
    status: "ready",
    width: 6000,
    camera: { camera: "X-T5", iso: 200 },
  });

  expect(await photos.startProcessing(id)).toBeUndefined();
  expect(await photos.markFailed(id, "Too late.")).toBeUndefined();
  expect(await photos.markReady(id, info)).toEqual(ready);
  expect(await photos.get(id)).toEqual(ready);
});

test("a failed photo keeps its reason until it is retried", async () => {
  const { id } = await photos.create(upload);
  await photos.startProcessing(id);

  expect(await photos.markFailed(id, "The file is damaged.")).toMatchObject({
    status: "failed",
    failureReason: "The file is damaged.",
  });

  await photos.startProcessing(id);
  const { Item } = await table.db.send(
    new GetCommand({
      TableName: table.tableName,
      Key: { PK: `PHOTO#${id}`, SK: "META" },
    }),
  );
  expect(Item?.status).toBe("processing");
  expect(Item).not.toHaveProperty("failureReason");
});

test("updates never bring back a deleted photo", async () => {
  const { id } = await photos.create(upload);
  await photos.startProcessing(id);
  await remove(id);

  expect(await photos.updateDetails(id, { title: "Ghost" })).toBeUndefined();
  expect(await photos.startProcessing(id)).toBeUndefined();
  expect(await photos.markReady(id, info)).toBeUndefined();
  expect(await photos.markFailed(id, "Gone.")).toBeUndefined();
  expect(await photos.get(id)).toBeUndefined();
});

test("invalid values are never written", async () => {
  const photo = await photos.create(upload);
  await photos.startProcessing(photo.id);

  await expect(
    photos.markReady(photo.id, { ...info, width: -1 }),
  ).rejects.toThrow();
  await expect(
    photos.updateDetails(photo.id, { title: "x".repeat(201) }),
  ).rejects.toThrow();
  await expect(photos.markFailed(photo.id, "")).rejects.toThrow();
  expect(await photos.get(photo.id)).toEqual({
    ...photo,
    status: "processing",
  });
});

test("a collection lists its photos in order, and deleting removes them", async () => {
  const other = await collections.create({ title: "Street" });
  const ids: string[] = [];
  // More than one batch of reads.
  for (let i = 0; i < 105; i++) {
    clock += 1;
    const collectionIds = [DEFAULT_COLLECTION_ID, ...(i ? [] : [other.id])];
    ids.unshift((await photos.create({ ...file, collectionIds })).id);
  }
  const listed = async (id: string) =>
    (await photos.listInCollection(id)).map((photo) => photo.id);
  expect(await listed(DEFAULT_COLLECTION_ID)).toEqual(ids);

  const first = ids.at(-1)!;
  expect(await listed(other.id)).toEqual([first]);
  await photos.delete(first);
  expect(await photos.get(first)).toBeUndefined();
  expect(await listed(other.id)).toEqual([]);
  expect(await listed(DEFAULT_COLLECTION_ID)).toEqual(ids.slice(0, -1));
});

test("a collection's cover is its first photo that is ready", async () => {
  const ids: string[] = [];
  for (let i = 0; i < 8; i++) {
    clock += 1000;
    ids.push((await photos.create(upload)).id);
  }
  expect(await photos.getCover(DEFAULT_COLLECTION_ID)).toBeUndefined();

  // The oldest two are last, beyond the first page that is read.
  for (const id of ids.slice(0, 2)) {
    await photos.startProcessing(id);
    await photos.markReady(id, info);
  }
  const cover = await photos.getCover(DEFAULT_COLLECTION_ID);
  expect(cover?.id).toBe(ids[1]!);
});

test("collections get unique URL names", async () => {
  const titles = ["Street", "Street!", "📷"];
  const created = [];
  for (const title of titles) {
    clock += 1000;
    created.push(await collections.create({ title }));
  }
  const [first, second, emoji] = created;

  expect(first).toMatchObject({ slug: "street", status: "draft" });
  expect(second!.slug).toMatch(/^street-[0-9a-f]{8}$/);
  expect(emoji!.slug).toMatch(/^[0-9a-f]{8}$/);
});

test("collections are listed in alphabetical order", async () => {
  for (const title of ["Day 10", "tokyo", "Zürich", "Day 2", "Élan", "Fog"]) {
    await collections.create({ title });
  }
  const { id } = await collections.create({ title: "Aardvark" });
  await collections.update(id, { title: "Snow" });

  expect((await collections.list()).map(({ title }) => title)).toEqual([
    "Day 2",
    "Day 10",
    "Élan",
    "Fog",
    "Snow",
    "tokyo",
    "Untitled",
    "Zürich",
  ]);
});

test("renaming a collection changes only its title", async () => {
  const street = await collections.create({ title: "Street" });
  const renamed = await collections.update(street.id, { title: " Tokyo " });

  expect(renamed).toEqual({ ...street, title: "Tokyo" });
  await expect(collections.update(street.id, { title: " " })).rejects.toThrow();
  expect(await collections.get(street.id)).toEqual(renamed);
  expect(await collections.update(missing, { title: "X" })).toBeUndefined();
});

test("only a published collection can be featured, and it stays published", async () => {
  const one = await collections.create({ title: "One" });
  const two = await collections.create({ title: "Two" });
  expect(await collections.getFeaturedId()).toBeUndefined();
  await expect(collections.setFeatured(one.id)).rejects.toThrow(
    FeaturedCollectionError,
  );

  expect(
    (await collections.update(one.id, { status: "published" }))?.status,
  ).toBe("published");
  await collections.setFeatured(one.id);
  expect(await collections.getFeaturedId()).toBe(one.id);
  await expect(collections.update(one.id, { status: "draft" })).rejects.toThrow(
    FeaturedCollectionError,
  );
  expect((await collections.get(one.id))?.status).toBe("published");

  await collections.update(two.id, { status: "published" });
  await collections.setFeatured(two.id);
  expect((await collections.update(one.id, { status: "draft" }))?.status).toBe(
    "draft",
  );
  expect(
    await collections.update(missing, { status: "published" }),
  ).toBeUndefined();
});
