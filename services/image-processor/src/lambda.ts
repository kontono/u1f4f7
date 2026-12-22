import { S3Client } from "@aws-sdk/client-s3";
import { createDb, PhotoStore } from "@u1f4f7/core/db";
import { createHandler } from "./handler.ts";
import { s3Storage } from "./storage.ts";

function env(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set the ${name} environment variable.`);
  return value;
}

export const handler = createHandler({
  photos: new PhotoStore(createDb(), env("TABLE_NAME")),
  storage: s3Storage(new S3Client(), {
    originals: env("ORIGINALS_BUCKET"),
    images: env("IMAGES_BUCKET"),
  }),
});
