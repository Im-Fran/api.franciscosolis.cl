# CLAUDE.md

## LANGUAGE RULE — MANDATORY, NO EXCEPTIONS

ALL code, comments, variable/function names, commit messages, PR descriptions, and any
other written content in this repository MUST be in English. This applies regardless of
the language the user writes to Claude Code in. Never write Spanish (or any other
language) into files, commits, or code in this repo.

## Repo purpose

Single pnpm monorepo for the public REST API behind **franciscosolis.cl**. It wires
together seven Cloudflare Workers, all living directly in this repo:

- `apps/api` — public gateway Worker, deployed to `api.franciscosolis.cl`.
- `apps/landing` — internal Worker with the landing page's GitHub stats and Chilean economic
  indicators (observed dollar, UF, UTM from the Banco Central de Chile API), only reachable
  from `apps/api` via a Cloudflare service binding, never public directly.
- `apps/auth` — internal Worker with centralized authentication: a full OAuth 2.0 + OpenID
  Connect provider (authorization code + PKCE, rotatable client secrets, magic link and Google
  providers, D1-backed users/roles/permissions), also reachable only through `apps/api`, at
  `/auth/*`.
- `apps/cms` — internal Worker with the CMS behind the landing page (content collections,
  legal pages, outgoing email), reachable through `apps/api` at `/cms/*`. Public reads of
  published content, editorial writes gated to `@franciscosolis.cl` accounts.
- `apps/marketplace` — internal Worker with the **storefront**: one product page per thing built
  here, all to the same house standard (a banner, then Overview / Releases / Wiki / Reviews /
  Contact tabs, plus a sidebar), reachable through `apps/api` at `/marketplace/*`. It replaced
  `apps/pages`, which was the same Worker under a smaller name. Public reads, editorial writes gated
  to `@franciscosolis.cl` accounts carrying `marketplace:editor`, under a client application of its
  own. It is the one Worker that **takes money**: a product can be paid
  for or donated to through MercadoPago Checkout Pro, and its builds live in R2 and are served
  against a signed per-request ticket rather than from a bucket URL, on four release channels
  (`nightly` / `beta` / `rc` / `release`) whose pre-release half a donation product may reserve for
  supporters. It runs the back office around those payments — per-product sales, sales recorded by
  hand for cash or a transfer, vouchers (receipts) and refunds — sends the one kind of mail it has,
  the receipt, and carries the **reviews** the people who obtained a product wrote about it, with
  the rating window a release can restart.
- `apps/notifications` — internal Worker with the **notification centre**, reachable through `apps/api`
  at `/notifications/*`: the in-site list behind the bell on the website, per-category preferences for
  push and email, Web Push (VAPID) subscriptions, and the daily/weekly email digests. It is the one
  Worker here that *consumes another Worker's queue*: `auth`, `marketplace` and `custom-apps` publish
  events onto `franciscosolis-notifications` rather than calling it, and it turns each into a notification row, a
  push and — when the event is emailable and the account's preferences say so — an email or a digest
  line. Only tokens minted for the website (`franciscosolis-web`) are accepted, and every row belongs
  to the token's own `sub`.
- `apps/custom-apps` — internal Worker behind the **bespoke apps built for clients**: a small CRM
  (companies with a validated RUT, contacts with roles), the apps, their public keys, every
  installation of them, presence, telemetry and the kill switch, and their **remote operation**:
  socket presence on a Durable Object per installation, commands from a closed catalogue,
  screenshots in R2, feature flags and a versioned remote config, in-app messages, remote logs,
  grouped crash reports and alerts delivered through the notification centre, and their **releases**:
  Ed25519-signed builds uploaded from CI with a token of their own, channels and staged rollout, a
  minimum version, the offer an A/B updater installs from (downloaded through short-lived signed
  links), its reports, an automatic pause and rollback, and their **contracts**: hours included per
  cycle with rollover and overage, the hand-kept work log, and contract ends that warn the client and
  put the covered apps in grace, and their **support tickets**, opened from inside a client's app and
  answered from the panel, and their **scheduled maintenances**: windows suggested from the usage
  heatmap, approved by the client through an emailed single-use link (resent once, then applied on
  their own), security patches scheduled without approval, the installations put in maintenance and
  offered the release in the window, and a health-checked close that logs the hours or withdraws the
  release. It is the one module
  with **two front doors**: the panel API through `apps/api` at `/custom-apps/*` (one account, holding
  `custom-apps:admin` under its own client application, `franciscosolis-custom-apps`), and an
  **ingest** surface the client apps report to at `ingest.franciscosolis.cl/custom-apps/v1/:appId`,
  routed to it directly. Which one a request reaches is decided by hostname. The panel host also
  answers a client's browser outside the panel's gate, on the public maintenance approval routes
  (`/custom-apps/v1/public/maintenances/:token`, `…/approve`, `…/reject`), which the approval page at
  `franciscosolis.cl/mantencion/<token>` (in the front-end repository) reads and answers through.

