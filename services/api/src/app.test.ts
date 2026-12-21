import { expect, test } from "bun:test";
import { app } from "./app.ts";

test("GET /api/health reports ok", async () => {
  const response = await app.request("/api/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("unknown routes return 404", async () => {
  const response = await app.request("/api/nope");

  expect(response.status).toBe(404);
});
