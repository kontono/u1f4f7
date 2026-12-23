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
import { topRank } from "../rank.ts";
import { collectionKey, membership, photoKey } from "./keys.ts";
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
    const ids: string[] = [];
    for await (const page of this.idsInCollection(collectionId)) {
      ids.push(...page);
    }
    return this.getMany(ids);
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
    const found = new Map<string, Photo>();
    for (let start = 0; start < ids.length; start += 100) {
      let keys: Record<string, unknown>[] | undefined = ids
        .slice(start, start + 100)
        .map(photoKey);
      // DynamoDB may return part of a batch and ask for the rest again.
      while (keys?.length) {
        const result: BatchGetCommandOutput = await this.db.send(
          new BatchGetCommand({
            RequestItems: { [this.tableName]: { Keys: keys } },
          }),
        );
        for (const item of result.Responses?.[this.tableName] ?? []) {
          const photo = photoSchema.parse(item);
          found.set(photo.id, photo);
        }
        keys = result.UnprocessedKeys?.[this.tableName]?.Keys;
      }
    }
    return ids.flatMap((id) => found.get(id) ?? []);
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
