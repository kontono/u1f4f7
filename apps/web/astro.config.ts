import node from "@astrojs/node";
import { defineConfig } from "astro/config";

export default defineConfig({
  // Pages are rendered on request and cached by the CDN, so publishing a photo
  // never needs a site rebuild.
  output: "server",
  adapter: node({ mode: "standalone" }),
});
