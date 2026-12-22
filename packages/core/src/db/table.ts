/**
 * The keys of the single table. `infra/` creates the real table from this and
 * the tests create a local one, so the two can't drift apart.
 */
export const TABLE = {
  partitionKey: "PK",
  sortKey: "SK",
  indexes: [
    {
      // Ordered lists: all photos, all collections, photos in a collection.
      name: "GSI1",
      partitionKey: "GSI1PK",
      sortKey: "GSI1SK",
      projection: "ALL",
    },
    {
      // The collections that contain a photo.
      name: "GSI2",
      partitionKey: "GSI2PK",
      sortKey: "PK",
      projection: "KEYS_ONLY",
    },
  ],
} as const;
