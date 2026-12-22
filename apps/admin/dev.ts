import index from "./src/index.html";

const API_ORIGIN = "http://localhost:3001";

const server = Bun.serve({
  hostname: "localhost",
  port: 3000,
  development: true,
  routes: {
    // Same-origin API access, matching how CloudFront routes it in AWS.
    "/api/*": (request) => {
      const { pathname, search } = new URL(request.url);
      return fetch(new Request(API_ORIGIN + pathname + search, request));
    },
    // No settings means no sign-in: the local API treats you as an admin.
    "/config.json": Response.json({}),
    "/*": index,
  },
});

console.log(`Admin: ${server.url}`);
