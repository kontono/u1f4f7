import { app } from "./app.ts";

const server = Bun.serve({
  hostname: "localhost",
  port: 3001,
  fetch: app.fetch,
});

console.log(`API: ${server.url}api/health`);
