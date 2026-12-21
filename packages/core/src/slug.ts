/**
 * Turns a collection title into a URL slug (COL-2).
 * Returns an empty string when the title has no usable characters, so callers
 * must ask for a slug in that case.
 */
export function slugify(title: string): string {
  return title
    .normalize("NFKD")
    .replace(/\p{Mark}/gu, "")
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}
