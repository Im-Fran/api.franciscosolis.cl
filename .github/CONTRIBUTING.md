# Contributing

Thanks for helping. This repository is the pnpm monorepo behind
`api.franciscosolis.cl`: seven Cloudflare Workers under `apps/` and shared
packages under `packages/`. Read the root `CLAUDE.md` and the `CLAUDE.md` of the
app you touch before changing anything non-trivial — they record decisions that
are easy to undo by accident.

## Ground rules

- **English only** in code, comments, commits, PRs and docs.
- Keep a change small and focused; one concern per PR.
- Never commit secrets, `.env` or `.dev.vars`.
- Versions are shared pnpm `catalog` entries: bump dependencies in
  `pnpm-workspace.yaml`, not per app.

## Setup

Requires Node 22 and pnpm (the exact version is in `package.json`).

```bash
pnpm install
pnpm run dev          # every Worker in parallel (api on :8787)
```

## Checks (run before opening a PR)

```bash
pnpm run typecheck
pnpm run test
pnpm run build        # wrangler deploy --dry-run in every app
node scripts/check-environments.mjs
```

## Structure

```
apps/api            public gateway
apps/landing        GitHub stats and economic indicators
apps/auth           OAuth 2.0 / OpenID Connect provider
apps/cms            content, legal pages, outgoing email
apps/marketplace    storefront, payments, releases, reviews
apps/notifications  notification centre
apps/custom-apps    bespoke apps built for clients
packages/emails     every email body
packages/translate  the machine-translation prompt
```

## Branches and commits

- Branch from `dev`: `im-fran/<type>/<kebab-description>` (`feat`, `fix`,
  `chore`, `test`, `refactor`, `docs`, `perf`, `security`).
- Commits follow [Conventional Commits](https://www.conventionalcommits.org).
  PRs are merged with a merge commit, so **every** commit in the branch stays in
  `dev`'s history, not just the PR title.
- Commits must be signed. Open the PR against `dev`.

## Releases and deploys

Nothing deploys on a push. A deploy starts when a tag is pushed:

| Tag | Deploys to |
| --- | --- |
| `v1.4.0` | production |
| `v1.4.0.dev` | development (`api-dev.franciscosolis.cl`) |

Any other tag shape (`v1.4.0-dev`, `v1.4.0-rc.1`) fails without deploying.

Create and push the tag with the helper (it checks the commit is on `dev`, that the tag is new, and
asks before pushing):

```bash
pnpm run release:tag 1.4.0 --dev --push   # development
pnpm run release:tag 1.4.0 --push         # production
```

The tagged commit must already be on `dev`. Tags are immutable — a failed deploy
is re-run from the Actions tab, or fixed with a new tag, never by moving one.

## Opening a PR

Fill in the template: what, why, how, and the checks you ran. Resolve every
review thread before merging.