**Support is a form and an inbox, not a Worker.** There used to be an `apps/support` ticket system
with a help centre; it was retired. Help is asked for through the support form on the website, which
`apps/cms` delivers (`POST /cms/support`) to the support inbox, a Google Group. No inbox address is
published anywhere — not on a page, not in structured data, not in the footer of an email — and none
is committed here: `CONTACT_INBOX_EMAIL` and `SUPPORT_INBOX_EMAIL` are secrets of `apps/cms`. The
contact form (`POST /cms/contact`) is the same machinery for everything that is not support. Both are
guarded by Turnstile, a per-IP and per-sender rate limit and a honeypot; see `apps/cms/CLAUDE.md`.
Nothing else in this repository sits on that path — do not reintroduce a ticket Worker,
a `support` notification category or a `SUPPORT` binding. The one deliberate exception is
`apps/custom-apps`' **support tickets**, decided by the owner: they belong to the bespoke apps built
for clients, are opened from inside those apps, and live in that internal panel next to the
contracts and hours they are billed against — they are not the website's support and must not grow
into it. Their notifications go to the existing `custom_apps` category. `apps/auth` keeps
`0010_support_application.sql` as history and `0012_remove_support_application.sql` undoes it;
`apps/notifications`' `0001_drop_support_category.sql` clears the old bell entries.

Alongside them, `packages/` holds the shared code the Workers import:

- `packages/emails` (`@franciscosolis/emails`) — every email body in the monorepo, written as
  react-email components. Imported by `apps/auth`, `apps/cms`, `apps/marketplace`,
  `apps/notifications` and `apps/custom-apps`; no Worker builds mail markup itself.
- `packages/translate` (`@franciscosolis/translate`) — the one prompt behind every machine
  translation here, and the parsing of the model's answer. Imported by `apps/cms` and `apps/marketplace`;
  no Worker writes a translation prompt itself.

Each app and package keeps its own `CLAUDE.md` and `README.md`. When working on the actual
implementation of a Worker, read/edit inside `apps/api`, `apps/landing`, `apps/auth`, `apps/cms`,
`apps/marketplace`, `apps/notifications` or `apps/custom-apps` — the root repo only owns workspace-wide wiring (pnpm
workspace/catalog, root scripts).

## Stack

- pnpm workspaces (`pnpm@11.17.0`, see `packageManager` in `package.json`), packages
  glob'd from `apps/*` and `packages/*` (`pnpm-workspace.yaml`).
- Every Worker uses Hono + hono-openapi + valibot + Wrangler, all pinned via a
  shared pnpm `catalog` in `pnpm-workspace.yaml` — do not add per-app version pins for
  those deps, add/bump them in the catalog instead. `apps/auth`, `apps/cms`, `apps/marketplace`,
  and `apps/notifications` additionally use drizzle-orm/drizzle-kit, and those same
  four pull react + react-email through `@franciscosolis/emails`, all catalogued too.
  `apps/custom-apps` uses drizzle as well, and the emails package for the mail it sends clients: the
  notice that a contract is ending, and the mail around a scheduled maintenance (the approval
  request, the confirmation, the reminder, the outcome). `apps/cms` and `apps/marketplace`
  use **Workers AI** through `@franciscosolis/translate`. `apps/marketplace` talks to MercadoPago over
  plain `fetch` rather than through an SDK — a handful of functions in `src/lib/mercadopago.ts`
  against a dependency that assumes Node.
- **Cloudflare Queues** for two things: notification events, and `apps/custom-apps`' telemetry
  (`franciscosolis-custom-apps-telemetry`, which it both produces to and consumes). For the first: `auth`, `marketplace`
  and `custom-apps` (its alerts, tickets and maintenances) declare a `NOTIFICATIONS_QUEUE` producer; `notifications` is the
  consumer. `apps/custom-apps` is also the one Worker with a **Durable Object** (`InstallationSocket`,
  WebSocket Hibernation), declared as a `durable_objects` binding — not inherited by a named
  environment, so restated under `env.dev` — with its `migrations` at the top level, which is. Web Push is implemented
  in `apps/notifications` on WebCrypto, without a library that assumes Node.
- Cloudflare Workers runtime (`nodejs_compat`), no separate build step; Wrangler bundles
  on `dev`/`deploy`.
- Vitest running inside `workerd` via `@cloudflare/vitest-pool-workers`, also catalogued.

## Commands (run from repo root)

- `pnpm install` — installs for the whole workspace.
- `pnpm run dev` — runs `dev` in every workspace app in parallel (`api` on :8787,
  `landing` on :8788, `auth` on :8789, `cms` on :8790, `marketplace` on :8794,
  `notifications` on :8795, `custom-apps` on :8796).
- `pnpm run test` / `pnpm run test:coverage` — runs every app's suite.
- `pnpm run typecheck` — `tsc --noEmit` over `src/` and `test/` in every app.
- `pnpm run build` — `wrangler deploy --dry-run` in every app. Not an artifact; it is the
  check that each `wrangler.jsonc` is valid and each Worker still bundles.
- `pnpm run deploy` — deploys every workspace app.
- `pnpm run build:dev` / `deploy:dev` / `db:migrate:remote:dev` / `db:migrate:list:dev` /
  `db:migrate:local:dev` — the same against the **development stack** (see *Environments*). Every
  one of them is `--env dev` underneath.
- `node scripts/check-environments.mjs` — asserts each app's `env.dev` still mirrors its
  production config. CI runs it as the `environments` job.
- `node scripts/migrate-pages-to-marketplace.mjs` — the **one-shot** move of the rows of
  `franciscosolis_pages` into `franciscosolis_marketplace`, kept afterwards as the record of what was
  done. `--dry-run` is the default, `--dev` targets the development pair, `--apply` executes. It
  refuses to run against a schema its mapping does not describe, and it compares row counts, amounts,
  purchase statuses and voucher numbers on both sides afterwards — a financial migration that cannot
  prove it moved everything has not moved everything. R2 is not touched: `apps/marketplace` binds the
  same buckets `apps/pages` bound, so every `object_key` is still valid and no bytes move.
