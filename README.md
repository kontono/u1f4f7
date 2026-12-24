# 1F4F7 📷

A minimalist photography site and CMS on AWS. `U+1F4F7` is the Unicode code point for the camera emoji.

[SPEC.md](SPEC.md) covers the features, architecture, decisions, and progress.

## Development

Requires [Bun](https://bun.com) 1.5 or later, and Docker for the local database.

```bash
bun install
bun run dev
```

| App         | URL                              |
| ----------- | -------------------------------- |
| Public site | http://localhost:4321            |
| Admin       | http://localhost:3000            |
| API         | http://localhost:3001/api/health |

Uploads and image processing work locally too, without AWS. Files go to a temporary folder, and the database is emptied when its container stops.

`bun run check` runs formatting, lint, type checks, and tests. `bun run synth` builds the apps and generates the CloudFormation template from `infra/`, without needing AWS credentials. `bun run test:integration` tests the database code and API against DynamoDB Local; `docker compose down` stops it.

## Deployment

Every merge to `main` deploys automatically once the checks pass, then tests the live site. GitHub signs in to AWS with short-lived credentials, so no AWS keys are stored.

Setting up a new AWS account takes a few one-time commands, run with administrator credentials:

```bash
bun run build
bun run --cwd infra cdk bootstrap
bun run --cwd infra deploy:github
```

Save the `DeployRoleArn` that the last command prints as a GitHub Actions secret named `AWS_DEPLOY_ROLE_ARN`. To deploy by hand, run `bun run build`, `bun run --cwd infra deploy`, then `bun run smoke`.

### Domain

The site is at [1f4f7.com](https://1f4f7.com) and the admin at `admin.1f4f7.com`. Their DNS records are in Cloudflare, all set to "DNS only" so that CloudFront is the only cache:

| CNAME                    | Points to                                        |
| ------------------------ | ------------------------------------------------ |
| `@` and `www`            | The public site's CloudFront address             |
| `admin`                  | The admin's CloudFront address                   |
| The certificate's record | AWS, which also uses it to renew the certificate |

To use another domain, request a certificate for it and its subdomains in `us-east-1`, add these records, and change `domain` in `infra/bin/app.ts`.

### Admin accounts

There is no public sign-up. Create an account with administrator credentials, using the `UserPoolId` that a deployment prints:

```bash
aws cognito-idp admin-create-user --user-pool-id <UserPoolId> --username <email> --user-attributes Name=email,Value=<email> Name=email_verified,Value=true
```

Cognito emails a temporary password. After the first sign-in, open this link in the same browser to add a passkey. The `signInUrl` and `clientId` are in `<admin URL>/config.json`:

```text
<signInUrl>/passkeys/add?client_id=<clientId>&redirect_uri=<admin URL>/auth/passkey-added
```

Then sign out, and sign in with the passkey to check that it works. After that, replace the password with a random one, so that only the passkey works:

```bash
aws cognito-idp admin-set-user-password --user-pool-id <UserPoolId> --username <email> --password "$(openssl rand -base64 48)aA1." --permanent
```

If the passkey is ever lost, use the same command to set a known password, sign in, and add a new passkey the same way.
