import { expect, test } from "bun:test";

for (const name of ["TABLE_NAME", "ORIGINALS_BUCKET", "IMAGES_BUCKET"]) {
  process.env[name] = "test";
}
const { handler } = await import("./lambda.ts");

type HandlerArgs = Parameters<typeof handler>;

test("handles an API Gateway request", async () => {
  const event = {
    version: "2.0",
    routeKey: "$default",
    rawPath: "/api/health",
    rawQueryString: "",
    headers: { host: "example.com" },
    requestContext: {
      domainName: "example.com",
      http: { method: "GET", path: "/api/health" },
    },
    isBase64Encoded: false,
  } as unknown as HandlerArgs[0];

  const response = await handler(event, {} as NonNullable<HandlerArgs[1]>);

  expect(response).toMatchObject({ statusCode: 200, body: '{"status":"ok"}' });
});
