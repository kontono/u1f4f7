<div align="center">

# 📷 1F4F7

**A minimalist photography website with its own CMS, running serverless on AWS.**

[![CI](https://github.com/kontono/u1f4f7/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/kontono/u1f4f7/actions/workflows/ci.yml)
[![Website](https://img.shields.io/website?url=https%3A%2F%2F1f4f7.com&label=1f4f7.com)](https://1f4f7.com)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![Bun](https://img.shields.io/badge/Bun-000000?logo=bun&logoColor=white)
![Astro](https://img.shields.io/badge/Astro-BC52EE?logo=astro&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![AWS CDK](https://img.shields.io/badge/AWS_CDK-FF9900)

[Live site](https://1f4f7.com) · [Features](#features) · [Architecture](#architecture) · [Development](#development) · [Deploy your own](#deploy-your-own) · [Specification](SPEC.md)

<a href="https://1f4f7.com"><img src="docs/images/screenshot.jpg" alt="Left: the admin, with a collection's upload area and photo grid. Right: the same collection on the public site, with its title over a full-width photo." width="100%"></a>

</div>

Upload photos, arrange them into collections, and publish. Each photo is converted to web-ready sizes automatically and served through a global CDN. The name is the Unicode code point for the camera emoji, `U+1F4F7`.

## Features

### Public site

- **Photos first.** Enjoy a full-width layout that presents photos front and center.
- **Smooth navigation.** Pages crossfade with CSS View Transitions.
- **Fast in any client.** Browsers choose from up to five sizes in AVIF or JPEG.

### Admin

- **Bulk uploads.** Drop in JPEG, PNG, or TIFF files up to 50 MB each and follow the progress of every file.
- **Flexible collections.** Drag photos into order, put one photo in several collections, and choose which collection is on the home page.
- **Drafts.** Collections stay private until published. Changes to published ones are live within about a minute, without a rebuild.
- **Inline editing.** Click a name, caption, or alt text to change it.
- **Passkey sign-in.** Use a fingerprint, face, or PIN instead of a password.

### Privacy

- **No hidden data.** Location and all other metadata are removed from every public image.
- **Private originals.** Uploaded files are kept unmodified in S3 storage.

## Architecture

```mermaid
flowchart LR
  V[Visitor] --> CF[CloudFront: public site]
  CF -->|pages| SSR[Lambda: Astro]
  CF -->|images| D[(S3: resized photos)]
  SSR --> DB[(DynamoDB)]

  A[Admin] --> CFA[CloudFront: admin]
  A -.->|signs in| COG[Cognito]
  CFA -->|app| SPA[(S3: React app)]
  CFA -->|API requests| GW[API Gateway]
  GW --> API[Lambda: Hono API]
  API --> DB

  A -->|uploads directly| O[(S3: originals)]
  O --> Q[SQS]
  Q --> P[Lambda: image processor]
  Q -.->|after 3 failures| DLQ[Dead-letter queue]
  P --> D
  P --> DB
```

| Area           | Built with                                                            |
| -------------- | --------------------------------------------------------------------- |
| Public site    | Astro, rendered on Lambda and cached by CloudFront                    |
| Admin          | React, TanStack Query, and dnd-kit                                    |
| API            | Hono on Lambda, behind API Gateway                                    |
| Data           | DynamoDB, in a single table                                           |
| Images         | S3, SQS, and Lambda with sharp                                        |
| Sign-in        | Cognito with passkeys                                                 |
| Infrastructure | AWS CDK                                                               |
| CI/CD          | GitHub Actions                                                        |
| Tooling        | Bun for packages, scripts, tests, and bundling; TypeScript throughout |

### Design choices

- **Uploads skip the API.** The browser sends files straight to S3 with a pre-signed URL.
- **A queue absorbs bursts.** Photos wait in SQS and are processed a few at a time. Failed jobs are retried, then set aside for inspection.
- **Publishing isn't deploying.** Pages are rendered from the database and cached with Cloudfront.
- **Access kept narrow.** Each Lambda has only the permissions it needs. GitHub Actions signs in with short-lived credentials.

[SPEC.md](SPEC.md) covers the requirements, data model, API, and the trade-offs behind each decision. It also tracks what's planned.

### Repository layout

```text
apps/
  web/              Public site
  admin/            Admin app
services/
  api/              Admin API
  image-processor/  Resizes and converts uploads
packages/
  core/             Shared types, validation, and data access
infra/              CDK app, infrastructure tests, and smoke tests
```

## Development

You need [Bun](https://bun.com) 1.5 or later, and Docker for the local database. You don't need an AWS account.

```bash
bun install
bun run dev
```

| App         | URL                              |
| ----------- | -------------------------------- |
| Public site | http://localhost:4321            |
| Admin       | http://localhost:3000            |
| API         | http://localhost:3001/api/health |

Uploads and image processing work locally too. Photos go to a temporary folder, and the database is emptied when its container stops.

| Command                    | What it does                                                |
| -------------------------- | ----------------------------------------------------------- |
| `bun run check`            | Checks formatting, lint, and types, and runs the unit tests |
| `bun run test:integration` | Tests the database code and API against DynamoDB Local      |
| `bun run synth`            | Builds everything and generates the CloudFormation template |
| `docker compose down`      | Stops the local database                                    |

## Deploy your own

You need an AWS account, the [AWS CLI](https://aws.amazon.com/cli/) signed in with administrator access, and a domain whose DNS you can edit. Everything runs in `us-east-1`. AWS may charge for what you use.

### 1. Request a certificate

Fork and clone this repository, then request a certificate that covers your domain and its subdomains:

```bash
aws acm request-certificate --region us-east-1 --domain-name example.com --subject-alternative-names "*.example.com" --validation-method DNS
```

Get the validation record, using the ARN that the command printed. Add it to your DNS as a CNAME, and keep it there so that AWS can renew the certificate:

```bash
aws acm describe-certificate --region us-east-1 --certificate-arn <arn> --query "Certificate.[Status, DomainValidationOptions[0].ResourceRecord]"
```

Continue once the status is `ISSUED`.

### 2. Add your settings

| Setting         | File                | Value                                                                       |
| --------------- | ------------------- | --------------------------------------------------------------------------- |
| `domain`        | `infra/bin/app.ts`  | Your domain, and the last part of the certificate's ARN, after the `/`      |
| `repository`    | `infra/bin/app.ts`  | Your fork's `sub_claim_prefix` from the command below, without `repo:`      |
| `DOMAIN_PREFIX` | `infra/lib/auth.ts` | A name for your sign-in page's address that no other AWS customer has taken |

```bash
gh api repos/<owner>/<repo>/actions/oidc/customization/sub
```

### 3. Deploy

```bash
bun install
bun run build
bun run --cwd infra cdk bootstrap
bun run --cwd infra deploy
```

### 4. Point your domain at CloudFront

List the two CloudFront addresses:

```bash
aws cloudfront list-distributions --query "DistributionList.Items[].[Comment, DomainName]" --output table
```

Then add these DNS records:

| Name    | Type  | Points to                            |
| ------- | ----- | ------------------------------------ |
| `@`     | CNAME | The public site's CloudFront address |
| `www`   | CNAME | The public site's CloudFront address |
| `admin` | CNAME | The admin's CloudFront address       |

Your DNS provider must support a CNAME, or an equivalent such as ALIAS, on the root domain. On Cloudflare, set the records to "DNS only" so that CloudFront is the only cache.

Once the addresses work, test the live site:

```bash
bun run smoke
```

### 5. Create your admin account

There is no public sign-up. Create an account with the `UserPoolId` that the deployment printed:

```bash
aws cognito-idp admin-create-user --region us-east-1 --user-pool-id <UserPoolId> --username <email> --user-attributes Name=email,Value=<email> Name=email_verified,Value=true
```

Cognito emails you a temporary password. Sign in at `https://admin.example.com`, then open this link in the same browser to add a passkey. The `signInUrl` and `clientId` are in `https://admin.example.com/config.json`:

```text
<signInUrl>/passkeys/add?client_id=<clientId>&redirect_uri=https://admin.example.com/auth/passkey-added
```

Sign out, and sign in with the passkey to check that it works. Then replace the password with a random one, so that only the passkey works:

```bash
aws cognito-idp admin-set-user-password --region us-east-1 --user-pool-id <UserPoolId> --username <email> --password "$(openssl rand -base64 48)aA1." --permanent
```

If you lose the passkey, use the same command to set a password you know, then sign in and add a new one.

### 6. Deploy on every merge (optional)

Create the role that GitHub Actions deploys with:

```bash
bun run --cwd infra deploy:github
```

Save the `DeployRoleArn` it prints as an Actions secret named `AWS_DEPLOY_ROLE_ARN`, and enable Actions on your fork. Every push to `main` is then checked, deployed, and tested live. Anyone who can push to `main` can change your AWS account, so protect the branch.
