# 1F4F7: Specification

**Status:** Approved · **Last updated:** 2026-12-21 · **Current milestone:** M0

This is the source of truth for what we are building, how it works, and what is done.
If the code and this document disagree, one of them is a bug.

**Contents:** [1. Overview](#1-overview) · [2. Features](#2-features) · [3. Architecture](#3-architecture) · [4. Data and API](#4-data-and-api) · [5. Quality targets](#5-quality-targets) · [6. CI/CD and environments](#6-cicd-and-environments) · [7. Tracker](#7-tracker) · [8. Decisions](#8-decisions)

---

## 1. Overview

1F4F7 is a minimalist photography website backed by a custom CMS. The photographer signs in to an admin area, uploads photos, and organizes them into collections. Uploads are automatically converted to web-ready formats and served worldwide through a CDN.

### Goals

1. A fast, minimal public site that puts the photographs first.
2. A CMS that makes publishing a set of photos take minutes, with no developer involved.
3. A credible demonstration of planning, infrastructure as code, CI/CD, and scalable AWS design, with **measured evidence** for every scalability claim.
4. Low running cost while traffic is low.

### Naming

The name is the Unicode code point for the camera emoji 📷 (`U+1F4F7`). Display it as **1F4F7**. Use `u1f4f7` in code, package names, and AWS resources, since some identifiers cannot start with a digit.

### Users

| User | Needs |
|---|---|
| Visitor | Browse photos quickly on any device, without an account |
| Admin (site owner) | Upload, organize, and publish photos |
| Reviewer (employer) | Understand the architecture and its trade-offs from the repo |

### Out of scope for v1

Multiple photographers or tenants, visitor accounts, comments, likes, e-commerce, search, video, RAW and HEIC files, in-browser photo editing, and multi-region failover.

---

## 2. Features

Requirement IDs are referenced by the tracker, commits, and pull requests.

### Public site

| ID | Requirement |
|---|---|
| PUB-1 | The home page shows the photos of the one collection designated as featured. Its first photo fills the screen, then shrinks to full width on scrolling. |
| PUB-2 | A header that is always visible expands into a full-screen panel listing published collections in alphabetical order, except the one on the home page, as thumbnails or as text. |
| PUB-3 | Each collection has a page at `/collections/{slug}` with its photos in the admin's order, in one full-width column. |
| PUB-6 | Browsers receive an appropriately sized image in the best format they support. Space is reserved before load so the layout does not shift. |
| PUB-7 | Draft collections, and photos that belong only to drafts, never appear in public pages. Unknown and draft URLs both return 404. |
| PUB-8 | If no featured collection is set, the home page shows a simple empty state, and every published collection is in the navigation. |

### Admin: access

| ID | Requirement |
|---|---|
| AUTH-1 | The admin signs in with a passkey that requires a fingerprint, face, or PIN. A password is only for the first sign-in. |
| AUTH-2 | There is no public sign-up. Admin accounts are created out of band. |
| AUTH-3 | Every admin API request is authorized on the server; hiding UI is not a security control. |

### Admin: photos

| ID | Requirement |
|---|---|
| PHO-1 | Upload multiple JPEG, PNG, or TIFF files at once, up to 50 MB each, into one or more chosen collections, with progress per file. "Untitled" is preselected. |
| PHO-2 | Each photo shows its status: `uploading`, `processing`, `ready`, or `failed`. |
| PHO-3 | A failed photo shows a readable reason and can be retried without uploading again. |
| PHO-4 | Edit a photo's name and caption by clicking them, and its alt text the same way. The name starts as the file name. The UI shows which photos have no alt text; the public site uses their name instead, if they were given one. |
| PHO-5 | Deleting a photo asks for confirmation, then removes it from every collection and deletes its files. |
| PHO-6 | Browse all photos across collections, most recently uploaded first. |

### Admin: collections

| ID | Requirement |
|---|---|
| COL-1 | Create, rename, describe, and delete collections. Deleting a collection does not delete its photos; any that were only in it move to "Untitled". |
| COL-2 | Slugs are generated from the title, are editable, and are unique. Renaming a collection keeps its slug, so links to it still work. |
| COL-3 | Add and remove photos. A photo can belong to several collections. An existing photo is added at the end, so the first photo stays first. Its text is shared between its collections. Removing it from its last one is refused; add it to another first, or delete the photo. |
| COL-4 | Reorder photos within a collection by drag and drop, with a keyboard alternative. Photos start in upload order, newest first, and new uploads go on top without disturbing a custom order. The first photo, which opens the collection's page, has a tinted background. Collections are always in alphabetical order; the admin's list puts the featured one first. |
| COL-5 | Choose a cover photo; the default is the first photo. |
| COL-6 | Switch a collection between draft and published. |
| COL-7 | Designate one published collection as featured. It cannot be unpublished or deleted until another is chosen. |
| COL-8 | Published changes are visible on the public site within 60 seconds. |
| COL-9 | Every photo belongs to at least one collection, enforced on the server. A default collection, "Untitled", always exists for photos that fit nowhere else. It starts as a draft, and can be renamed or published but not deleted. |

### Image processing

| ID | Requirement |
|---|---|
| IMG-1 | Generate AVIF and JPEG versions at widths of 400, 800, 1200, 1600, and 2400 px. Never upscale: a photo narrower than 2400 px gets its own width as the largest size. |
| IMG-2 | Apply EXIF orientation and convert to sRGB. |
| IMG-3 | Remove metadata, including GPS location, from every public file. |
| IMG-4 | Store dimensions, a tiny blurred placeholder, and selected camera details (camera, lens, exposure). |
| IMG-5 | Keep the original private and unmodified so versions can be regenerated later. |
| IMG-6 | Processing is idempotent: handling the same event twice produces the same result. |
| IMG-7 | Validate actual file contents, not just the extension or declared type. |

---

## 3. Architecture

Serverless and event-driven. Reads are served from the CDN edge, uploads bypass the application servers, and image processing is decoupled through a queue so each part scales independently.

```mermaid
flowchart LR
  V[Visitor] --> CF[CloudFront: public]
  CF -->|pages| SSR[Lambda: Astro site]
  CF -->|images| D[(S3: derivatives)]
  SSR --> DB[(DynamoDB)]

  A[Admin] --> CFA[CloudFront: admin]
  CFA -->|app| SPA[(S3: admin SPA)]
  CFA -->|/api/*| GW[API Gateway]
  A -.->|sign in| COG[Cognito]
  GW --> API[Lambda: API]
  API --> DB

  A -->|presigned upload| O[(S3: originals)]
  O --> Q[SQS]
  Q --> P[Lambda: image processor]
  Q -.->|repeated failure| DLQ[Dead-letter queue]
  P --> D
  P --> DB

  DB -->|stream| INV[Lambda: invalidator]
  INV --> CF
```

### Stack

| Area | Choice | Why |
|---|---|---|
| Language | TypeScript throughout | Types shared across site, admin, API, and infrastructure |
| Toolchain | Bun: packages, workspaces, scripts, tests, and bundling | One fast tool in place of several |
| Repository | Bun workspaces monorepo | One change can span app and infrastructure |
| Public site | Astro, rendered on Lambda | Complete HTML for sharing and SEO, with very little client JavaScript |
| Admin | React single-page app, using Bun's dev server and bundler | Highly interactive, no SEO needs, hosted as static files |
| API | Hono on Lambda behind API Gateway (HTTP API) | Small, typed, built-in JWT authorization at the gateway |
| Database | DynamoDB, on-demand | Known access patterns, no connection limits, no idle compute cost |
| Images | S3, SQS, and Lambda with `sharp` | Absorbs upload bursts with retries and isolation |
| Auth | Cognito | Managed credentials and passkeys |
| Infrastructure | AWS CDK | Infrastructure in the same language, testable |
| CI/CD | GitHub Actions | Visible to anyone reviewing the repo |

### Key flows

**Upload.** The admin app requests an upload. The API creates a photo record and returns a short-lived presigned POST that enforces the size limit. The browser sends the file directly to S3. S3 notifies SQS, the processor writes the derivatives, and the record becomes `ready`. The admin app polls for status while any photo is in progress. If sending the file fails, the app deletes the record.

**Processing.** An original's S3 key is its photo's ID. The processor checks the file's first bytes, decodes it once, and creates every size from plain pixels, so no metadata can carry over. If the photo is deleted meanwhile, the new files are removed.

**Failure.** SQS retries a failed job up to three times, then moves it to the dead-letter queue and an alarm fires. Permanent errors, such as a corrupt file, are marked `failed` immediately without retrying. Uploads that are never completed expire after 24 hours.

**Publish.** Publishing never rebuilds or redeploys the site. Astro renders pages on request from the database, and pages are cached at the edge. A relevant database change triggers the invalidator, which batches changes and clears `/` and `/collections/*`. Image URLs include a version and are cached for one year, so they never need invalidating.

**Image URLs.** Images are served from the public site at `/images/{photoId}/{version}/{width}.{format}`, for example `/images/abc123/1/800.avif`. The path is also the S3 key, so CloudFront needs no rewriting.

### Security

- All buckets are private. CloudFront reaches S3 and the site's Lambda through origin access control.
- Each Lambda has its own least-privilege role. The public site's role is read-only.
- Admins sign in with a passkey on a page hosted by Cognito, so the app never handles credentials. Once a passkey is added, the password is replaced with a random one that nobody knows, because Cognito can't turn passwords off. Email can't be used to recover an account; that takes AWS credentials. The app uses the authorization code flow with PKCE and keeps its tokens in session storage, which is cleared when the tab closes. Refresh tokens last a day and work once.
- API Gateway checks the access token on every route except the health check, and the API refuses any request without a signed-in admin.
- CI uses short-lived credentials through OIDC; no AWS keys are stored in GitHub.
- HTTPS only, with security headers including a content security policy. API requests are throttled.
- S3 versioning protects originals, and deleted originals stay recoverable for 30 days. Point-in-time recovery protects the database. Photos and the database are kept if the stack is deleted.

### Repository layout

```text
apps/
  web/              Public Astro site
  admin/            React admin app
services/
  api/              Admin API
  image-processor/  Derivative generation
  invalidator/      CDN invalidation
packages/
  core/             Domain types, validation, data access
infra/              CDK app
tests/              End-to-end and load tests
docs/               Decision records, runbook, load-test results
```

---

## 4. Data and API

### DynamoDB (single table)

| Item | PK | SK | Notable attributes |
|---|---|---|---|
| Collection | `COL#{id}` | `META` | title, slug, description, status, coverPhotoId, rank |
| Slug claim | `SLUG#{slug}` | `META` | collectionId; guarantees uniqueness |
| Photo | `PHOTO#{id}` | `META` | status, fileName, contentType, title, caption, alt, version, createdAt, collectionCount; once ready: width, height, placeholder, camera; if failed: failureReason |
| Membership | `COL#{collectionId}` | `PHOTO#{photoId}` | rank |
| Site settings | `SITE` | `SETTINGS` | featuredCollectionId |

| Access pattern | How |
|---|---|
| Collection by slug | Slug claim, then collection |
| All collections | GSI1: `COLLECTIONS`, then sorted by title in code |
| Photos in a collection, in order | GSI1: `COL#{id}`, highest rank first, then batch get photos |
| All photos, newest first | GSI1: `PHOTOS`, sorted by creation time |
| Collections containing a photo | GSI2: `PHOTO#{id}`, set only on memberships |

`packages/core` defines and validates the fields (`photo.ts`) and the table's keys (`db/table.ts`). A photo moves from `uploading` to `processing`, then to `ready` or `failed`; a failed photo can go back to `processing`. Each change checks the current status, so repeated queue messages are harmless and updates never recreate a deleted photo.

Ranks are strings of digits, highest first. A new upload's rank is the time it was added, so the newest comes first; adding an existing photo to a collection gives it a rank just below the last one; moving an item gives it a rank between its new neighbors, which updates one record (`rank.ts`). A photo and its memberships are created in one transaction, which fails if a chosen collection does not exist. Slug changes and featured-collection rules use transactions.

### Admin API

All routes require a valid admin token. Inputs are validated with shared schemas. The list of all photos is paginated; a collection returns all of its photos at once.

| Method and path | Purpose |
|---|---|
| `POST /api/photos` | Create a photo record and get an upload URL |
| `GET /api/photos` | List photos |
| `GET /api/photos/{id}` | Get one photo, including status |
| `PATCH /api/photos/{id}` | Edit title, caption, alt text |
| `GET /api/photos/{id}/collections` | List the collections a photo is in |
| `POST /api/photos/{id}/retry` | Reprocess a failed photo |
| `DELETE /api/photos/{id}` | Delete a photo |
| `GET /api/collections` | List collections, including drafts |
| `POST /api/collections` | Create a collection |
| `GET /api/collections/{id}` | Get a collection and its photos |
| `PATCH /api/collections/{id}` | Edit details, status, or cover |
| `DELETE /api/collections/{id}` | Delete a collection |
| `POST /api/collections/{id}/photos` | Add a photo to the collection |
| `PUT /api/collections/{id}/photos/{photoId}` | Move a photo to follow another (`afterId`) or to the top |
| `DELETE /api/collections/{id}/photos/{photoId}` | Remove a photo |
| `PUT /api/settings/featured/{collectionId}` | Set the featured collection |

---

## 5. Quality targets

These are targets, not results. Record measurements in `docs/` and quote only measured numbers on a resume.

| Area | Target | Verified by |
|---|---|---|
| Page speed | Largest Contentful Paint under 2.0 s on simulated mobile | Lighthouse in CI |
| Edge scale | 1,000 requests/s for 10 minutes, errors under 0.1%, p95 under 200 ms | k6 load test |
| Origin scale | 50 uncached requests/s, p95 under 800 ms | k6, bypassing cache |
| Processing scale | 500 photos uploaded in a burst, all processed within 10 minutes, none lost | Pipeline load test |
| Availability | 99.9% monthly | Uptime check |
| Accessibility | WCAG 2.2 AA | Automated checks plus a manual keyboard pass |
| Cost | Under $15/month at low traffic, excluding the domain | AWS Budgets alert; estimate to be validated in M0 |

**Testing:** unit tests for domain logic, integration tests for data access and image processing, infrastructure assertions for security-critical settings, and a small end-to-end suite covering sign-in, upload, publish, and public view.

**Observability:** structured logs with correlation IDs, tracing, one dashboard, and alarms on error rate, latency, dead-letter queue depth, and queue age.

---

## 6. CI/CD and environments

| Environment | Purpose | Deployed |
|---|---|---|
| Local | Development and tests | `bun run dev` |
| Production (`prod`) | Live site | Automatically on merge to `main` |

One AWS account and one deployed environment are enough for a single-operator site (D-9). The environment name is a CDK setting, so a staging environment can be added in its own account without restructuring.

```mermaid
flowchart LR
  PR[Pull request] --> C[Lint, types, tests, build, CDK diff]
  C --> M[Merge to main]
  M --> P[Deploy: canary]
  P --> H{Alarms healthy?}
  H -->|yes| F[Full traffic]
  H -->|no| R[Automatic rollback]
  F --> S[Smoke and end-to-end tests]
```

- The role GitHub deploys with trusts only this repository's `main` branch. It lives in its own stack, `u1f4f7-github`, which an administrator deploys by hand. The role can change anything in the account through CloudFormation, so protecting `main` protects the account.
- `main` is protected, and changes arrive through pull requests with passing checks.
- API and site Lambdas shift traffic gradually and roll back automatically on alarms.
- Database changes must be backward compatible so that rollback is always safe.

---

## 7. Tracker

**Legend:** `[ ]` to do · `[~]` in progress · `[x]` done · `[!]` blocked (say why)

**Rules:** Mark a task `[~]` when starting it. Mark it `[x]` only when it is merged, tested, and deployed (once deployment exists). Update this section in the same pull request as the work.

| Milestone | Outcome | Status |
|---|---|---|
| M0 | Foundations are ready | In progress |
| M1 | A trivial app deploys through the full pipeline | In progress |
| M2 | An uploaded photo is processed automatically | In progress |
| M3 | Photos and collections can be managed | In progress |
| M4 | The public site is live | In progress |
| M5 | Reliability and scale are proven | Not started |
| M6 | The project is ready to show employers | Not started |

### M0: Foundations
- [x] M0-1 Review and approve this specification
- [ ] M0-2 Resolve the open questions in section 8
- [x] M0-3 Create the public GitHub repo and monorepo with linting, type checks, and tests
- [~] M0-4 Set up the AWS account, admin access with MFA, and budget alerts
- [~] M0-5 Check Lambda concurrency quotas and request increases. The limit is 10 for the whole account, so the image processor is capped at 4. Raise the cap once the quota increases.
- [ ] M0-6 Validate the monthly cost estimate
- [x] M0-7 Register the domain and set up DNS

### M1: Walking skeleton
- [x] M1-1 CDK app with per-environment configuration
- [x] M1-2 Placeholder Astro site on Lambda behind CloudFront, with HTTPS
- [x] M1-3 Placeholder API and admin app behind CloudFront
- [x] M1-4 GitHub OIDC deployment role
- [~] M1-5 Pull request checks (CDK diff to be added with AWS access)
- [x] M1-6 Automatic deploy on merge, followed by a smoke test

### M2: Image pipeline
- [x] M2-1 Table, buckets, queue, and dead-letter queue
- [x] M2-2 Photo domain model and data access
- [x] M2-3 Cognito and API authorization (AUTH-1 to AUTH-3)
- [x] M2-4 Upload endpoint with presigned POST (PHO-1)
- [x] M2-5 Image processor (IMG-1 to IMG-7)
- [ ] M2-6 Failure handling, retry, and expiry of abandoned uploads (PHO-3). Until then, a failed or abandoned photo can be deleted and uploaded again.

### M3: Admin
- [~] M3-1 Admin shell and sign-in
- [~] M3-2 Upload screen with progress and status (PHO-1 to PHO-3). Uploads into one collection at a time; more can be chosen afterwards. Retrying a failed photo comes later.
- [~] M3-3 Photo library, editing, and deletion (PHO-4 to PHO-6). Names, captions, alt text, and deletion are done; the library comes later.
- [~] M3-4 Collections API (COL-1 to COL-7). Creating, renaming, publishing, featuring, and choosing and reordering photos are done.
- [~] M3-5 Collection management and reordering screens (COL-1 to COL-7). Creating, renaming, publishing, featuring, and choosing and reordering photos are done.

### M4: Public site
- [x] M4-1 Visual design: layout, typography, and photo grid
- [x] M4-2 Home page and navigation (PUB-1, PUB-2, PUB-8)
- [x] M4-3 Collection pages and responsive images (PUB-3, PUB-6, PUB-7)
- [~] M4-5 Edge caching and invalidation (COL-8). Pages are cached for 60 seconds; longer caching with invalidation comes later.
- [ ] M4-6 Sitemap, metadata, and accessibility pass
- [ ] M4-7 End-to-end test suite in the pipeline

### M5: Reliability and scale
- [ ] M5-1 Dashboards, alarms, and tracing
- [ ] M5-2 Canary deployment, with a rehearsed automatic rollback
- [ ] M5-3 Security headers, throttling, and permissions review
- [ ] M5-4 Load tests, with results written up
- [ ] M5-5 Rehearsed backup restore, documented in a runbook

### M6: Portfolio
- [ ] M6-1 README with architecture diagram, trade-offs, and screenshots
- [ ] M6-2 Decision records for the major choices
- [ ] M6-3 Short demo video of the admin area, since it is not publicly accessible
- [ ] M6-4 Resume bullets using measured results

### Later ideas
- Visitor-facing camera details, automatic alt-text suggestions, scheduled publishing, private client galleries, preview environments per pull request, web application firewall

---

## 8. Decisions

### Confirmed

| ID | Decision | Alternative | Trade-off accepted | Date |
|---|---|---|---|---|
| D-1 | Serverless | Containers on ECS Fargate | Cold starts and AWS coupling, in exchange for scaling with little idle cost. Does not demonstrate container orchestration. | 2026-12-21 |
| D-5 | AWS CDK | Terraform | AWS only, in exchange for TypeScript throughout. | 2026-12-21 |
| D-2 | DynamoDB | Aurora PostgreSQL | Less flexible queries, in exchange for simpler scaling and operations. | 2026-12-21 |
| D-3 | Astro site plus separate React admin | One Next.js app | Two front ends, in exchange for a very light public site and isolation of admin code. | 2026-12-21 |
| D-4 | Generate image sizes on upload | Resize on request | More storage, in exchange for predictable delivery and a simpler read path. | 2026-12-21 |
| D-6 | Single region with global CDN | Multi-region | A regional outage affects uncached pages and the admin area. | 2026-12-21 |
| D-7 | Compose AWS services directly with CDK | AWS Amplify (Gen 3) | More infrastructure to build and own, in exchange for control over caching, queues, and rollback, which this project exists to demonstrate. | 2026-12-21 |
| D-8 | Bun as the toolchain | pnpm with Node.js, Vite, and Vitest | Newer tool with less AWS documentation, in exchange for one fast toolchain. Lambda itself runs Node.js (D-11). | 2026-12-21 |
| D-9 | One AWS account and one deployed environment | Separate staging and production accounts | No production-like rehearsal before release, in exchange for simplicity suited to one operator. Mitigated by pull request checks, canary releases, and rollback. | 2026-12-21 |
| D-10 | Region `us-east-1` | A region nearer the admin | Slightly slower admin requests from elsewhere, in exchange for keeping CloudFront certificates and everything else in one region. | 2026-12-21 |
| D-11 | Bun-built bundles on Lambda's managed Node.js runtime | Bun as a custom runtime; Lambda Web Functions | Production runs a different runtime from development, in exchange for AWS patching it. Lambda code avoids Bun-only APIs. Web Functions can be revisited once CDK support is confirmed. | 2026-12-21 |
| D-12 | AVIF and JPEG images only | Also WebP | Browsers that support WebP but not AVIF get larger JPEG files, in exchange for a third fewer files. Sizes can be regenerated from originals if this changes. | 2026-12-22 |
| D-13 | Passkeys for admin sign-in | Password with an authenticator app | Disabling the password is a manual step for each account, in exchange for sign-in that resists phishing and needs no codes. | 2026-12-22 |

Context: the project targets senior full-stack roles and expects about 100 visitors a month. Low idle cost matters, and container and Terraform experience will be shown elsewhere.

### Open questions

| ID | Question | Needed by |
|---|---|---|
| Q-3 | Should v1 include an About or Contact page? | M4-1 |

### Change log

| Date | Change |
|---|---|
| 2026-12-21 | Initial draft |
| 2026-12-21 | Confirmed D-1 (serverless) and D-5 (AWS CDK); closed Q-4 |
| 2026-12-21 | Evaluated and declined Amplify (D-7); confirmed D-2, D-3, D-4, D-6; approved the spec; added Q-5 |
| 2026-12-21 | Named the project 1F4F7; adopted Bun (D-8); added Q-6; clarified that publishing needs no rebuild; set up the monorepo locally |
| 2026-12-21 | Chose one account and environment (D-9), `us-east-1` (D-10), and the Node.js Lambda runtime (D-11); closed Q-2, Q-5, Q-6 |
| 2026-12-22 | First deployment to AWS; added the GitHub deploy role, deploy on merge, and smoke tests |
| 2026-12-22 | Added photo storage: table, buckets, and queues; defined image URLs |
| 2026-12-22 | Added the photo model and data access, tested against DynamoDB Local |
| 2026-12-22 | Every photo must belong to a collection, with "Untitled" as the default (COL-9); collections start newest upload first |
| 2026-12-22 | Added the image processor; found the account's Lambda limit is 10; chose AVIF and JPEG without WebP (D-12) |
| 2026-12-22 | Tested the image processor live; added admin sign-in with passkeys (D-13) and API authorization |
| 2026-12-22 | Aimed for a minimum viable product first: added uploads and a minimal admin to create, fill, publish, and feature collections |
| 2026-12-23 | Removed the photo viewer and shareable photo links (PUB-4, PUB-5, M4-4), which were never asked for; added inline editing and photo ordering to the admin; photos can be added to several collections; collections are now in alphabetical order instead of a custom one |
| 2026-12-23 | Adding an existing photo to a collection puts it at the end instead of on top; uploads still go on top |
| 2026-12-23 | Connected the domain `1f4f7.com` (M0-7), with the admin at `admin.1f4f7.com`; closed Q-1 |
