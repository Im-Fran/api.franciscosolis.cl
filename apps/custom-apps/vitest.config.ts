import { fileURLToPath } from 'node:url'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

// The real migrations directory, handed to each test file's isolated D1 instance by `test/setup.ts`.
const migrations = await readD1Migrations(fileURLToPath(new URL('./migrations', import.meta.url)))

export default defineConfig({
  plugins: [
    cloudflareTest({
      // The top-level config, with no named `test` environment: nothing here opens a remote proxy
      // session (no `ai`), and Miniflare simulates D1, the queue and the rate limiters locally.
      wrangler: { configPath: './wrangler.jsonc' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
          // Test-only: signs nothing outside the suite. Production and dev each have their own secret.
          UPDATE_DOWNLOAD_SECRET: 'test-update-download-secret',
        },
        serviceBindings: {
          // Loud by default. A test that needs the key set stubs it with `stubJwks`.
          AUTH: () => new Response('the AUTH service binding was not stubbed', { status: 503 }),
        },
      },
    }),
  ],
  resolve: {
    alias: {
      // Wrangler reads this from tsconfig when it bundles; Vite does not, so it has to be restated.
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Mirrors the `alias` block in wrangler.jsonc, so the suite exercises the bundle as it ships.
      'prettier/standalone': fileURLToPath(new URL('../../packages/emails/src/prettier-stub.ts', import.meta.url)),
      'prettier/plugins/html': fileURLToPath(new URL('../../packages/emails/src/prettier-stub.ts', import.meta.url)),
    },
  },
  test: {
    // Off by default before Vitest 5. Several suites count calls across the tests of a file.
    clearMocks: false,
    include: ['test/**/*.test.ts'],
    // The maintenance suite renders emails and makes many D1 round trips per test; the 5 s default
    // timed out at random under load (a full-monorepo run), so give each test and hook real headroom.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    setupFiles: ['./test/setup.ts'],
    coverage: {
      // istanbul, not v8: workerd exposes no V8 coverage hooks.
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html', 'lcov'],
    },
  },
})
