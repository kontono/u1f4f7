import { S3Client } from "@aws-sdk/client-s3";
import { handle } from "@hono/aws-lambda";
import { CollectionStore, createDb, PhotoStore } from "@u1f4f7/core/db";
import { createApp } from "./app.ts";
import { s3Files } from "./files.ts";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set the ${name} environment variable.`);
  return value;
}

const db = createDb();
const tableName = env("TABLE_NAME");

export const handler = handle(
  createApp({
    photos: new PhotoStore(db, tableName),
    collections: new CollectionStore(db, tableName),
    files: s3Files(new S3Client(), {
      originals: env("ORIGINALS_BUCKET"),
      images: env("IMAGES_BUCKET"),
    }),
  }),
);
