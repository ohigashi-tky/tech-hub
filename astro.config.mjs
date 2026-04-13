import { defineConfig } from "astro/config";
import cloudflare from "@astrojs/cloudflare";
import sitemap from "@astrojs/sitemap";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  site: "https://tech-news-app-24g.pages.dev",
  output: "server",
  adapter: cloudflare({
    platformProxy: {
      enabled: true,
    },
    routes: {
      extend: {
        exclude: [
          { pattern: "/sitemap-index.xml" },
          { pattern: "/sitemap-*.xml" },
        ],
      },
    },
  }),
  integrations: [
    sitemap({
      // 検索結果に出さなくていいページは除外
      filter: (page) =>
        !page.includes("/bookmarks") &&
        !page.includes("/settings") &&
        !page.includes("/api/"),
    }),
  ],
  vite: {
    plugins: [tailwindcss()],
  },
});
