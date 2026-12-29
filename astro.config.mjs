import { defineConfig } from 'astro/config';
import sitemap from '@astrojs/sitemap';
import mdx from '@astrojs/mdx';

export default defineConfig({
  site: 'https://stefanahman.com',
  // Unlisted pages: public by link, and left out of the sitemap.
  integrations: [
    sitemap({ filter: (page) => !['/fit', '/gallery'].some((path) => new URL(page).pathname.startsWith(path)) }),
    mdx(),
  ],
  // In `pnpm dev`, the fit check's API is the local prototype server (`pnpm fit`).
  vite: { server: { proxy: { '/api/fit': 'http://127.0.0.1:8787' } } },
  markdown: {
    shikiConfig: {
      theme: 'github-dark-dimmed',
      wrap: true,
    },
  },
});
