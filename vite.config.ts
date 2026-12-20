import { defineConfig } from 'vitest/config';

// GitHub Pages serves the site under /watch-fit/
export default defineConfig({
  base: process.env.BASE_PATH ?? '/watch-fit/',
  build: { target: 'es2020' },
  test: { include: ['tests/**/*.test.ts'] },
});
