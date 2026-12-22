import {
  DeleteObjectsCommand,
  GetObjectCommand,
  NoSuchKey,
  PutObjectCommand,
  type S3Client,
} from "@aws-sdk/client-s3";

export interface Storage {
  /** Returns undefined if the original no longer exists. */
  readOriginal(key: string): Promise<Buffer | undefined>;
  writeImage(key: string, data: Buffer, contentType: string): Promise<void>;
  deleteImages(keys: string[]): Promise<void>;
}

export function s3Storage(
  s3: S3Client,
  buckets: { originals: string; images: string },
): Storage {
  return {
    async readOriginal(Key) {
      try {
        const { Body } = await s3.send(
          new GetObjectCommand({ Bucket: buckets.originals, Key }),
        );
        return Buffer.from(await Body!.transformToByteArray());
      } catch (error) {
        if (error instanceof NoSuchKey) return undefined;
        throw error;
      }
    },
    async writeImage(Key, Body, ContentType) {
      await s3.send(
        new PutObjectCommand({
          Bucket: buckets.images,
          Key,
          Body,
          ContentType,
          // The URL includes a version, so a file at a URL never changes.
          CacheControl: "public, max-age=31536000, immutable",
        }),
      );
    },
    async deleteImages(keys) {
      const { Errors = [] } = await s3.send(
        new DeleteObjectsCommand({
          Bucket: buckets.images,
          Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
        }),
      );
      if (Errors.length > 0) {
        throw new Error(`Could not delete ${Errors.length} image files.`);
      }
    },
  };
}
