import { join } from "node:path";
import { App, Tags } from "aws-cdk-lib";
import { AppStack } from "../lib/app-stack.ts";
import { GitHubAccessStack } from "../lib/github-access-stack.ts";

const root = join(import.meta.dirname, "../..");
const app = new App();
const environment: string = app.node.tryGetContext("environment") ?? "prod";

// The account comes from the active AWS credentials, so it is never committed.
const env = { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-1" };

const site = new AppStack(app, `u1f4f7-${environment}`, {
  description: `1F4F7 photography site and CMS (${environment})`,
  env,
  // The DNS records are in Cloudflare; the README lists them. The certificate
  // was requested by hand, because it needs one of those records first.
  domain: {
    name: "1f4f7.com",
    certificateId: "32579933-2554-4e34-b7af-8162f5f9f719",
  },
  artifacts: {
    web: join(root, "apps/web/dist"),
    admin: join(root, "apps/admin/dist"),
    api: join(root, "services/api/dist"),
    imageProcessor: join(root, "services/image-processor/dist"),
  },
});

new GitHubAccessStack(app, "u1f4f7-github", {
  description: "Lets GitHub Actions deploy 1F4F7",
  env,
  // From `gh api repos/kontono/u1f4f7/actions/oidc/customization/sub`.
  repository: "kontono@215933291/u1f4f7@1506224005",
  branch: "main",
});

Tags.of(app).add("project", "u1f4f7");
Tags.of(site).add("environment", environment);
