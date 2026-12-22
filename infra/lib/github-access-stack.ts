import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import {
  OidcProviderNative,
  PolicyStatement,
  Role,
  WebIdentityPrincipal,
} from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";

const ISSUER = "token.actions.githubusercontent.com";

export interface GitHubAccessStackProps extends StackProps {
  /**
   * The repository as it appears in GitHub's tokens, including its permanent
   * IDs: `owner@id/repo@id`. The IDs stop anyone who later takes over the same
   * names from matching.
   */
  readonly repository: string;
  readonly branch: string;
}

/**
 * Lets GitHub Actions deploy with short-lived credentials instead of a stored
 * key. An administrator deploys this stack by hand, not the pipeline, so that
 * merging a change can't also change who is allowed to deploy.
 */
export class GitHubAccessStack extends Stack {
  constructor(scope: Construct, id: string, props: GitHubAccessStackProps) {
    super(scope, id, props);

    const provider = new OidcProviderNative(this, "GitHub", {
      url: `https://${ISSUER}`,
      clientIds: ["sts.amazonaws.com"],
    });

    const role = new Role(this, "DeployRole", {
      description: `Deploys from ${props.branch} through GitHub Actions`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new WebIdentityPrincipal(provider.oidcProviderArn, {
        // Exact matches only: pull requests, forks, and other branches have a
        // different subject and are refused.
        StringEquals: {
          [`${ISSUER}:aud`]: "sts.amazonaws.com",
          [`${ISSUER}:sub`]: `repo:${props.repository}:ref:refs/heads/${props.branch}`,
        },
      }),
    });

    // The role's only permission is to use the roles created by `cdk bootstrap`.
    // Through them CloudFormation can change anything in the account, so being
    // able to push to the branch is what really grants access.
    role.addToPolicy(
      new PolicyStatement({
        actions: ["sts:AssumeRole"],
        resources: ["deploy", "file-publishing", "lookup"].map(
          (name) =>
            `arn:aws:iam::${this.account}:role/cdk-hnb659fds-${name}-role-${this.account}-${this.region}`,
        ),
      }),
    );

    new CfnOutput(this, "DeployRoleArn", { value: role.roleArn });
  }
}