- `pnpm run cf-typegen` — regenerates Cloudflare binding types (`CloudflareBindings`) in
  every app after a `wrangler.jsonc` change.
- `pnpm run db:migrate:list` / `db:migrate:remote` / `db:migrate:local` — D1 migrations across
  every app that owns a database (`auth`, `cms`, `marketplace`, `notifications`, `custom-apps`). Production runs happen in CI
  (see *Deploys and migrations*); these are for local work and for repairing a database that has
  drifted.

- `pnpm --filter @franciscosolis/emails run preview` — react-email preview server on :8791.

Individual apps can also be run from their own directory (`cd apps/api && pnpm run dev`).

Neither `packages/emails` nor `packages/translate` has a `dev`/`build`/`deploy`/`test` script, so
the root `-r` scripts skip both — they ship TypeScript source that each Worker bundles, and their
behaviour is covered by the consuming suites, which run inside `workerd`: email rendering by `auth`
and `cms`, the translation prompt by `apps/cms/test/unit/translate.test.ts`.

## Testing

Each app owns its suite under `apps/<app>/test/`, split into `unit/` (a module in isolation)
and `functional/` (a request through the Worker via `SELF`). Config lives in each app's
`vitest.config.ts`.

Non-obvious things about this harness, learned the hard way — do not re-derive them:

- The pinned `@cloudflare/vitest-pool-workers` (0.19.x, for Vitest 4) has **no
  `/config` entrypoint and no `defineWorkersConfig`**. Configuration goes through the
  `cloudflareTest()` Vite plugin inside a plain `defineConfig` from `vitest/config`.
- It also exports **no `fetchMock`**. Control outbound HTTP with `vi.mock('axios', …)` or
  `vi.stubGlobal('fetch', …)`. A module mock does reach the Worker behind `SELF`, because
  that Worker shares the test's isolate.
- The `@/*` alias must be restated as a Vite `resolve.alias`; Wrangler reads it from
  tsconfig when bundling, but Vite does not.
- Coverage must use the **istanbul** provider — `workerd` exposes no V8 coverage hooks.
- `apps/auth`, `apps/cms`, `apps/marketplace`, `apps/notifications` and `apps/custom-apps` apply their real `migrations/` directory
  to each test file's isolated D1 instance (`readD1Migrations` in the config, `applyD1Migrations` in
  `test/setup.ts`), so a migration that no longer applies cleanly fails the test run.
- `apps/api` boots the internal Workers as auxiliary Miniflare Workers
  (`apps/api/test/stubs.ts`), so `LANDING`/`AUTH`/`CMS`/`MARKETPLACE`/`NOTIFICATIONS`/`CUSTOM_APPS`
  are real service bindings in tests.
- **The queue producer stays declared under test**, unlike `ai`: Miniflare simulates
  a queue locally with no account and no token. `auth` and `marketplace` each replace
  `env.NOTIFICATIONS_QUEUE` by assignment wherever a test asserts on what was published
  (`test/helpers/queue.ts`), exactly as they replace `EMAIL` — the simulated queue has no consumer in
  that suite, so nothing sent to it can be read back.
- **`apps/cms` and `apps/marketplace` run against a named `test` environment in their own
  `wrangler.jsonc`**, and that is not stylistic. The pool answers an `ai` binding by
  opening a *remote proxy session* against the real Cloudflare account, which needs a
  `CLOUDFLARE_API_TOKEN` CI does not have and bills real neurons for a unit test. Each named
  environment restates everything except that binding, and each suite supplies them by assignment
  from its own `test/helpers/ai.ts`, with loud defaults so a path that reaches the real service
  unexpectedly says so instead of returning `undefined`.
- `apps/auth` gets a fixed, committed, test-only Ed25519 signing key from its
  `vitest.config.ts`. It signs nothing outside the suite; the production key stays a secret.

## CI

`.github/workflows/ci.yml` runs one job per app (`fail-fast: false`), so every Worker is an
independent check and a break in one does not mask the others. Each job typechecks, runs the
suite with coverage, and does a credential-free `wrangler deploy --dry-run`. Each job also does a second dry-run against `--env dev`, because a named environment is a second
config that nothing else would ever load. Alongside them an `environments` job runs
`scripts/check-environments.mjs`. An aggregate `ci` job is the single status branch protection
should require. When adding an app, add it to the `matrix.app` list.

## Environments

Two full stacks, sharing nothing but the code: production (`api`, `landing`, `auth`, `cms`,
`marketplace`, `notifications`, `custom-apps`) and development (the same seven with a `-dev` suffix,
fronted by `api-dev.franciscosolis.cl` — and `ingest-dev.franciscosolis.cl` for client apps — and
paired with `dev.franciscosolis.cl` in the front-end repository).
Each stateful Worker has its own `_dev` database, each bucket its own `-dev` copy, the notifications
queue its own `-dev` queue, `apps/notifications` its own VAPID keypair, and `apps/auth` its own signing
key — so a dev token is structurally unusable in production and a test payment
cannot reach a real build.

The suffix is not typed anywhere. Each app declares a named Wrangler environment called `dev`, and
Wrangler appends the environment name to the Worker name.

Four things about this are worth not re-deriving:

