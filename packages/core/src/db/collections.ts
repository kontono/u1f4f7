import {
  type DynamoDBDocumentClient,
  GetCommand,
  paginateQuery,
} from "@aws-sdk/lib-dynamodb";
import {
  type Collection,
  type CollectionChanges,
  collectionChangesSchema,
  collectionSchema,
  DEFAULT_COLLECTION_ID,
  type NewCollection,
  newCollectionSchema,
} from "../collection.ts";
import { topRank } from "../rank.ts";
import { slugify } from "../slug.ts";
import { collectionKey, SETTINGS_KEY, slugKey } from "./keys.ts";
import { transact } from "./transaction.ts";

/** Thrown when a change would leave a draft featured (COL-7). */
export class FeaturedCollectionError extends Error {
  override name = "FeaturedCollectionError";
}

const LIST = "COLLECTIONS";

// Ignores capitals and accents, and puts “Day 2” before “Day 10”.
const alphabetical = new Intl.Collator("en", {
  numeric: true,
  sensitivity: "base",
});

/** Reads and writes collections. */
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

  /** All collections, in alphabetical order (COL-4). */
  async list(): Promise<Collection[]> {
    const collections: Collection[] = [];
    const pages = paginateQuery(
      { client: this.db },
      {
        TableName: this.tableName,
        IndexName: "GSI1",
        KeyConditionExpression: "GSI1PK = :list",
        ExpressionAttributeValues: { ":list": LIST },
        ScanIndexForward: false,
      },
    );
    for await (const { Items = [] } of pages) {
      collections.push(...Items.map((item) => collectionSchema.parse(item)));
    }
    return collections.sort((a, b) => alphabetical.compare(a.title, b.title));
  }

  /** Creates a draft. Its URL name comes from its title (COL-2). */
  async create(input: NewCollection): Promise<Collection> {
    const { title } = newCollectionSchema.parse(input);
    const id = crypto.randomUUID();
    const shortId = id.slice(0, 8);
    // Titles such as "📷" have nothing to make a URL name from.
    const slug = slugify(title).slice(0, 80).replace(/-$/, "") || shortId;

    for (const candidate of [slug, `${slug}-${shortId}`]) {
      const collection = this.draft(id, title, candidate);
      if (await this.put(collection)) return collection;
    }
    throw new Error("Could not find an unused URL name.");
  }

  /** Creates the default collection, as a draft, unless it already exists. */
  async ensureDefault(): Promise<void> {
    const id = DEFAULT_COLLECTION_ID;
    const created = await this.put(this.draft(id, "Untitled", "untitled"));
    if (!created && !(await this.get(id))) {
      throw new Error("Another collection already uses the slug “untitled”.");
    }
  }

  /**
   * Renames, publishes, or unpublishes a collection. A new title doesn't
   * change the slug, so links keep working (COL-2). Returns undefined if the
   * collection doesn't exist, and throws FeaturedCollectionError when
   * unpublishing the featured one (COL-7).
   */
  async update(
    id: string,
    changes: CollectionChanges,
  ): Promise<Collection | undefined> {
    const set = Object.entries(collectionChangesSchema.parse(changes)).filter(
      ([, value]) => value !== undefined,
    );
    const updated = await transact(this.db, [
      {
        Update: {
          TableName: this.tableName,
          Key: collectionKey(id),
          UpdateExpression: `SET ${set.map(([name]) => `#${name} = :${name}`).join(", ")}`,
          ConditionExpression: "attribute_exists(PK)",
          ExpressionAttributeNames: Object.fromEntries(
            set.map(([name]) => [`#${name}`, name]),
          ),
          ExpressionAttributeValues: Object.fromEntries(
            set.map(([name, value]) => [`:${name}`, value]),
          ),
        },
      },
      ...(changes.status === "draft"
        ? [
            {
              ConditionCheck: {
                TableName: this.tableName,
                Key: SETTINGS_KEY,
                ConditionExpression:
                  "attribute_not_exists(PK) OR featuredCollectionId <> :id",
                ExpressionAttributeValues: { ":id": id },
              },
            },
          ]
        : []),
    ]);
    const collection = await this.get(id);
    if (!updated && collection) {
      throw new FeaturedCollectionError(
        "Feature another collection before unpublishing this one.",
      );
    }
    return collection;
  }

  /** The ID of the collection shown on the home page, if one is chosen. */
  async getFeaturedId(): Promise<string | undefined> {
    const { Item } = await this.db.send(
      new GetCommand({
        TableName: this.tableName,
        Key: SETTINGS_KEY,
        ConsistentRead: true,
      }),
    );
    return Item?.featuredCollectionId as string | undefined;
  }

  /** Throws FeaturedCollectionError unless the collection is published. */
  async setFeatured(id: string): Promise<void> {
    const updated = await transact(this.db, [
      {
        ConditionCheck: {
          TableName: this.tableName,
          Key: collectionKey(id),
          ConditionExpression: "#status = :published",
          ExpressionAttributeNames: { "#status": "status" },
          ExpressionAttributeValues: { ":published": "published" },
        },
      },
      {
        Put: {
          TableName: this.tableName,
          Item: { ...SETTINGS_KEY, featuredCollectionId: id },
        },
      },
    ]);
    if (!updated) {
      throw new FeaturedCollectionError(
        "Only a published collection can be featured.",
      );
    }
  }

  private draft(id: string, title: string, slug: string): Collection {
    return collectionSchema.parse({
      id,
      title,
      slug,
      description: "",
      status: "draft",
      createdAt: this.now().toISOString(),
    });
  }

  /** Returns false if the ID or slug is taken. */
  private put(collection: Collection): Promise<boolean> {
    const rank = topRank(this.now());
    const shared = {
      TableName: this.tableName,
      ConditionExpression: "attribute_not_exists(PK)",
    };
    return transact(this.db, [
      {
        Put: {
          ...shared,
          Item: {
            ...collectionKey(collection.id),
            GSI1PK: LIST,
            GSI1SK: `${rank}#${collection.id}`,
            rank,
            ...collection,
          },
        },
      },
      {
        // Reserves the slug, so no other collection can take it (COL-2).
        Put: {
          ...shared,
          Item: { ...slugKey(collection.slug), collectionId: collection.id },
        },
      },
    ]);
  }
}
