/**
 * Runs the photo store against DynamoDB Local. Run with
 * `bun run test:integration`; `bun test` skips it because it needs Docker.
 */
import { afterEach, beforeEach, expect, test } from "bun:test";
import {
  DeleteCommand,
  GetCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import { DEFAULT_COLLECTION_ID } from "../src/collection.ts";
import {
  CollectionNotFoundError,
  CollectionStore,
  InvalidCursorError,
  PhotoStore,
} from "../src/db/index.ts";
import type { ImageInfo, NewPhoto } from "../src/photo.ts";
import { rankBetween } from "../src/rank.ts";
import { createLocalTable } from "./local-table.ts";

const file = { fileName: "beach.jpg", contentType: "image/jpeg" } as const;
const upload: NewPhoto = { ...file, collectionIds: [DEFAULT_COLLECTION_ID] };
const info: ImageInfo = {
  width: 6000,
  height: 4000,
  placeholder: "data:image/webp;base64,AAAA",
  camera: { camera: "X-T5", iso: 200, lens: undefined },
};
const missing = crypto.randomUUID();

let table: Awaited<ReturnType<typeof createLocalTable>>;
let photos: PhotoStore;
let collections: CollectionStore;
let clock: number;

beforeEach(async () => {
  table = await createLocalTable();
  clock = Date.parse("2026-01-01T00:00:00Z");
  const now = () => new Date(clock);
  photos = new PhotoStore(table.db, table.tableName, now);
  collections = new CollectionStore(table.db, table.tableName, now);
  await collections.ensureDefault();
});
afterEach(async () => {
  await table.drop();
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
  const rank = rankBetween(before[0]!.rank, before[1]!.rank);
  await table.db.send(
    new UpdateCommand({
      TableName: table.tableName,
      Key: { PK: `COL#${DEFAULT_COLLECTION_ID}`, SK: `PHOTO#${first}` },
      UpdateExpression: "SET #rank = :rank, GSI1SK = :sort",
      ExpressionAttributeNames: { "#rank": "rank" },
      ExpressionAttributeValues: { ":rank": rank, ":sort": `${rank}#${first}` },
    }),
  );
  expect((await inOrder()).map(({ id }) => id)).toEqual([third, first, second]);

  // A later upload goes on top and leaves the custom order alone.
  const fourth = await create();
  expect((await inOrder()).map(({ id }) => id)).toEqual([
    fourth,
    third,
    first,
    second,
  ]);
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
