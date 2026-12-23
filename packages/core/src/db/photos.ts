import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import {
  BatchGetCommand,
  type BatchGetCommandOutput,
  type DynamoDBDocumentClient,
  paginateQuery,
  GetCommand,
  QueryCommand,
  UpdateCommand,
} from "@aws-sdk/lib-dynamodb";
import {
  failureReasonSchema,
  type ImageInfo,
  imageInfoSchema,
  isReady,
  type NewPhoto,
  newPhotoSchema,
  type Photo,
  type PhotoDetails,
  photoDetailsSchema,
  photoSchema,
  type ReadyPhoto,
} from "../photo.ts";
import { bottomRank, rankBetween, topRank } from "../rank.ts";
import { collectionKey, membership, membershipKey, photoKey } from "./keys.ts";
import { transact } from "./transaction.ts";

export interface PhotoPage {
  photos: Photo[];
  /** Pass to the next `list` call. Absent on the last page. */
  cursor?: string;
}

/** Thrown when a cursor didn't come from `list`. */
export class InvalidCursorError extends Error {
  override name = "InvalidCursorError";
}

export class CollectionNotFoundError extends Error {
  override name = "CollectionNotFoundError";
}

/** Thrown when a change would leave a photo in no collection (COL-9). */
export class LastCollectionError extends Error {
  override name = "LastCollectionError";
}

const LIST = "PHOTOS";

