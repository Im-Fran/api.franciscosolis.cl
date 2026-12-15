## What

<!-- One or two sentences. What behaviour is different after this PR? -->

## Why

<!-- The problem being solved. Link the issue: Closes #123 -->

## How

<!-- The approach, and anything a reviewer would otherwise have to reverse-engineer. -->

## Testing

- [ ] `pnpm run typecheck` passes
- [ ] `pnpm run test` passes
- [ ] `pnpm run build` passes (`wrangler deploy --dry-run`)
- [ ] `node scripts/check-environments.mjs` passes if a `wrangler.jsonc` changed

## Screenshots

<!-- Required for UI changes. Light and dark mode if the change is visual. -->

## Checklist

- [ ] Every commit follows [Conventional Commits](https://www.conventionalcommits.org) (merges keep each commit in history)
- [ ] Code, comments, commit messages and docs are in English
- [ ] No secrets, `.env` or `.dev.vars` values in the diff
- [ ] Docs updated if behaviour or configuration changed
