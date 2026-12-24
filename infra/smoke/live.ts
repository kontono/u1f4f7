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
  "www redirects to the main address",
  async () => {
    const address = new URL("/collections/any", site);
    address.hostname = `www.${address.hostname}`;
    const response = await fetch(address, { redirect: "manual" });
    expect(response.status).toBe(301);
    expect(response.headers.get("location")).toBe(`${site}/collections/any`);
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
    // Nested pages use the same script, so it can't be a relative path.
    const response = await fetch(new URL(script!, `${admin}/nested/page`));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("javascript");
  },
  options,
);

test(
  "the admin app can find the sign-in service",
  async () => {
    const config = await fetch(`${admin}/config.json`);
    const { auth } = (await config.json()) as { auth: { authority: string } };
    const discovery = `${auth.authority}/.well-known/openid-configuration`;
    expect((await fetch(discovery)).status).toBe(200);
  },
  options,
);

test(
  "the API refuses anyone who isn't signed in",
  async () => {
    for (const token of ["", "Bearer not-a-token"]) {
      const headers = { Authorization: token };
      const response = await fetch(`${admin}/api/collections`, { headers });
      expect(response.status).toBe(401);
    }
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
