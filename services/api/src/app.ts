import { Hono } from "hono";

/** The part of the API Gateway event that says who is signed in. */
export interface Bindings {
  event?: {
    requestContext?: {
      authorizer?: { jwt?: { claims?: Record<string, unknown> } };
    };
  };
}

export const app = new Hono<{
  Bindings: Bindings;
  Variables: { adminId: string };
}>().basePath("/api");

app.get("/health", (c) => c.json({ status: "ok" }));

// API Gateway verifies the token before a request gets here (AUTH-3). This
// makes sure a route it was not set up to protect fails closed.
app.use(async (c, next) => {
  const id = c.env?.event?.requestContext?.authorizer?.jwt?.claims?.sub;
  if (typeof id !== "string") return c.json({ message: "Unauthorized" }, 401);
  c.set("adminId", id);
  await next();
});

app.get("/me", (c) => c.json({ id: c.get("adminId") }));