- **A named environment inherits no bindings and no vars**, so every one of them is written twice
  per `wrangler.jsonc`. That is the documented cost, and `scripts/check-environments.mjs` is what
  keeps the two halves from drifting: same bindings, same var keys, different resources, no
  production host left in a dev var. Adding a var for production and not for dev fails CI.
  The converse also bites: `alias` *is* inherited and Wrangler refuses it inside an environment, so
  restating it buys a warning on every deploy and nothing else. The same check now fails on that.
- **`routes` is inherited**, which is the sharpest edge in the whole arrangement: an app with a
  production route and no override under `env.dev` deploys its development Worker onto the
  production hostname. `apps/api` overrides it, the front-end repository overrides it, and the
  check above fails anything that does not.
- **Service bindings resolve by Worker name**, so `env.dev` in `apps/api` names `landing-dev`,
  `auth-dev` and so on. Leaving one as `landing` would wire the development gateway into a
  production module without any error to say so — which is the single failure this environment
  exists to make impossible. The same bindings also **dictate the deploy order**, because one is
  resolved at deploy time against a Worker that must already exist: `auth` first, then the modules
  that bind it (`cms`, `marketplace`, `notifications`, `custom-apps`), then `api`. Out of order, a first deploy fails with
  "Service binding 'AUTH' references Worker 'auth-dev' which was not found".
- **Secrets are per environment.** `wrangler secret put --env dev` is a different store, and that
  is deliberate rather than a chore: `apps/marketplace` takes a MercadoPago *test* credential on dev, and
  `apps/auth` a signing key of its own. The credential is only half of that split, though:
  `MERCADOPAGO_ENVIRONMENT` is a plain var (`live` / `sandbox`) and it is what actually sends a dev
  buyer to the sandbox checkout, because a test credential answers a preference with *both* URLs and
  they are two different checkouts. It is also stamped on every purchase, so a test payment can never
  be read as revenue or refunded against the live account. See `apps/marketplace/CLAUDE.md`.
  `apps/notifications` takes a `VAPID_PRIVATE_KEY` per environment for the same kind of reason: a push
  subscription is bound to the public key it was made with, so a shared pair would let one stack push
  to the other's browsers.
- **Queues are a binding kind too, with the same two rules.** A producer or consumer resolves against
  a queue by name, so `env.dev` names `franciscosolis-notifications-dev` in all four apps —
  `scripts/check-environments.mjs` fails a dev producer left on the production queue, which would put
  a test sign-in in a real account's bell. And a queue must exist before the first deploy of any
  Worker bound to it, but it is *not* a Worker, so it adds no edge to the deploy order: a producer
  deployed before its consumer simply leaves messages waiting.

`.github/workflows/deploy-dev.yml` deploys the stack on a push to `dev`, in four stages that follow
the binding graph above: migrations, `auth-dev`, the five remaining modules in parallel, then
`api-dev`. Unlike production (below), the migrations there are strictly ordered before the deploy.
Its token needs `Workers R2 Storage:Edit` and `Queues:Edit` on top of `D1:Edit` and
`Workers Scripts:Edit` — `auth`, `marketplace` and `custom-apps` each bind a bucket, four Workers
bind the notifications queue, and a deploy that cannot read either fails with an authentication error rather
than anything that mentions the permission.

Several pieces of setup live outside this repository and are listed in the README: the
per-environment secrets (`VAPID_PRIVATE_KEY` for `apps/notifications` among them, from
`node apps/notifications/scripts/generate-vapid-keys.mjs`), the two notifications queues (`wrangler queues create franciscosolis-notifications` and
`…-dev`, before the first deploy of any Worker bound to them), the `franciscosolis_notifications`
and `_dev` D1 databases (whose ids are committed in `apps/notifications/wrangler.jsonc`),
and the OAuth client applications, which are rows in the *dev* auth database and therefore do not
exist until they are registered (`pnpm run applications -- … --dev --remote`).

Today `dev` is the default branch and a push to it releases *both* stacks. When the `prd` branch
arrives, production moves behind it as a dashboard change and nothing here moves with it —
`deploy-dev.yml` already watches `dev` and only `dev`.

## Deploys and migrations

The **production** Workers are deployed by **Cloudflare's Git integration**, not from this repo —
that is what the "Workers Builds" checks on a PR are. Nothing here configures it, and no workflow
should duplicate it. The development stack is the half that *can* live in git, and does:
`.github/workflows/deploy-dev.yml` owns it, because that integration runs a plain `wrangler deploy`
with no way to pass `--env dev`.

What that integration does not do is touch D1, so `.github/workflows/migrate.yml` owns that:
it applies pending migrations for the stateful Workers (`auth`, `cms`, `marketplace`,
`notifications`, `custom-apps`) on a push to `dev`
that touches `apps/*/migrations/**`, one job per database, plus a bare `workflow_dispatch` for a
manual run. It needs the `CLOUDFLARE_API_TOKEN` (D1:Edit) and `CLOUDFLARE_ACCOUNT_ID` repository
secrets. Adding another stateful app means adding it to that matrix. The dispatch deliberately takes no
"which database" input: applying is idempotent, so picking one buys nothing, and selecting per app
would mean building the matrix dynamically — the `matrix` context is not available in a job-level
`if`, which is the shape that silently selects no jobs at all.

Three things about it are worth not re-deriving:

- **Wrangler is what makes it safe to automate.** In a non-interactive shell it skips its
  confirmation prompt but still captures a backup first, and a migration that errors is rolled back
  with the previous one left applied — so a failed run is re-runnable rather than a half-migrated
  database.
