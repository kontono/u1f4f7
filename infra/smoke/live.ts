/**
 * Checks the live site after a deployment. Run with `bun run smoke`; the name
 * doesn't end in .test.ts, so `bun test` skips it.
 */
import { expect, test } from "bun:test";
import { join } from "node:path";

const outputs = await Bun.file(
  join(import.meta.dirname, "../cdk.out/outputs.json"),
).json();
const { SiteUrl: site, AdminUrl: admin } = outputs["u1f4f7-prod"] as {
  SiteUrl: string;
  AdminUrl: string;
};

// Retries cover brief network errors and Lambda cold starts.
const options = { retry: 3, timeout: 15_000 };

test(
  "home page loads",
  async () => {
    const response = await fetch(site);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("1F4F7");
  },
  options,
);

test(
  "the site's Lambda responds, not just the cache",
  async () => {
    // A new path is never cached. A broken server would return a 5xx here.
    const response = await fetch(`${site}/smoke-${crypto.randomUUID()}`);
    expect(response.status).toBe(404);
  },
  options,
);

test(
  "static files load",
  async () => {
    const response = await fetch(`${site}/favicon.svg`);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/svg+xml");
  },
  options,
);

test(
  "image requests go to photo storage",
  async () => {
    // S3 answers 403 for a missing file; the site's Lambda would answer 404.
    const response = await fetch(`${site}/images/smoke-${crypto.randomUUID()}`);
    expect(response.status).toBe(403);
  },
  options,
);

test(
  "admin page and its script load",
  async () => {
    const page = await fetch(admin);
    expect(page.status).toBe(200);

    const script = (await page.text()).match(/src="([^"]+\.js)"/)?.[1];
    expect(script).toBeDefined();
    const response = await fetch(new URL(script!, admin));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");
  },
  options,
);

test(
  "API is healthy",
  async () => {
    const response = await fetch(`${admin}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: "ok" });
  },
  options,
);
