import index from "./src/index.html";

const API_ORIGIN = "http://localhost:3001";

function forward(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  return fetch(new Request(API_ORIGIN + pathname + search, request));
}

const server = Bun.serve({
  hostname: "localhost",
  port: 3000,
  development: true,
  routes: {
    // The API and images share this address, matching how CloudFront routes it in AWS.
    "/api/*": forward,
    "/images/*": forward,
    // No settings means no sign-in: the local API treats you as an admin.
    "/config.json": Response.json({}),
    "/*": index,
  },
});

console.log(`Admin: ${server.url}`);