- **The migration and the deploy race**, because Cloudflare starts its build from the same push.
  That is tolerable only because of how these Workers fail on a schema that is behind: Drizzle emits
  an explicit column list, SQLite reads a double-quoted unknown column as a *string literal* rather
  than erroring, and the JSON parsers here (`parseJson`, `parseTranslations`) fall back on the
  garbage — so a public read degrades to the pre-migration shape instead of 500-ing. A write does
  error, because that fallback does not apply to a column list or a `SET` clause. Net effect: the
  editorial API is down for the length of the migration, the public site is not.
- **Strict ordering is available and deliberately not used**: pointing Cloudflare's *build command*
  at `pnpm run db:migrate:remote` would sequence it before that Worker's deploy, but it is dashboard
  configuration this repo cannot hold or review. The workflow is the version that lives in git.

`pnpm run db:migrate:remote` / `db:migrate:list` / `db:migrate:local` at the root fan out to every
app that declares them, which is exactly `auth`, `cms`, `marketplace`, `notifications` and
`custom-apps` —
`pnpm run -r` skips
the rest, and runs them sequentially rather than in parallel, which is what migrations want.

## Versioning

Every app carries its own `version` in `apps/<app>/package.json`, following MAJOR.MINOR.PATCH.
That string identifies the bundle Wrangler deploys, so an app that changed on a branch must never
ship under the same version as the branch it forked from.

`.claude/hooks/version-bump.mjs` automates this, wired up in `.claude/settings.json`:

- `bump` runs after every file edit and bumps each app that changed since `origin/dev`.
- `commit` runs before `git commit` and stages the bumped `package.json` files so the bump travels
  in that commit.
- `verify` runs before a pull request is opened and blocks it, listing any app that changed without
  a bump.

The level comes from the branch's Conventional Commit subjects for that app — `feat!:` or
`BREAKING CHANGE` → major, `feat:` → minor, anything else → patch. `CLAUDE_VERSION_BUMP` overrides
it. All modes are idempotent: once a branch carries a bump for an app, later edits only ever *raise*
the level (patch → minor when a `feat:` lands), never bump again and never downgrade. An app with no
`package.json` at the base ref is left alone — a new app's version is deliberate.

Run it by hand with `node .claude/hooks/version-bump.mjs bump`.

## Architecture notes (non-obvious)

