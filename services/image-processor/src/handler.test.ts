import { beforeEach, expect, test } from "bun:test";
import type { ImageInfo, Photo } from "@u1f4f7/core/photo";
import type { SQSEvent } from "aws-lambda";
import sharp from "sharp";
import { createHandler } from "./handler.ts";

const id = "0b8f1c1e-6a53-4c0e-9d57-3f1f6f0f2a11";
const jpeg = await sharp({
  create: { width: 300, height: 200, channels: 3, background: "teal" },
})
  .jpeg()
  .toBuffer();

let originals: Map<string, Buffer>;
let images: Map<string, string>;
let calls: unknown[];
/** Set to false to act as if the photo was finished or deleted. */
let exists: { atStart: boolean; atEnd: boolean };
let writeError: Error | undefined;

beforeEach(() => {
  originals = new Map([[id, jpeg]]);
  images = new Map();
  calls = [];
  exists = { atStart: true, atEnd: true };
  writeError = undefined;
});

const handler = createHandler({
  log: () => {},
  photos: {
    startProcessing: async (id: string) =>
      exists.atStart ? ({ id, version: 1 } as Photo) : undefined,
    markReady: async (id: string, info: ImageInfo) => {
      calls.push(["ready", id, info.width]);
      return exists.atEnd ? ({ id } as Photo) : undefined;
    },
    markFailed: async (id: string, reason: string) => {
      calls.push(["failed", id, reason]);
      return { id } as Photo;
    },
  },
  storage: {
    readOriginal: async (key) => originals.get(key),
    writeImage: async (key, _data, type) => {
      if (writeError) throw writeError;
      images.set(key, type);
    },
    deleteImages: async (keys) => keys.forEach((key) => images.delete(key)),
  },
});

const send = (body: unknown) =>
  handler({ Records: [{ body: JSON.stringify(body) }] } as SQSEvent);
const upload = { Records: [{ s3: { object: { key: id } } }] };

test("a new original becomes public images and a ready photo", async () => {
  await send(upload);

  expect([...images]).toEqual([
    [`images/${id}/1/300.avif`, "image/avif"],
    [`images/${id}/1/300.jpeg`, "image/jpeg"],
  ]);
  expect(calls).toEqual([["ready", id, 300]]);
});

test("S3's test message is ignored", async () => {
  await send({ Service: "Amazon S3", Event: "s3:TestEvent" });
  expect(calls).toEqual([]);
});

test("a finished or deleted photo is skipped", async () => {
  exists.atStart = false;
  await send(upload);
  expect(calls).toEqual([]);
  expect(images.size).toBe(0);
});

test("a photo deleted during processing leaves no public files", async () => {
  exists.atEnd = false;
  await send(upload);
  expect(images.size).toBe(0);
});

test("an unusable file fails with a reason and isn't retried", async () => {
  originals.set(id, Buffer.from("not a photo"));
  await send(upload);
  originals.clear();
  await send(upload);

  expect(calls).toEqual([
    ["failed", id, "This file is not a JPEG, PNG, or TIFF image."],
    ["failed", id, "The uploaded file is missing."],
  ]);
});

test("an outage is retried, not blamed on the photo", async () => {
  writeError = new Error("S3 is unavailable");
  await expect(send(upload)).rejects.toThrow("S3 is unavailable");
  expect(calls).toEqual([]);
});
