/**
 * Builds the Lambda package. `sharp` includes compiled code for one operating
 * system, so it can't be bundled: this installs the build that Lambda needs
 * (Linux on ARM) next to the bundle, whatever machine this runs on.
 */
import { rm } from "node:fs/promises";
import { dirname, join } from "node:path";
import { $ } from "bun";

const dist = join(import.meta.dirname, "../dist");
await rm(dist, { recursive: true, force: true });

const result = await Bun.build({
  entrypoints: [join(import.meta.dirname, "../src/lambda.ts")],
  target: "node",
  format: "esm",
  minify: true,
  external: ["sharp"],
  outdir: dist,
  naming: "[name].mjs",
});
if (!result.success) throw new AggregateError(result.logs, "Build failed");

// Use the exact versions from the lockfile, which this install doesn't read.
const manifest = (name: string, from: string) =>
  Bun.resolveSync(`${name}/package.json`, from);
const sharpPath = manifest("sharp", import.meta.dir);
const sharp = await Bun.file(sharpPath).json();
const versions: Record<string, string> = { sharp: sharp.version };
for (const name of Object.keys(sharp.dependencies)) {
  const path = manifest(name, dirname(sharpPath));
  versions[name] = (await Bun.file(path).json()).version;
}
await Bun.write(
  join(dist, "package.json"),
  JSON.stringify({ private: true, dependencies: versions }),
);
await $`bun install --production --os=linux --cpu=arm64 --no-save --linker=hoisted`.cwd(
  dist,
);
// The musl build is for Alpine Linux; Lambda uses glibc.
await $`rm -rf ${{ raw: "node_modules/@img/*musl*" }}`.cwd(dist);
