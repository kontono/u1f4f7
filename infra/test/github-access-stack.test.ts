import { expect, test } from "bun:test";
import { App } from "aws-cdk-lib";
import { Template } from "aws-cdk-lib/assertions";
import { GitHubAccessStack } from "../lib/github-access-stack.ts";

const template = Template.fromStack(
  new GitHubAccessStack(new App(), "test", {
    env: { account: "123456789012", region: "us-east-1" },
    repository: "owner@1/repo@2",
    branch: "main",
  }),
);
const [role] = Object.values(template.findResources("AWS::IAM::Role"));

test("only the main branch of this repository can assume the deploy role", () => {
  template.resourceCountIs("AWS::IAM::Role", 1);

  const statements = role?.Properties.AssumeRolePolicyDocument.Statement;
  expect(statements).toHaveLength(1);
  expect(statements[0].Action).toBe("sts:AssumeRoleWithWebIdentity");
  expect(statements[0].Condition).toEqual({
    StringEquals: {
      "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
      "token.actions.githubusercontent.com:sub":
        "repo:owner@1/repo@2:ref:refs/heads/main",
    },
  });
});

test("the deploy role can only assume the CDK bootstrap roles", () => {
  expect(role?.Properties.ManagedPolicyArns).toBeUndefined();
  template.resourceCountIs("AWS::IAM::Policy", 1);
  template.hasResourceProperties("AWS::IAM::Policy", {
    PolicyDocument: {
      Statement: [
        {
          Action: "sts:AssumeRole",
          Effect: "Allow",
          Resource: ["deploy", "file-publishing", "lookup"].map(
            (name) =>
              `arn:aws:iam::123456789012:role/cdk-hnb659fds-${name}-role-123456789012-us-east-1`,
          ),
        },
      ],
    },
  });
});
