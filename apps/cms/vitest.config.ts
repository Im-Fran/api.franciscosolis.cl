import { fileURLToPath } from 'node:url'
import { cloudflareTest, readD1Migrations } from '@cloudflare/vitest-plugin'
import { defineConfig } from 'vitest/config'

/**
 * The migrations are read here, on the Node side, and handed to the test Worker as a binding: the
 * suite then applies them to the isolated D1 instance of every test file. Tests therefore run
 * against the same schema production does, and a migration that does not apply cleanly fails the
 * build instead of surfacing later.
 */
const migrations = await readD1Migrations(fileURLToPath(new URL('./migrations', import.meta.url)))

export default defineConfig({
  plugins: [
    cloudflareTest({
      // The `test` environment, not the top-level config. It is identical apart from leaving out
      // the `ai` binding, which this pool answers by opening a remote proxy session against the
      // real Cloudflare account — see the long comment on `env.test` in wrangler.jsonc. Its vars
      // also point `AUTH_JWKS_URL`/`AUTH_ISSUER` at an unroutable test host, so a request that
      // escapes a stub fails instead of reaching the real auth Worker.
      wrangler: { configPath: './wrangler.jsonc', environment: 'test' },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: migrations,
        },
        // The real binding points at the deployed `auth` Worker, which is not part of this
        // project. `stubJwks` replaces `env.AUTH` per test file; this stands in so the runtime can
        // start at all, and answers loudly rather than silently if a test forgets to stub.
        serviceBindings: {
          AUTH: () => new Response('the AUTH service binding was not stubbed', { status: 503 }),
        },
      },
    }),
  ],
  resolve: {
    alias: {
      // Wrangler reads the `@/*` mapping straight from tsconfig when it bundles; Vite does not, so
      // it has to be restated here or every `@/…` import fails to resolve under test.
      '@': fileURLToPath(new URL('./src', import.meta.url)),
      // Mirrors the `alias` block in wrangler.jsonc, which keeps Prettier out of the deployed
      // bundle. Restating it here is what makes the suite exercise the Worker as it actually
      // ships: a react-email upgrade that starts needing the formatter at render time fails a
      // test rather than a production send.
      'prettier/standalone': fileURLToPath(new URL('../../packages/emails/src/prettier-stub.ts', import.meta.url)),
      'prettier/plugins/html': fileURLToPath(new URL('../../packages/emails/src/prettier-stub.ts', import.meta.url)),
    },
  },
  test: {
    // Off by default before Vitest 5. Several suites count calls across the tests of a file.
    clearMocks: false,
    include: ['test/**/*.test.ts'],
    setupFiles: ['./test/setup.ts'],
    coverage: {
      // workerd exposes no V8 coverage hooks, so instrumentation is the only provider that works.
      provider: 'istanbul',
      include: ['src/**/*.ts'],
      reporter: ['text', 'html', 'lcov'],
    },
  },
})
