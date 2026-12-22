# 1F4F7 📷

A minimalist photography site and CMS on AWS. `U+1F4F7` is the Unicode code point for the camera emoji.

[SPEC.md](SPEC.md) covers the features, architecture, decisions, and progress.

## Development

Requires [Bun](https://bun.com) 1.5 or later.

```bash
bun install
bun run dev
```

| App         | URL                              |
| ----------- | -------------------------------- |
| Public site | http://localhost:4321            |
| Admin       | http://localhost:3000            |
| API         | http://localhost:3001/api/health |

`bun run check` runs formatting, lint, type checks, and tests. `bun run synth` builds the apps and generates the CloudFormation template from `infra/`, without needing AWS credentials. `bun run test:integration` tests the database code against DynamoDB Local, which needs Docker; `docker compose down` stops it.

## Deployment

Every merge to `main` deploys automatically once the checks pass, then tests the live site. GitHub signs in to AWS with short-lived credentials, so no AWS keys are stored.

Setting up a new AWS account takes a few one-time commands, run with administrator credentials:

```bash
bun run build
bun run --cwd infra cdk bootstrap
bun run --cwd infra deploy:github
```

Save the `DeployRoleArn` that the last command prints as a GitHub Actions secret named `AWS_DEPLOY_ROLE_ARN`. To deploy by hand, run `bun run build`, `bun run --cwd infra deploy`, then `bun run smoke`.
