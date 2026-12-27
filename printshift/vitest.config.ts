import { defineConfig } from 'vitest/config';

// The website's config points Vite at web/, and the tests live beside it.
export default defineConfig({ test: { include: ['tests/*.test.ts'] } });
