import { expect, test } from "bun:test";
import { S3Client } from "@aws-sdk/client-s3";
import type { Photo } from "@u1f4f7/core/photo";
import { imageKeys, s3Files } from "./files.ts";

const photo = {
  id: "p1",
  version: 1,
  status: "ready",
  contentType: "image/png",
  width: 500,
} as Photo;

test("an upload is limited to one key, type, and size for 15 minutes", async () => {
  const s3 = new S3Client({
    region: "us-east-1",
    credentials: { accessKeyId: "test", secretAccessKey: "test" },
  });
  const files = s3Files(s3, { originals: "originals", images: "images" });
  const { url, fields } = await files.createUpload(photo);
  const policy = JSON.parse(
    Buffer.from(fields.Policy!, "base64").toString(),
  ) as { expiration: string; conditions: unknown[] };

  expect(url).toContain("originals");
  expect(policy.conditions).toContainEqual({ key: "p1" });
  expect(policy.conditions).toContainEqual({ "Content-Type": "image/png" });
  expect(policy.conditions).toContainEqual([
    "content-length-range",
    1,
    50 * 1024 * 1024,
  ]);
  const minutes = (Date.parse(policy.expiration) - Date.now()) / 60_000;
  expect(minutes).toBeGreaterThan(14);
  expect(minutes).toBeLessThanOrEqual(15);
});

test("only a ready photo has resized copies to delete", () => {
  expect(imageKeys(photo)).toEqual([
    "images/p1/1/400.avif",
    "images/p1/1/400.jpeg",
    "images/p1/1/500.avif",
    "images/p1/1/500.jpeg",
  ]);
  expect(imageKeys({ ...photo, status: "processing" } as Photo)).toEqual([]);
});