- **Service binding, not HTTP**: `apps/api` talks to the internal Workers through Cloudflare
  service bindings (`LANDING`, `AUTH`, `CMS`, `MARKETPLACE`, `NOTIFICATIONS` and `CUSTOM_APPS` in
  `apps/api/wrangler.jsonc`),
  not public HTTP calls. These only resolve when each Worker is deployed under the exact name configured
  (the Worker's `name` must match the `service` field of the binding).
- **`/pages/*` is a deprecated alias of `/marketplace/*`, and it exists for one reason**
  (`SERVICE_MODULES` in `apps/api/src/services.ts`). MercadoPago bakes `notification_url` into a
  Checkout Pro preference **when the preference is created**, not when it is paid, so a preference
  created five minutes before the rename notifies `/pages/*` after it. Without the alias that
  notification is a 404: the buyer pays, the webhook never lands, and the only trace is a `pending`
  row. The gateway strips the prefix, so it reaches the marketplace Worker's webhook exactly as a
  fresh one would; `/downloads/:ticket` is the other path that survives usefully. The entry carries a
  `deprecated` string saying why, is left out of the `modules` list and out of the merged OpenAPI
  document, and is removed once no preference created before the cutover can still be paid. **Do not
  tidy it away before then.**
- **Merged OpenAPI**: `apps/api`'s `/openapi.json` is not just its own spec — it fetches
  each internal module's `/openapi.json` over its service binding and merges paths/
  components under a prefix (e.g. `/landing/*`). An unreachable module is silently
  skipped rather than breaking the whole document. See `apps/api/src/openapi.ts`.
- **Five stateful Workers**: `apps/auth` owns the `franciscosolis_auth` D1 database, `apps/cms`
  owns `franciscosolis_cms`, `apps/marketplace` owns `franciscosolis_marketplace`,
  `apps/notifications` owns `franciscosolis_notifications` and `apps/custom-apps` owns
  `franciscosolis_custom_apps`; all five use Drizzle and Wrangler-applied migrations.
  `auth` issues EdDSA-signed JWTs that any other Worker can verify offline against
  `https://api.franciscosolis.cl/auth/.well-known/jwks.json` — never add a service binding
  back into `auth` just to validate a token. It is also an OpenID Connect provider, so an
  off-the-shelf relying party (Cloudflare Access included) can be pointed at
  `/auth/.well-known/openid-configuration` and needs nothing written for it. `apps/cms` is the reference for how to consume
  them (`src/lib/jwks.ts`).
- **Notification events travel on a queue, and that is forced, not chosen.** `apps/notifications`
  binds `AUTH` to read the JWKS, and `auth` is one of the producers: a service binding from `auth`
  back to `notifications` would be a cycle in which neither Worker's first deploy can resolve the
  other. A queue is not a Worker, so it breaks the cycle, and it brings two properties worth having
  anyway — a producer never waits on the consumer, and delivery is retried. The contract is one
  message shape (`NotificationEvent`, `version: 1`, a producer-minted `id` the consumer deduplicates
  on, a `user` that is always a known `sub`, flat `data`, a site-relative `url`), declared once in
  each producer's `src/services/notify.ts` and once in the consumer. Four rules hold in every
  producer: **publishing never fails the request that caused it** (it is always the tail of something
  that already happened — a sign-in with a code minted, a payment approved); **nothing is published
  without an account** (an unlinked manual sale, a buyer whose
  address this Worker never saw on a token); **a batch is chunked at 100** (`sendBatch`'s limit, for a
  release announced to every buyer); and **the producer's own mail is untouched**.
- **Some mail is always sent by its producer, whatever the preferences say**, because it is the thing
  itself rather than news about it: the magic link and invitations (`auth`), sale receipts and refund
  notices (`marketplace`). Those events still reach the bell, but the notifications
  Worker knows them as not emailable, so nobody reads the same thing twice. **The account-access
  notice is the one that moved**: `auth` publishes `account.sign_in` / `account.authorization` and the
  notifications Worker emails it per preference (immediately, or in a digest), and `auth` falls back
  to emailing it directly only when the queue refuses the event — a security notice must never be
  lost to an outage. When the queue accepts it, `auth` does not also email it; doing both would make
  "weekly" mean nothing.
- **A product page is a registry of tabs, not a per-page layout** (`apps/marketplace/src/lib/tabs.ts`):
  a product picks a subset of Overview / Releases / Wiki / Reviews / Contact, in an order, and
  nothing else about its shape is configurable. That is the whole point of the Worker — the moment a
  page can describe its own layout, the set of pages stops being a house standard. `reviews` is what
  that rule looks like when it is used: a fifth entry plus the routes that serve it, and nothing else
  about the registry changed for it. The Overview **sidebar** is deliberately *not* a tab: it is
  chrome beside the banner, like the links row, and it has a route of its own so it never needs one.
  `apps/marketplace` is also the one Worker here whose schema uses foreign keys: a release, a wiki
  page, a compatibility entry or a review only means anything as part of one product — with the
  payment, download and traffic tables as the deliberate exception, since a financial record, a
  download and a day's traffic all have to outlive the page they were about. It carries **two
  audience lists** (`MARKETPLACE_ALLOWED_AUDIENCES` for the console, `MARKETPLACE_ACCOUNT_AUDIENCES`
  for the website), for somebody buying or reviewing rather than editing.
- **A release says how finished it is as well as whether it is visible**
  (`apps/marketplace/src/lib/channels.ts`): `nightly` / `beta` / `rc` / `release`, independent of
  `draft`/`published`/`archived`. The channel is part of the version key, so `1.4.0` can exist as an
  `rc` and later as a `release` — which is why the public address is
  `/products/:slug/releases/:channel/:version`. The default feed is the stable line only, and an
  unknown channel is *refused* rather than falling back, deliberately unlike a tab key: a tab key is
  content and degrades to one tab fewer, a channel is a filter, and a typo that silently became
  "everything" would put nightlies in front of somebody who never asked for one. A **donation**
  product may reserve its pre-release lines for people who paid — the one incentive that does not
  cost a non-payer the product — and the gate is on the *download* only; the note, the links, the
  compatibility and the file listing stay public on every channel, because hiding a nightly removes
  the incentive the gate exists to create.
- **A rating can be restarted and nothing is ever deleted**
  (`apps/marketplace/src/services/ratings.ts`). Publishing a release marked `resets_rating` opens a
  new window, App Store style; every earlier review stays stored, stays readable and says which side
  of the line it is on. Three things there are worth not re-deriving: the cutoff and the aggregate
  are **one statement**, because two round trips means two snapshots and an editor publishing between
  them yields an average over a cutoff that no longer applies; the cutoff expression is written
  **once** and imported by all three read paths; and **nothing is denormalised onto `products`**,
  because a reset changes every average without touching a single review, which is an invalidation
  nobody would remember to write. `AVG()` over an empty set answers NULL and that survives all the
  way out — a product serializing `0` would render as one star on every listing card.
- **Money is `apps/marketplace`' business and nothing else's** (`apps/marketplace/src/lib/pricing.ts`). Three
  pricing modes, `free` / `donation` / `paid`, and no tiers, regions or subscriptions — the same
  house-standard reasoning as the tab registry. Four things about it are worth not re-deriving, and
  `apps/marketplace/CLAUDE.md` has the rest: a download is a **Worker route** because a presigned R2 URL
  cannot be asked whether the holder paid; the five-second cooldown for a non-payer is `nbf` on a
  signed ticket rather than a timer on the page; the MercadoPago webhook verifies a signature and then
  **reads the resource back from the provider**, because the notification body is not evidence; and an
  approved payment *is* the entitlement, so a refund is one status change rather than two writes that
  have to agree. It reads *both* generations of the provider's notifications — the classic `payment`
  topic and the orders API's `order` topic, plus `topic_chargebacks_wh` for disputes — keyed on the
  payment id so the same money arriving down two channels is applied once. Buying requires signing in first — that is what ties a payment to an SSO account, and
  it is also why no service binding back into `auth` was needed to create one.
- **The back office around that money is `apps/marketplace`' too, and it is the one place a payment is
  written without a provider behind it** (`apps/marketplace/src/routes/admin/sales.ts`). The rule that no
  endpoint may declare a payment approved was always about the *webhook*, which is public and therefore
  believes nothing it is told; a sale recorded by hand sits behind the editorial gate, names the editor
  in `created_by`, carries a `source` that says no provider was involved, and is its own audit event —
  because money does change hands in cash, and the alternative is a spreadsheet nothing can refund
  from. Three more things there are worth not re-deriving, and `apps/marketplace/CLAUDE.md` has the rest: a
  **voucher** is a document rather than a view of a sale, so it is never edited and correcting one
  voids it and issues the next; a refund asks MercadoPago *first* and writes the row second; and the
  ten-day *derecho a retracto* (ley 19.496) is a constant in `src/lib/sales.ts` rather than a setting,
  reported on every sale with its days left rounded **up**.
- **The CMS content model is a registry, not a table per type**: every collection lives in
  one `content_entries` table discriminated by `collection`, with collection-specific fields
  validated by `apps/cms/src/lib/collections.ts`. Adding a collection is a registry entry,
  not a migration.
- **A translation is drafted by Workers AI and written by a person.** Both translating Workers
  expose `POST /admin/translate`, which takes one field's text and one target locale and answers with
  a draft — and **writes nothing**. The draft is saved, edited or discarded through the ordinary
  PATCH that saves every other override. Four things follow and every one of them is the reason it is
  shaped this way: a model outage cannot corrupt a record, because the route touches no table;
  nothing machine-translated is published without somebody having read it, because publishing is a
  separate request a human makes; there is no "translated by AI" flag to keep in sync, because by the
  time the text is stored it is simply what the editor wrote; and a failed, timed-out or unreadable
  answer is a `200` with `translation: null`, so an outage costs a button that did nothing. The
  prompt is `packages/translate`; the meter, the hourly per-editor limit and the gate are each
  Worker's own. See `packages/translate/CLAUDE.md`.
- **The CMS is bilingual by override, not by row**: the row holds the default locale (`en`) and
  a `translations` column holds `{"es":{"title":"…"}}` for the rest. Public reads take `?locale`
  and resolve it server-side, so the website reads plain `title`/`body` fields and gets a `locale`
  telling it which language actually came back. Only prose is translated — slugs, ordering, dates
  and the `data` blob are the same fact in every language. See `apps/cms/src/lib/locales.ts`.
- **Email bodies are react-email components, in one shared package**: no Worker builds
  mail markup any more. `@franciscosolis/emails` renders `{ subject, html, text }` and the
  Worker only hands that to its `EMAIL` binding. Three consequences worth knowing before
  touching any of them: rendering is asynchronous; every Worker that imports the package aliases
  `prettier/standalone` and `prettier/plugins/html` out of its bundle (in `wrangler.jsonc` *and* in
  `vitest.config.ts`) because `@react-email/render` imports ~1.5 MB of formatter statically
  for an option none of them uses; and the layout is deliberately light-first — a dark email body
  is what mail clients' colour rewriting breaks worst, and the palette, the `bgcolor`
  attributes and the missing `<style>` block are all defending against a specific client.
  See `packages/emails/CLAUDE.md` before changing any of them.
- **The email logo lives on the asset CDN, and the gateway keeps the old copy**: `EmailLayout`
  renders the brand lockup from `https://cdn.franciscosolis.cl/emails/lockup.png` — the
  `franciscosolis` R2 bucket, which `.github/workflows/cdn.yml` fills from
  `packages/emails/assets/` on a push to `dev`. An email cannot carry a logo any other way — Gmail
  blocks `data:` URIs and strips inline SVG. The bucket is shared with the front-end repository,
  which owns every other prefix in it; this repo owns `emails/` and nothing else, and the upload
  only ever puts, never deletes. Mail sent before the move points at
  `https://api.franciscosolis.cl/brand/lockup.png`, which `apps/api/src/brand.ts` still serves:
  a delivered email cannot be edited, so **do not remove that route** — and never rename a key
  under `emails/` for the same reason.
- **`apps/auth` owns an R2 bucket too, and moderation is what the bucket is for**: uploaded avatars
  go into `AVATARS` (`franciscosolis-avatars`) with no public access of their own, and
  `GET /auth/avatars/:id` serves one only once an administrator has approved its row in
  `avatar_uploads`. Approving writes the URL onto `users.picture`, which is why `PATCH /me` refuses
  a `picture` field outright — a free-form URL there would make the review step optional. See
  `apps/auth/CLAUDE.md`.
- **`apps/custom-apps` is the one internal module with a public route of its own, and that is the
  plan, not an oversight.** Client apps — kiosks, POS terminals, customers' websites — report to
  `ingest.franciscosolis.cl/custom-apps/*`, a zone route straight to the Worker, so ingest can be
  limited and moved without touching the API every front-end depends on. The Worker dispatches on
  hostname (`src/index.ts`): the ingest host reaches only the ingest app, which accepts only opaque
  installation tokens; every other host reaches only the panel, which accepts only access tokens for
  its own client application. Enrollment is auto-approved for anybody holding an app's public key,
  so it is rate limited (`ratelimits` bindings, whose namespace ids
  `scripts/check-environments.mjs` also requires to differ per environment) and every new
  installation is flagged for review. Deploying it adds a route, so the dev deploy token needs
  `Workers Routes:Edit` too, and `ingest`/`ingest-dev` need proxied DNS records. Its remote operation
  rides on the same split: a device in socket mode holds a WebSocket to a Durable Object named by its
  installation id, reached only through the ingest route after the token check, and the panel's
  writes are pushed to it from `waitUntil`; everything else a device must be told travels in the
  answer to its next heartbeat. Commands are a closed catalogue, screenshots are off until a client's
  contract allows them, and alerts go to the rule creator through `apps/notifications` like any other
  producer's events. Releases add a third credential and one route outside the panel gate: CI
  uploads a build with a `cic_` token of one app, streamed into the `RELEASES` bucket and verified
  against the app's Ed25519 public key before it is recorded (the private key stays in CI), and
  devices download through HMAC-signed links minted with `UPDATE_DOWNLOAD_SECRET`, a secret per
  environment. Contracts drive the same kill switch: the cron emails the client before one ends and,
  when it lapses unrenewed, puts the apps it covers in grace; renewing brings them back. Support
  tickets opened from a client's app stay in the panel — nothing is mailed — and their assignee hears
  about them in the website's bell. Scheduled maintenances are the other thing a client takes part
  in: the approver gets an email with a single-use `mnt_` link (only its hash stored, one per
  recipient per send) to the website's approval page, whose public routes are mounted ahead of the
  panel's gate like the CI upload and limited per IP (`PUBLIC_LIMITER`); `MAINTENANCE_LINK_BASE_URL`
  points at `franciscosolis.cl` in production and `dev.franciscosolis.cl` on dev. See
  `apps/custom-apps/CLAUDE.md`.
- **Nothing in this repo renders HTML.** `api.franciscosolis.cl` is a backend end to end: every
  Worker answers JSON, a redirect or a binary asset (`apps/api/src/brand.ts`), and nothing else.
  The one place that used to break the rule was `apps/auth`'s built-in sign-in screen; it is gone,
  and `GET /oauth/authorize` now redirects to the sign-in front-end at
  `https://franciscosolis.cl/apps/auth` instead. Email bodies are the only markup here, and they
  are rendered by `packages/emails` for a mail client, not served to a browser.
- **`apps/auth` keeps a browser session, and it is the one cookie in this monorepo**: a completed
  sign-in leaves an `__Secure-auth-session` cookie scoped to `/auth` on `api.franciscosolis.cl`, so
  the next application asks the user to authorize rather than to sign in again. Nothing here
  configures it — the gateway already forwards the whole Request to `auth`, cookie included, and
  hands its response back untouched — but that is why the forwarding policy for `auth`
  (`SERVICE_MODULES` in `apps/api/src/services.ts`) must keep forwarding the Request as it stands
  rather than rebuilding a header list, the way `landing` does. See `apps/auth/CLAUDE.md` for why
  the cookie is `SameSite=Lax` and why CORS there still never allows credentials. Because that
  cookie makes the *second* application an "Authorize" rather than a sign-in — no credential, no
  email — `apps/auth` tells the account holder about every access it grants, sign-in and
  authorization alike (`apps/auth/src/services/notifications.ts`): through the notifications queue,
  and by email directly when the queue will not take it.
- **Who may create an account is a row in `apps/auth`, not configuration**: sign-up is
  invitation-only until an administrator turns `registration_open` on through
  `PATCH /auth/admin/settings` (the console has a checkbox for it), and the two endpoints that start
  a magic link sign-in sit behind **Cloudflare Turnstile** wherever a keypair is configured — which
  is what stops an open registration from being a mailing endpoint with an account generator behind
  it. Both are per environment and per database: dev can be open while production is closed, and a
  deployment with no Turnstile keypair (a local run, the suite) challenges nobody rather than
  refusing everybody. See `apps/auth/CLAUDE.md`.
- **The gateway's CORS allows write verbs because of auth**: `apps/api` used to allow `GET`
  only; sign-in, token exchange and the admin API need `POST`/`PATCH`/`DELETE`. The origin
  allowlist must stay locked down — but `/auth/*` is excluded from it entirely (`ownsCors` in
  `apps/api/src/services.ts`), because `apps/auth` signs in applications on domains the gateway
  cannot enumerate and answers CORS from its own list of registered clients instead.
- **Cloudflare preview deployments are matched by pattern, on both sides of that split**: a Worker
  deployed from a branch or a version answers at `<alias>-<worker>.franciscosolis.workers.dev`, a
  hostname that does not exist until the deployment does. The gateway allows subdomains of
  `franciscosolis.workers.dev` (`apps/api/src/cors.ts`), and `apps/auth` accepts a
  `https://*.example.com` entry in a client's `allowed_origins` (`apps/auth/src/lib/origins.ts`).
  Both match on a dot boundary — `evilfranciscosolis.workers.dev` is a hostname anyone can take —
  and neither loosens redirect URIs, which stay byte-for-byte exact.
- This repo uses `dev` as its default/main branch — never target `main`/`master`.
- `apps/landing/.dev.vars` holds the `GH_TOKEN` and `BCCH_API_TOKEN` secrets for local dev, and
  `apps/auth/.dev.vars` holds `JWT_PRIVATE_KEY` and the Google OAuth client. Neither must
  ever be committed (both already gitignored). `apps/cms` has no secrets at all — its `.dev.vars` only
  repoints `AUTH_JWKS_URL`/`AUTH_ISSUER` at a local auth Worker. `apps/marketplace` is the exception: it
  holds `MERCADOPAGO_ACCESS_TOKEN`, `MERCADOPAGO_WEBHOOK_SECRET` and `DOWNLOAD_SIGNING_KEY`. Use a MercadoPago *test* credential locally — a preference created with one
  answers a `sandbox_init_point`, which is what the Worker hands the browser, so nothing charges a real
  card.
