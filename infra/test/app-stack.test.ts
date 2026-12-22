import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { SPA_ROUTING } from "../lib/admin-app.ts";
import { AppStack } from "../lib/app-stack.ts";

let template: Template;

beforeAll(() => {
  // Placeholder build output, so these tests don't need a build first.
  const dir = mkdtempSync(join(tmpdir(), "u1f4f7-infra-"));
  const artifact = (name: string) => {
    mkdirSync(join(dir, name, "client"), { recursive: true });
    writeFileSync(join(dir, name, "index.html"), name);
    return join(dir, name);
  };
  const stack = new AppStack(new App(), "test", {
    env: { account: "123456789012", region: "us-east-1" },
    artifacts: {
      web: artifact("web"),
      admin: artifact("admin"),
      api: artifact("api"),
    },
  });
  template = Template.fromStack(stack);
});

test("every bucket blocks public access and requires TLS", () => {
  const count = Object.keys(template.findResources("AWS::S3::Bucket")).length;
  expect(count).toBeGreaterThan(0);

  template.resourcePropertiesCountIs(
    "AWS::S3::Bucket",
    {
      PublicAccessBlockConfiguration: {
        BlockPublicAcls: true,
        BlockPublicPolicy: true,
        IgnorePublicAcls: true,
        RestrictPublicBuckets: true,
      },
    },
    count,
  );
  template.resourcePropertiesCountIs(
    "AWS::S3::BucketPolicy",
    {
      PolicyDocument: {
        Statement: Match.arrayWith([
          Match.objectLike({
            Effect: "Deny",
            Condition: { Bool: { "aws:SecureTransport": "false" } },
          }),
        ]),
      },
    },
    count,
  );
});

test("the site's Lambda can only be reached through CloudFront", () => {
  template.allResourcesProperties("AWS::Lambda::Url", { AuthType: "AWS_IAM" });

  for (const action of ["lambda:InvokeFunctionUrl", "lambda:InvokeFunction"]) {
    template.hasResourceProperties("AWS::Lambda::Permission", {
      Action: action,
      Principal: "cloudfront.amazonaws.com",
      SourceArn: Match.anyValue(),
    });
  }
});

test("the API exposes only the health check until sign-in exists", () => {
  template.resourceCountIs("AWS::ApiGatewayV2::Route", 1);
  template.hasResourceProperties("AWS::ApiGatewayV2::Route", {
    RouteKey: "GET /api/health",
  });
});

test("the API is throttled", () => {
  template.hasResourceProperties("AWS::ApiGatewayV2::Stage", {
    DefaultRouteSettings: {
      ThrottlingRateLimit: 50,
      ThrottlingBurstLimit: 100,
    },
  });
});

test.each([
  ["/", "/index.html"],
  ["/collections/42", "/index.html"],
  ["/index-abc123.js", "/index-abc123.js"],
])("admin routing sends %p to %p", (uri, expected) => {
  const handler = new Function(`${SPA_ROUTING}; return handler;`)() as (event: {
    request: { uri: string };
  }) => { uri: string };

  expect(handler({ request: { uri } }).uri).toBe(expected);
});
