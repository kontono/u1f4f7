import { DeleteObjectsCommand, type S3Client } from "@aws-sdk/client-s3";
import { createPresignedPost } from "@aws-sdk/s3-presigned-post";
import type { UploadTarget } from "@u1f4f7/core/api";
import {
  IMAGE_FORMATS,
  imageKey,
  imageWidths,
  MAX_UPLOAD_BYTES,
} from "@u1f4f7/core/image";
import type { Photo } from "@u1f4f7/core/photo";

export interface PhotoFiles {
  createUpload(photo: Photo): Promise<UploadTarget>;
  /** Deletes the original and every resized copy. */
  delete(photo: Photo): Promise<void>;
}

/** The keys of a photo's resized copies, which exist once it is ready. */
export function imageKeys(photo: Photo): string[] {
  if (photo.status !== "ready") return [];
  return imageWidths(photo.width).flatMap((width) =>
    IMAGE_FORMATS.map((format) => imageKey(photo, width, format)),
  );
}

export function s3Files(
  s3: S3Client,
  buckets: { originals: string; images: string },
): PhotoFiles {
  async function deleteObjects(Bucket: string, keys: string[]) {
    if (keys.length === 0) return;
    const { Errors = [] } = await s3.send(
      new DeleteObjectsCommand({
        Bucket,
        Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
      }),
    );
    if (Errors.length > 0) throw new Error("Could not delete every file.");
  }

  return {
    // The file goes straight to S3, which enforces these limits itself.
    createUpload: (photo) =>
      createPresignedPost(s3, {
        Bucket: buckets.originals,
        Key: photo.id,
        Fields: { "Content-Type": photo.contentType },
        Conditions: [["content-length-range", 1, MAX_UPLOAD_BYTES]],
        Expires: 15 * 60,
      }),
    async delete(photo) {
      await deleteObjects(buckets.images, imageKeys(photo));
      await deleteObjects(buckets.originals, [photo.id]);
    },
  };
}
