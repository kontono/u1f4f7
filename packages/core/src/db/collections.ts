import { type DynamoDBDocumentClient, GetCommand } from "@aws-sdk/lib-dynamodb";
import {
  type Collection,
  collectionSchema,
  DEFAULT_COLLECTION_ID,
} from "../collection.ts";
import { topRank } from "../rank.ts";
import { collectionKey, slugKey } from "./keys.ts";
import { transact } from "./transaction.ts";

/** Reads and writes collections. Managing them (COL-1 to COL-7) is M3-4. */
export class CollectionStore {
  constructor(
    private readonly db: DynamoDBDocumentClient,
    private readonly tableName: string,
    private readonly now: () => Date = () => new Date(),
  ) {}

  async get(id: string): Promise<Collection | undefined> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: collectionKey(id),
        ConsistentRead: true,
      }),
    );
    return Item && collectionSchema.parse(Item);
  }

  /** Creates the default collection, as a draft, unless it already exists. */
  async ensureDefault(): Promise<void> {
    const now = this.now();
    const collection = collectionSchema.parse({
      id: DEFAULT_COLLECTION_ID,
      title: "Untitled",
      slug: "untitled",
      description: "",
      status: "draft",
      createdAt: now.toISOString(),
    });
    const rank = topRank(now);
    const TableName = this.tableName;
    const ConditionExpression = "attribute_not_exists(PK)";
    const created = await transact(this.db, [
      {
        Put: {
          TableName,
          ConditionExpression,
          Item: {
            ...collectionKey(collection.id),
            GSI1PK: "COLLECTIONS",
            GSI1SK: `${rank}#${collection.id}`,
            rank,
            ...collection,
          },
        },
      },
      {
        // Reserves the slug, so no other collection can take it (COL-2).
        Put: {
          TableName,
          ConditionExpression,
          Item: { ...slugKey(collection.slug), collectionId: collection.id },
        },
      },
    ]);
    if (!created && !(await this.get(collection.id))) {
      throw new Error("Another collection already uses the slug “untitled”.");
    }
  }
}
