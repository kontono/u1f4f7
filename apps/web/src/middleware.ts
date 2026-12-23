import { defineMiddleware } from "astro:middleware";

/**
 * Lets CloudFront keep a page for a minute, so changes show up quickly (COL-8).
 * Server errors are left out, so they aren't kept as if they were pages.
 */
export const onRequest = defineMiddleware(async (_context, next) => {
  const response = await next();
  if (response.status < 500) {
    response.headers.set("Cache-Control", "public, max-age=0, s-maxage=60");
  }
  return response;
});
