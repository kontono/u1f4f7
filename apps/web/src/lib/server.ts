import { CollectionStore, createDb, PhotoStore } from "@u1f4f7/core/db";
import { Gallery } from "./gallery.ts";

async function connect() {
  if (import.meta.env.DEV) {
    // The table that the local API creates and fills.
    const { createLocalDb } = await import("@u1f4f7/core/db/local");
    return { db: createLocalDb(), tableName: "dev" };
  }
  const tableName = process.env.TABLE_NAME;
  if (!tableName) throw new Error("Set the TABLE_NAME environment variable.");
  return { db: createDb(), tableName };
}

const { db, tableName } = await connect();

export const gallery = new Gallery(
  new CollectionStore(db, tableName),
  new PhotoStore(db, tableName),
);
