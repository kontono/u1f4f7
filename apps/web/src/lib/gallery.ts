import type { Collection } from "@u1f4f7/core/collection";
import type { CollectionStore, PhotoStore } from "@u1f4f7/core/db";
import { isReady, type ReadyPhoto } from "@u1f4f7/core/photo";

export interface CollectionLink {
  collection: Collection;
  cover: ReadyPhoto | undefined;
}

/** What visitors may see: published collections and finished photos (PUB-7). */
export class Gallery {
  constructor(
    private readonly collections: Pick<
      CollectionStore,
      "list" | "getFeaturedId"
    >,
    private readonly photos: Pick<PhotoStore, "listInCollection" | "getCover">,
  ) {}

  /**
   * Published collections with their first photos, for the menu (PUB-2). Leaves
   * out the one on the home page.
   */
  async links(): Promise<CollectionLink[]> {
    const { others } = await this.split();
    return Promise.all(
      others.map(async (collection) => ({
        collection,
        cover: await this.photos.getCover(collection.id),
      })),
    );
  }

  /** The featured collection, or else the first one (PUB-1, PUB-8). */
  async home(): Promise<Collection | undefined> {
    return (await this.split()).home;
  }

  async find(slug: string): Promise<Collection | undefined> {
    return (await this.published()).find((c) => c.slug === slug);
  }

  async photosIn(collection: Collection): Promise<ReadyPhoto[]> {
    return (await this.photos.listInCollection(collection.id)).filter(isReady);
  }

  private async split() {
    const [published, featuredId] = await Promise.all([
      this.published(),
      this.collections.getFeaturedId(),
    ]);
    const home = published.find(({ id }) => id === featuredId) ?? published[0];
    return { home, others: published.filter((c) => c !== home) };
  }

  private async published(): Promise<Collection[]> {
    return (await this.collections.list()).filter(
      ({ status }) => status === "published",
    );
  }
}
