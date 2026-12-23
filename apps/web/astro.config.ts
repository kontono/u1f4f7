import node from "@astrojs/node";
import { defineConfig } from "astro/config";

export default defineConfig({
  // Pages are rendered on request and cached by the CDN, so publishing a photo
  // never needs a site rebuild.
  output: "server",
  adapter: node({ mode: "standalone" }),
  vite: {
    plugins: [
      {
        name: "bundle-dependencies",
        apply: "build",
        // Only the build output is sent to Lambda, without node_modules.
        config: () => ({ ssr: { noExternal: true } }),
      },
    ],
    // The local API serves images, as CloudFront does in AWS.
    server: { proxy: { "/images": "http://localhost:3001" } },
  },
});
