import { join } from "node:path";
import { App, Tags } from "aws-cdk-lib";
import { AppStack } from "../lib/app-stack.ts";

const root = join(import.meta.dirname, "../..");
const app = new App();
const environment: string = app.node.tryGetContext("environment") ?? "prod";

new AppStack(app, `u1f4f7-${environment}`, {
  description: `1F4F7 photography site and CMS (${environment})`,
  // The account comes from the active AWS credentials, so it is never committed.
  env: { account: process.env.CDK_DEFAULT_ACCOUNT, region: "us-east-1" },
  artifacts: {
    web: join(root, "apps/web/dist"),
    admin: join(root, "apps/admin/dist"),
    api: join(root, "services/api/dist"),
  },
});

Tags.of(app).add("project", "u1f4f7");
Tags.of(app).add("environment", environment);
