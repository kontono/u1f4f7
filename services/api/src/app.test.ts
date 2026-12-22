import { expect, test } from "bun:test";
import { createApp, type Dependencies } from "./app.ts";

// These routes never get as far as the database or storage.
const app = createApp({} as Dependencies);
const signedIn = {
  event: { requestContext: { authorizer: { jwt: { claims: { sub: "a1" } } } } },
};

test("GET /api/health reports ok without signing in", async () => {
  const response = await app.request("/api/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test.each([undefined, {}, { event: { requestContext: {} } }])(
  "everything else is refused when signed out: %j",
  async (env) => {
    for (const path of ["/api/collections", "/api/nope"]) {
      expect((await app.request(path, {}, env)).status).toBe(401);
    }
    const method = "DELETE";
    const response = await app.request("/api/photos/1", { method }, env);
    expect(response.status).toBe(401);
  },
);

test("unknown routes return 404", async () => {
  const response = await app.request("/api/nope", {}, signedIn);

  expect(response.status).toBe(404);
});
