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

`bun run check` runs formatting, lint, type checks, and tests. `bun run synth` builds the apps and generates the CloudFormation template from `infra/`, without needing AWS credentials.
