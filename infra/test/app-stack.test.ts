import { beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { SPA_ROUTING } from "../lib/admin-app.ts";
import { AppStack } from "../lib/app-stack.ts";
import { WWW_REDIRECT } from "../lib/public-site.ts";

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
    domain: { name: "example.com", certificateId: "test-certificate" },
    artifacts: {
      web: artifact("web"),
      admin: artifact("admin"),
      api: artifact("api"),
      imageProcessor: artifact("image-processor"),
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

test("photos and the database outlive the stack and can be recovered", () => {
  const kept = {
    DeletionPolicy: "RetainExceptOnCreate",
    UpdateReplacePolicy: "Retain",
  };
  template.resourcePropertiesCountIs(
    "AWS::S3::Bucket",
    { VersioningConfiguration: { Status: "Enabled" } },
    1,
  );
  const keptBuckets = template.findResources("AWS::S3::Bucket", kept);
  expect(Object.keys(keptBuckets)).toHaveLength(2);

  template.hasResource("AWS::DynamoDB::GlobalTable", {
    ...kept,
    Properties: {
      Replicas: [
        {
          DeletionProtectionEnabled: true,
          PointInTimeRecoverySpecification: {
            PointInTimeRecoveryEnabled: true,
          },
        },
      ],
    },
  });
});

test("uploads are queued, and set aside after three failed attempts", () => {
  template.hasResourceProperties("Custom::S3BucketNotifications", {
    BucketName: { Ref: Match.stringLikeRegexp("PhotosOriginals") },
    NotificationConfiguration: {
      QueueConfigurations: [
        {
          Events: ["s3:ObjectCreated:*"],
          QueueArn: {
            "Fn::GetAtt": [Match.stringLikeRegexp("PhotosUploads"), "Arn"],
          },
        },
      ],
    },
  });
  template.hasResourceProperties("AWS::SQS::Queue", {
    RedrivePolicy: {
      maxReceiveCount: 3,
      deadLetterTargetArn: {
        "Fn::GetAtt": [Match.stringLikeRegexp("PhotosFailedUploads"), "Arn"],
      },
    },
  });
});

test("browsers can only upload from the admin site", () => {
  const rules = Object.values(template.findResources("AWS::S3::Bucket"))
    .map((bucket) => bucket.Properties.CorsConfiguration?.CorsRules)
    .filter(Boolean);

  expect(rules).toHaveLength(1);
  expect(rules[0]).toMatchObject([{ AllowedMethods: ["POST"] }]);
  expect(rules[0][0].AllowedOrigins).toEqual(["https://admin.example.com"]);
});

test("photo processing can't use up the account's Lambda capacity", () => {
  template.hasResourceProperties("AWS::Lambda::EventSourceMapping", {
    BatchSize: 1,
    ScalingConfig: { MaximumConcurrency: 4 },
  });
});

test("the image processor can't change originals or read other records", () => {
  const [policy] = Object.values(
    template.findResources("AWS::IAM::Policy", {
      Properties: {
        PolicyName: Match.stringLikeRegexp("ImageProcessor"),
      },
    }),
  );
  const actions = policy?.Properties.PolicyDocument.Statement.flatMap(
    (statement: { Action: string | string[] }) => statement.Action,
  ) as string[];

  expect(actions.filter((action) => action.startsWith("dynamodb:"))).toEqual([
    "dynamodb:UpdateItem",
  ]);
  const writes = policy?.Properties.PolicyDocument.Statement.filter(
    ({ Action }: { Action: string | string[] }) =>
      [Action].flat().some((action) => /^s3:(Put|Delete)/.test(action)),
  );
  expect(JSON.stringify(writes)).toContain("PhotosDerivatives");
  expect(JSON.stringify(writes)).not.toContain("PhotosOriginals");
});

test("CloudFront can read resized photos but never originals", () => {
  const readable = Object.values(
    template.findResources("AWS::S3::BucketPolicy", {
      Properties: {
        PolicyDocument: {
          Statement: Match.arrayWith([
            Match.objectLike({
              Action: "s3:GetObject",
              Principal: { Service: "cloudfront.amazonaws.com" },
            }),
          ]),
        },
      },
    }),
  ).map((policy) => policy.Properties.Bucket.Ref as string);

  expect(readable.some((id) => id.startsWith("PhotosDerivatives"))).toBe(true);
  expect(readable.some((id) => id.startsWith("PhotosOriginals"))).toBe(false);
  template.hasResourceProperties("AWS::CloudFront::Distribution", {
    DistributionConfig: {
      CacheBehaviors: Match.arrayWith([
        Match.objectLike({ PathPattern: "/images/*" }),
      ]),
    },
  });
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

test("the public site can read the database but not change it", () => {
  const policies = template.findResources("AWS::IAM::Policy");
  const [site] = Object.entries(policies)
    .filter(([id]) => id.startsWith("PublicSiteServer"))
    .map(([, policy]) => policy);
  const actions = site!.Properties.PolicyDocument.Statement.flatMap(
    ({ Action }: { Action: string | string[] }) => Action,
  ).filter((action: string) => action.startsWith("dynamodb:"));
  expect(actions.sort()).toEqual([
    "dynamodb:BatchGetItem",
    "dynamodb:GetItem",
    "dynamodb:Query",
  ]);
});

test("every API route except the health check requires signing in", () => {
  const routes = Object.values(
    template.findResources("AWS::ApiGatewayV2::Route"),
  ).map((route) => route.Properties);
  const open = routes.filter((route) => route.AuthorizationType !== "JWT");
  const locked = routes.filter((route) => route.AuthorizationType === "JWT");

  expect(open.map((route) => route.RouteKey)).toEqual(["GET /api/health"]);
  expect(locked).toMatchObject([
    { RouteKey: "ANY /api/{proxy+}", AuthorizationScopes: ["openid"] },
  ]);
  template.resourceCountIs("AWS::ApiGatewayV2::Authorizer", 1);
});

test("only invited admins can sign in, with a verified passkey", () => {
  template.hasResource("AWS::Cognito::UserPool", {
    DeletionPolicy: "RetainExceptOnCreate",
    Properties: {
      AdminCreateUserConfig: { AllowAdminCreateUserOnly: true },
      Policies: {
        SignInPolicy: { AllowedFirstAuthFactors: ["PASSWORD", "WEB_AUTHN"] },
      },
      WebAuthnUserVerification: "required",
      // Cognito rejects its own domain here before the domain exists.
      WebAuthnRelyingPartyID: Match.absent(),
      // Email alone must not be enough to take over an account.
      AccountRecoverySetting: {
        RecoveryMechanisms: [{ Name: "admin_only", Priority: 1 }],
      },
      DeletionProtection: "ACTIVE",
    },
  });
  template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
    AllowedOAuthFlows: ["code"],
    // Token rotation doesn't work with ALLOW_REFRESH_TOKEN_AUTH.
    ExplicitAuthFlows: ["ALLOW_USER_AUTH"],
    PreventUserExistenceErrors: "ENABLED",
  });
  template.resourceCountIs("AWS::Cognito::ManagedLoginBranding", 1);
});

test("each site has its own address, and sign-in returns to the admin", () => {
  for (const Aliases of [
    ["example.com", "www.example.com"],
    ["admin.example.com"],
  ]) {
    template.hasResourceProperties("AWS::CloudFront::Distribution", {
      DistributionConfig: {
        Aliases,
        ViewerCertificate: { MinimumProtocolVersion: "TLSv1.2_2021" },
      },
    });
  }
  template.hasResourceProperties("AWS::Cognito::UserPoolClient", {
    CallbackURLs: [
      "https://admin.example.com/auth/callback",
      "https://admin.example.com/auth/passkey-added",
    ],
    LogoutURLs: ["https://admin.example.com"],
  });
});

test("www visitors are sent to the main address", () => {
  const handler = new Function(`${WWW_REDIRECT}; return handler;`)() as (
    event: unknown,
  ) => unknown;
  const request = (host: string) => ({
    uri: "/collections/iceland",
    headers: { host: { value: host } },
  });

  expect(handler({ request: request("www.example.com") })).toMatchObject({
    statusCode: 301,
    headers: {
      location: { value: "https://example.com/collections/iceland" },
    },
  });
  const main = request("example.com");
  expect(handler({ request: main })).toBe(main);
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
