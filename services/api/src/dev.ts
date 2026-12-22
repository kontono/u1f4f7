import { app, type Bindings } from "./app.ts";

/** Stands in for API Gateway, with an admin who is always signed in. */
const env: Bindings = {
  event: {
    requestContext: { authorizer: { jwt: { claims: { sub: "dev" } } } },
  },
};

const server = Bun.serve({
  hostname: "localhost",
  port: 3001,
  fetch: (request) => app.fetch(request, env),
});

console.log(`API: ${server.url}api/health`);
