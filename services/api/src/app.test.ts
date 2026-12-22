import { expect, test } from "bun:test";
import { app } from "./app.ts";

const signedIn = {
  event: { requestContext: { authorizer: { jwt: { claims: { sub: "a1" } } } } },
};

test("GET /api/health reports ok without signing in", async () => {
  const response = await app.request("/api/health");

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ status: "ok" });
});

test("GET /api/me returns the signed-in admin", async () => {
  const response = await app.request("/api/me", {}, signedIn);

  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ id: "a1" });
});

test.each([undefined, {}, { event: { requestContext: {} } }])(
  "everything else is refused when signed out: %j",
  async (env) => {
    for (const path of ["/api/me", "/api/nope"]) {
      expect((await app.request(path, {}, env)).status).toBe(401);
    }
  },
);

test("unknown routes return 404", async () => {
  const response = await app.request("/api/nope", {}, signedIn);

  expect(response.status).toBe(404);
});