/** Reads and writes photo records. Every write is validated first. */
export class PhotoStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * Creates a photo at the top of each given collection, or throws
   * CollectionNotFoundError and writes nothing.
   */
  async create(input: NewPhoto): Promise<Photo> {
    const { collectionIds, ...file } = newPhotoSchema.parse(input);
    const now = this.now();
    const photo = photoSchema.parse({
      ...file,
      id: crypto.randomUUID(),
      status: "uploading",
      title: "",
      caption: "",
      alt: "",
      version: 1,
      createdAt: now.toISOString(),
    });
    const rank = topRank(now);
    const TableName = this.tableName;

    const created = await transact(this.db, [
      {
        Put: {
          TableName,
          Item: {
            ...photoKey(photo.id),
            GSI1PK: LIST,
            // The ID keeps photos created in the same millisecond distinct.
            GSI1SK: `${photo.createdAt}#${photo.id}`,
            // Lets removing a photo from its last collection be refused.
            collectionCount: collectionIds.length,
            ...photo,
          },
        },
      },
      ...collectionIds.flatMap((id) => [
        {
          ConditionCheck: {
            TableName,
            Key: collectionKey(id),
            ConditionExpression: "attribute_exists(PK)",
          },
        },
        { Put: { TableName, Item: membership(id, photo.id, rank) } },
      ]),
    ]);
    if (!created) {
      throw new CollectionNotFoundError("A chosen collection doesn't exist.");
    }
    return photo;
  }

  async get(id: string): Promise<Photo | undefined> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: photoKey(id),
        ConsistentRead: true,
      }),
    );
    return Item && photoSchema.parse(Item);
  }

  /** All photos, most recently uploaded first (PHO-6). */
  async list(
    options: { limit?: number; cursor?: string } = {},
  ): Promise<PhotoPage> {
    const { Items = [], LastEvaluatedKey } = await this.db.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :list",
        ExpressionAttributeValues: { ":list": LIST },
        ScanIndexForward: false,
        Limit: options.limit ?? 50,
        ExclusiveStartKey:
          options.cursor === undefined ? undefined : startKey(options.cursor),
      }),
    );
    return {
      photos: Items.map((item) => photoSchema.parse(item)),
      ...(LastEvaluatedKey && { cursor: LastEvaluatedKey.GSI1SK as string }),
    };
  }

  /** Every photo in a collection, in display order. */
  async listInCollection(collectionId: string): Promise<Photo[]> {
    const members = await this.members(collectionId);
    return this.getMany(members.map(({ id }) => id));
  }

  /** Which of the given collections contain a photo. */
  async collectionsWith(id: string, collectionIds: string[]) {
    // The index that lists a photo's collections can lag behind a change that
    // was just made, so look for each membership in the table instead.
    const items = await this.batchGet(
      collectionIds.map((collectionId) => membershipKey(collectionId, id)),
    );
    const found = new Set(items.map(({ PK }) => PK));
    return collectionIds.filter((c) => found.has(membershipKey(c, id).PK));
  }

  /**
   * Adds an existing photo to the end of a collection, so that the first photo
   * stays first (COL-3). Does nothing if it's already there. Returns false if the photo or the collection doesn't exist.
   */
  async addToCollection(id: string, collectionId: string): Promise<boolean> {
    const TableName = this.tableName;
    const last = (await this.members(collectionId)).at(-1);
    const rank = last ? bottomRank(last.rank) : topRank(this.now());
    const added = await transact(this.db, [
      {
        ConditionCheck: {
          TableName,
          Key: collectionKey(collectionId),
          ConditionExpression: "attribute_exists(PK)",
        },
      },
      {
        Put: {
          TableName,
          Item: membership(collectionId, id, rank),
          ConditionExpression: "attribute_not_exists(PK)",
        },
      },
      {
        Update: {
          TableName,
          Key: photoKey(id),
          UpdateExpression: "ADD collectionCount :one",
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeValues: { ":one": 1 },
        },
      },
    ]);
    return added || (await this.isIn(id, collectionId));
  }

  /**
   * Takes a photo out of a collection. Does nothing if it isn't there, and
   * throws LastCollectionError if it isn't in any other (COL-3).
   */
  async removeFromCollection(id: string, collectionId: string): Promise<void> {
    const TableName = this.tableName;
    const removed = await transact(this.db, [
      {
        Delete: {
          TableName,
          Key: membershipKey(collectionId, id),
          ConditionExpression: "attribute_exists(PK)",
        },
      },
      {
        Update: {
          TableName,
          Key: photoKey(id),
          UpdateExpression: "ADD collectionCount :minusOne",
          ConditionExpression: "collectionCount > :one",
          ExpressionAttributeValues: { ":minusOne": -1, ":one": 1 },
        },
      },
    ]);
    if (!removed && (await this.isIn(id, collectionId))) {
      throw new LastCollectionError(
        "This is the photo's only collection. Add it to another one first.",
      );
    }
  }

  private async isIn(id: string, collectionId: string): Promise<boolean> {
    return (await this.collectionsWith(id, [collectionId])).length > 0;
  }

  /**
   * Moves a photo within a collection: right after another photo, or to the
   * top if `afterId` is null (COL-4). Changes only the moved photo's record.
   * Returns false if either photo isn't in the collection.
   */
  async move(
    collectionId: string,
    id: string,
    afterId: string | null,
  ): Promise<boolean> {
    const members = await this.members(collectionId);
    const others = members.filter((member) => member.id !== id);
    if (others.length === members.length) return false;

    let rank = topRank(this.now());
    if (afterId !== null) {
      const index = others.findIndex((member) => member.id === afterId);
      if (index < 0) return false;
      rank = rankBetween(others[index]!.rank, others[index + 1]?.rank);
    }

    try {
      await this.db.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: membershipKey(collectionId, id),
          UpdateExpression: "SET #rank = :rank, GSI1SK = :sort",
          // The photo may have been deleted since it was read.
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeNames: { "#rank": "rank" },
          ExpressionAttributeValues: {
            ":rank": rank,
            ":sort": membership(collectionId, id, rank).GSI1SK,
          },
        }),
      );
      return true;
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return false;
      throw error;
    }
  }

  /**
   * A collection's photo IDs and ranks, in display order. Reads the table
   * instead of the index, which can lag behind a change that was just made.
   */
  private async members(
    collectionId: string,
  ): Promise<{ id: string; rank: string }[]> {
    const items: Record<string, unknown>[] = [];
    const pages = paginateQuery(
      { client: this.db },
      {
        TableName: this.tableName,
        KeyConditionExpression: "PK = :collection AND begins_with(SK, :photo)",
        ExpressionAttributeValues: {
          ":collection": `COL#${collectionId}`,
          ":photo": "PHOTO#",
        },
        ConsistentRead: true,
      },
    );
    for await (const { Items = [] } of pages) items.push(...Items);
    return items
      .sort((a, b) => ((a.GSI1SK as string) < (b.GSI1SK as string) ? 1 : -1))
      .map(({ SK, rank }) => ({
        id: (SK as string).slice("PHOTO#".length),
        rank: rank as string,
      }));
  }

  /** The first photo in a collection that is ready to show, if any. */
  async getCover(collectionId: string): Promise<ReadyPhoto | undefined> {
    // Usually the very first photo, so read only a few at a time.
    for await (const ids of this.idsInCollection(collectionId, 5)) {
      const cover = (await this.getMany(ids)).find(isReady);
      if (cover) return cover;
    }
    return undefined;
  }

  private async *idsInCollection(
    collectionId: string,
    pageSize?: number,
  ): AsyncGenerator<string[]> {
    const pages = paginateQuery(
      { client: this.db, pageSize },
      {
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :collection",
        ExpressionAttributeValues: { ":collection": `COL#${collectionId}` },
        ScanIndexForward: false,
      },
    );
    for await (const { Items = [] } of pages) {
      yield Items.map((item) => (item.SK as string).slice(6));
    }
  }

  /** Keeps the given order, leaving out photos that don't exist. */
  private async getMany(ids: string[]): Promise<Photo[]> {
    const items = await this.batchGet(ids.map(photoKey));
    const found = new Map(
      items.map((item) => [item.PK, photoSchema.parse(item)]),
    );
    return ids.flatMap((id) => found.get(photoKey(id).PK) ?? []);
  }

  /** Reads any number of items, in no particular order. */
  private async batchGet(
    allKeys: { PK: string; SK: string }[],
  ): Promise<Record<string, unknown>[]> {
    const items: Record<string, unknown>[] = [];
    for (let start = 0; start < allKeys.length; start += 100) {
      let keys: Record<string, unknown>[] | undefined = allKeys.slice(
        start,
        start + 100,
      );
      // DynamoDB may return part of a batch and ask for the rest again.
      while (keys?.length) {
        const result: BatchGetCommandOutput = await this.db.send(
          new BatchGetCommand({
            RequestItems: {
              [this.tableName]: { Keys: keys, ConsistentRead: true },
            },
          }),
        );
        items.push(...(result.Responses?.[this.tableName] ?? []));
        keys = result.UnprocessedKeys?.[this.tableName]?.Keys;
      }
    }
    return items;
  }

  /** Deletes a photo and takes it out of every collection (PHO-5). */
  async delete(id: string): Promise<void> {
    const { Items = [] } = await this.db.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: "GSI2",
        KeyConditionExpression: "GSI2PK = :photo",
        ExpressionAttributeValues: { ":photo": `PHOTO#${id}` },
      }),
    );
    const keys = [
      photoKey(id),
      ...Items.map(({ PK, SK }) => ({ PK: PK as string, SK: SK as string })),
    ];
    await transact(
      this.db,
      keys.map((Key) => ({ Delete: { TableName: this.tableName, Key } })),
    );
  }

  /** Returns undefined if the photo doesn't exist. */
  async updateDetails(
    id: string,
    details: PhotoDetails,
  ): Promise<Photo | undefined> {
    return this.update(id, { set: photoDetailsSchema.parse(details) });
  }

  /**
   * Marks a photo as being processed, for a first attempt or a retry.
   * Returns undefined if there is nothing to do: the photo is already
   * finished, as with a repeated queue message (IMG-6), or was deleted.
   */
  async startProcessing(id: string): Promise<Photo | undefined> {
    return this.update(id, {
      set: { status: "processing" },
      remove: ["failureReason"],
      from: ["uploading", "processing", "failed"],
    });
  }

  /** Returns undefined if the photo was deleted during processing. */
  async markReady(id: string, info: ImageInfo): Promise<Photo | undefined> {
    return this.update(id, {
      set: { status: "ready", ...imageInfoSchema.parse(info) },
      // Two copies of a message can overlap, so finishing twice is fine.
      from: ["processing", "ready"],
    });
  }

  /** Returns undefined if the photo has since finished or been deleted. */
  async markFailed(id: string, reason: string): Promise<Photo | undefined> {
    return this.update(id, {
      set: {
        status: "failed",
        failureReason: failureReasonSchema.parse(reason),
      },
      from: ["processing"],
    });
  }

  private async update(
    id: string,
    change: {
      set: Record<string, unknown>;
      remove?: string[];
      /** Only update if the current status is one of these. */
      from?: Photo["status"][];
    },
  ): Promise<Photo | undefined> {
    const set = Object.entries(change.set).filter(([, v]) => v !== undefined);
    const remove = change.remove ?? [];
    const from = change.from ?? [];

    const names = [...set.map(([name]) => name), ...remove];
    const expression = [
      `SET ${set.map(([name]) => `#${name} = :${name}`).join(", ")}`,
      ...(remove.length > 0
        ? [`REMOVE ${remove.map((name) => `#${name}`).join(", ")}`]
        : []),
    ].join(" ");
    const condition = [
      // Without this, updating a deleted photo would bring part of it back.
      "attribute_exists(PK)",
      ...(from.length > 0
        ? [`#status IN (${from.map((_, i) => `:from${i}`).join(", ")})`]
        : []),
    ].join(" AND ");

    try {
      const { Attributes } = await this.db.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: photoKey(id),
          UpdateExpression: expression,
          ConditionExpression: condition,
          ExpressionAttributeNames: Object.fromEntries(
            names.map((name) => [`#${name}`, name]),
          ),
          ExpressionAttributeValues: Object.fromEntries([
            ...set.map(([name, value]) => [`:${name}`, value]),
            ...from.map((status, i) => [`:from${i}`, status]),
          ]),
          ReturnValues: "ALL_NEW",
        }),
      );
      return photoSchema.parse(Attributes);
    } catch (error) {
      if (error instanceof ConditionalCheckFailedException) return undefined;
      throw error;
    }
  }
}

/** A cursor is the last photo's sort key, from which its other keys follow. */
function startKey(cursor: string) {
  const [createdAt, id, ...rest] = cursor.split("#");
  const valid =
    rest.length === 0 &&
    photoSchema.options[0]
      .pick({ createdAt: true, id: true })
      .safeParse({ createdAt, id }).success;
  if (!valid) throw new InvalidCursorError("The cursor is not valid.");
  return { ...photoKey(id!), GSI1PK: LIST, GSI1SK: cursor };
}
