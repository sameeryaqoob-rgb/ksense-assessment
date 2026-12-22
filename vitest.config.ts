import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // Tests must never reach the real API; every HTTP test injects a fake fetch.
    unstubGlobals: true,
  },
});
