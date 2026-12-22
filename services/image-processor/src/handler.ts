import type { PhotoStore } from "@u1f4f7/core/db";
import { imageKey, MAX_UPLOAD_BYTES } from "@u1f4f7/core/image";
import type { S3Event, SQSEvent } from "aws-lambda";
import { convert } from "./convert.ts";
import { PhotoError } from "./errors.ts";
import type { Storage } from "./storage.ts";

export interface Dependencies {
  photos: Pick<PhotoStore, "startProcessing" | "markReady" | "markFailed">;
  storage: Storage;
  log?: (entry: Record<string, unknown>) => void;
}

/**
 * Handles messages about new originals. An original's key is its photo's ID.
 * An error thrown from here puts the message back in the queue to be retried.
 */
export function createHandler({
  photos,
  storage,
  log = (entry) => console.log(JSON.stringify(entry)),
}: Dependencies) {
  return async (event: SQSEvent): Promise<void> => {
    for (const message of event.Records) {
      // S3 also sends a test message, without records, when it is set up.
      const { Records = [] } = JSON.parse(message.body) as Partial<S3Event>;
      for (const { s3 } of Records) {
        // S3 encodes keys like form data, with "+" for spaces.
        await processPhoto(
          decodeURIComponent(s3.object.key.replaceAll("+", " ")),
        );
      }
    }
  };

  async function processPhoto(id: string): Promise<void> {
    const started = Date.now();
    const photo = await photos.startProcessing(id);
    if (!photo) {
      log({ message: "Skipped: finished, deleted, or unknown photo", id });
      return;
    }

    try {
      const original = await storage.readOriginal(id);
      if (!original) throw new PhotoError("The uploaded file is missing.");
      if (original.length > MAX_UPLOAD_BYTES) {
        throw new PhotoError("This file is larger than 50 MB.");
      }

      const { info, images } = await convert(original);
      const keys: string[] = [];
      for await (const { width, format, data } of images) {
        const key = imageKey(photo, width, format);
        await storage.writeImage(key, data, `image/${format}`);
        keys.push(key);
      }

      if (await photos.markReady(id, info)) {
        log({ message: "Ready", id, files: keys.length, ms: since(started) });
      } else {
        // Deleted while we were working, so don't leave public files behind.
        await storage.deleteImages(keys);
        log({ message: "Discarded: photo was deleted", id });
      }
    } catch (error) {
      if (!(error instanceof PhotoError)) throw error;
      await photos.markFailed(id, error.message);
      log({
        message: "Failed",
        id,
        reason: error.message,
        cause: error.cause && String(error.cause),
        ms: since(started),
      });
    }
  }
}

const since = (start: number) => Date.now() - start;
