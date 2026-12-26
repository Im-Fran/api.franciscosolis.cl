import { fileURLToPath } from 'node:url'
import { cloudflareTest } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

/**
 * Tests run inside `workerd` through `@cloudflare/vitest-plugin`, not in Node: this Worker
 * uses the Workers runtime globals, and a Node-based test double would validate a runtime the code
 * never actually executes on.
 */
export default defineConfig({
  plugins: [
    cloudflareTest({
      // The real `wrangler.jsonc` is reused so the test runtime matches production (compatibility
      // date and flags included) instead of drifting from it.
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          // Never a real token: every GitHub call is stubbed in the tests.
          GH_TOKEN: 'test-github-token',
          // Never a real token either: every Banco Central de Chile call is stubbed too.
          BCCH_API_TOKEN: 'test-bcch-token',
        },
      },
    }),
  ],
  resolve: {
    // Wrangler reads the `@/*` mapping straight from tsconfig when it bundles; Vite does not, so
    // it has to be restated here or every `@/…` import fails to resolve under test.
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    // Off by default before Vitest 5. Several suites count calls across the tests of a file.
    clearMocks: false,
    include: ['test/**/*.test.ts'],
    coverage: {
      // workerd exposes no V8 coverage hooks, so instrumentation is the only provider that works.
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html', 'lcov'],
    },
  },
})
