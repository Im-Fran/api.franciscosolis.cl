# CLAUDE.md

## LANGUAGE RULE — MANDATORY, NO EXCEPTIONS

ALL code, comments, variable/function names, commit messages, PR descriptions, and any
other written content in this repository MUST be in English. This applies regardless of
the language the user writes to Claude Code in. Never write Spanish (or any other
language) into files, commits, or code in this repo.

## Purpose

`@franciscosolis/emails` holds every email body the monorepo sends, written as
[react-email](https://react.email) components. `apps/auth` uses it for magic links, invitations and
account access notices, `apps/cms` for editorial messages, `apps/notifications` for notices and
digests, `apps/marketplace` for the two documents that come with a sale: the voucher and the
notice that one was refunded, and `apps/custom-apps` for the notice that a client's contract is
ending and the mail around a scheduled maintenance — the approval request (`maintenance-request`)
and every notice after it (`maintenance-notice`, by `stage`). It is the first entry under `packages/` and the only non-Worker workspace package.

A consumer imports a `render*Email` function, gets `{ subject, html, text }` and hands
that to its Cloudflare Email Sending binding. No Worker builds markup itself any more.

## Commands (run from the repo root)

- `pnpm --filter @franciscosolis/emails run preview` → react-email dev server on :8791.
- `pnpm --filter @franciscosolis/emails run export` → the same templates as static HTML.
- `pnpm --filter @franciscosolis/emails run typecheck` → `tsc --noEmit`.

There is no `dev`, `build`, `deploy` or `test` script, so the root `-r` scripts skip this
package. That is deliberate on all four counts — see below.

## Source layout

- `src/index.ts` — the public API. Anything a Worker imports has to be re-exported here.
- `src/company.ts` — who the sender is: legal name, RUT, address, the contact form URL and the two
  legal document URLs the footer links. Mirrors `src/lib/company.ts` in the website repository;
  the two are separate repositories and are kept in step by hand.
- `src/theme.ts` — `palette` (the brand's published colours) and `theme` (what the components
  actually reference). The only place a hex code belongs.
- `src/render.ts` — `renderEmail`, the primitive every template's wrapper calls.
- `src/components/` — `email-layout.tsx` (the shell), `action-link.tsx`, `paragraph.tsx`,
  `detail-rows.tsx` (the label/value block a receipt states its facts in).
- `src/money.ts` — `formatMoney`, the one place an amount is turned into a string.
- `src/duration.ts` — `formatDuration`, a whole number of minutes as a person says it.
- `src/templates/` — one file per email. Also the directory the preview server reads.
- `src/prettier-stub.ts` — not a template; see the bundle note below.
- `assets/lockup.png` — the logo the layout points at. `.github/workflows/cdn.yml` uploads
  `assets/` to the asset CDN under `emails/`, so this file *is* what gets served at
  `https://cdn.franciscosolis.cl/emails/lockup.png`. `apps/api/src/brand.ts` keeps a base64 copy
  for the mail sent before the move.

## Architecture notes (non-obvious)

- **Every `.tsx` starts with `/** @jsxImportSource react */`.** The rest of the monorepo
  compiles JSX with `hono/jsx` (see the root and per-app `tsconfig.json`), and these files
  are compiled by the *consuming Worker's* bundler, which reads that Worker's tsconfig —
  not this package's. The per-file pragma is what makes the setting irrelevant. Dropping it
  from a new template produces `hono/jsx` elements that react-email cannot render.
- **Components come from `react-email` itself, not `@react-email/components`.** react-email v6
  folded the component set into the main package and deprecated `@react-email/components` (and
  every `@react-email/<component>` package under it) on npm. Importing from the old name still
  resolves today, but it installs 21 unmaintained packages, so do not reinstate it. `@react-email/render`
  is the one scoped package that is still current — it is not part of that deprecation.
  Nothing else changed: same component names, same props. The heavy extras the unified package
  ships (`tailwindcss`, `prismjs`, `marked` behind `Tailwind`, `CodeBlock` and `Markdown`) are
  declared `sideEffects: false` and tree-shake out, so the Worker bundles moved by ~3 KiB raw
  and not at all after gzip. Importing one of *those* three components would drag all of it in.

- **No `@/*` alias here, imports are relative.** For the same reason: in a Worker's bundle
  `@/*` already points at that Worker's own `src/`.
- **The package ships source, not a build.** Wrangler bundles each Worker with esbuild and
  resolves straight through the pnpm workspace symlink, so a build step would only add a
  stale artifact. This is also why there is no `build` script for the root `-r build` to run.
- **Tests live in the consuming apps, not here.** Rendering has to work inside `workerd`,
  and `apps/auth`'s and `apps/cms`'s suites already run there via
  `@cloudflare/vitest-pool-workers`. A Node-side suite here would pass on code paths the
  Workers never take. `apps/auth/test/unit/email.test.ts` is the reference.
- **The plain-text part is derived, never authored.** `renderEmail` renders the HTML once
  and converts it, so the two bodies cannot drift apart. It also turns off html-to-text's
  default heading upper-casing, which reads as shouting and scores badly with spam filters.
- **Prettier is aliased away in the Workers, not here.** `@react-email/render` imports it
  statically for its `pretty: true` option, which drags ~1.5 MB into any bundle that touches
  this package. Both Workers alias `prettier/standalone` and `prettier/plugins/html` to
  `src/prettier-stub.ts` in `wrangler.jsonc`, *and* restate the aliases in their
  `vitest.config.ts` so the suite runs against the same module graph that deploys. The stub
  throws rather than no-ops: a react-email version that genuinely needs the formatter should
  fail loudly.
- **`AccountAccessEmail` lists facts as rows of `<Text>`, not as a table.** The plain-text part is
  derived from this markup, and html-to-text renders a table as bare cells with the labels stranded —
  which is exactly the half a recipient skimming "where was this from" needs. It also renders a
  detail it does not have as `Unknown` rather than dropping the row: the sender decides what is
  known, and a silently missing line reads as nothing at all.
- **`DetailRows` is a `<table>`, and every pair is its own `<Row>`.** Outlook's Word engine ignores
  `display` on anything, so a two-column layout that is not a table is a two-line layout there — and a
  stacked-on-mobile layout would need a client that supports stacking, which Word never will. Two
  narrow columns read correctly at every width; a stacked layout that silently does not is worse.
- **Every template an account holder receives takes a `locale`** (`locale.ts`, `en` / `es`), with its
  copy as a plain object inside the template. `resolveEmailLocale` reads only the base tag, so an
  account's stored `es-CL` or `es-419` resolves to `es`, and anything else to English. The magic link
  and the account-access notice joined the sale templates in taking one; the invitation
  is the one left in English, because it goes to an address nobody has a language for yet.
- **Amounts are formatted here, dates are not** (`money.ts`). `formatMoney` pins
  `maximumFractionDigits` to zero because every amount this monorepo charges is an integer of the
  currency's major unit — CLP has no minor unit, and `$1.990,00` on a peso receipt is the kind of thing
  somebody writes in asking about. An unrecognised currency falls back to `<code> <amount>` rather than
  throwing: an exception while rendering a receipt loses the whole message. Dates are deliberately
  *not* done here — a template takes an already-formatted string, because the sending Worker is the
  only thing that knows the recipient's language and the timezone the business runs in.
- **The sale templates say what they are for, and the refund one is not sent for a chargeback.** A
  refund is us giving money back and there is something reassuring to say about it; a chargeback is the
  payer's bank having already taken it — they know, and writing to tell them reads as a challenge. The
  right-of-withdrawal line on the receipt is shown only for a purchase: a donation is not a sale under
  the Chilean consumer statute and a gift has nothing to give back. It states the statutory ten days
  rather than a date, because this package does no date arithmetic — `apps/marketplace` owns the deadline.
- **The maintenance mail is two templates, not six.** `MaintenanceRequestEmail` asks for a window
  (the second send says it is the second, and both say what happens without an answer — applying it
  alone is only fair if the client was told); `MaintenanceNoticeEmail` is every message after it —
  approved, applied for lack of an answer, a security patch's advance notice, the reminder, completed,
  failed, cancelled — selected by `stage`, so the same facts sit in the same rows and a client can line them up.
  A `cancelled` notice may have no window (a request never answered had none chosen) and shows a
  `reason` row only when a person gave one — never an internal code. Windows and instants arrive formatted (Santiago's clock is the sender's business, as with every
  date here); the duration is formatted here (`duration.ts`), like money, because it needs no
  calendar. Both default to Spanish: the clients are Chilean.
- **`ActionLink` takes a `hint`** — the line above the plain copy of the URL — so a Spanish email no
  longer says "If the button does not work" in English. It defaults to that English line, so the
  templates that never passed one read as before.
- **`ContentEmail` inserts its body with `dangerouslySetInnerHTML`, deliberately.** It exists
  to wrap markup an authenticated CMS editor wrote; that editor already controls the whole
  document, and re-serialising their HTML would silently rewrite it. Do not point any
  unauthenticated input at it.
- **`PreviewProps` and the default export are load-bearing**, not decoration: the preview
  server enumerates `src/templates/` and needs both. A template without them silently
  disappears from the preview.
- **The palette is light-first, and that is a compatibility decision, not a taste one.** It used to
  be a dark card with `#a1a1aa` body copy. Outlook.com and Gmail's web client rewrite colours they
  read as a theme — they force the surface back to white and leave the text grey, which lands at
  about 2.4:1. A light design gives them nothing to fix. Four things hold that up and none of them
  are decoration: the `color-scheme`/`supported-color-schemes` metas in `<Head>` (Apple Mail and iOS
  auto-invert without them), a `bgcolor` attribute beside every `background-color` (the attribute is
  what Outlook's Word engine honours), the page background painted by a wrapper `<Section>` rather
  than only `<body>` (Gmail drops `<body>` and keeps its children), and the flat `iris-500` under
  the gradient rule (Outlook ignores `background-image`). Removing any one of them reintroduces a
  specific broken client. `theme.ts` carries the contrast table.
- **There must be no `<style>` block.** `apps/auth`'s suite asserts it, and the reason it asserts it
  is that the whole design has to survive a sanitiser that keeps only inline attributes. This is
  what rules out `@media (prefers-color-scheme: dark)` and is why the palette is light-first instead
  of adaptive. It is also why `PLAIN_TEXT_SKIP_CLASS` is a class name — a class attribute costs
  nothing in a mail client and is the one hook html-to-text can select on.
- **The logo is a hosted PNG, and every property of it is forced.** Gmail strips inline SVG and
  blocks `data:` URIs, so it cannot be embedded; it is served from the asset CDN
  (`https://cdn.franciscosolis.cl/emails/lockup.png`, the `franciscosolis` R2 bucket). It used to
  be `apps/api`'s `/brand/lockup.png`, and that route stays: a delivered email cannot be edited, so
  removing it would break the logo in every inbox from before the move. It is flattened onto white rather than
  transparent because a client that darkens the card does not darken image pixels — a transparent
  lockup loses the ink-coloured "Solis". Its `alt` is the wordmark, but that does *not* reach the
  plain-text part (`toPlainText` skips images), which is why the footer also names the brand in
  words. Changing the asset means replacing `assets/lockup.png` (the workflow uploads it on the push
  to `dev`) and, to keep old inboxes in step, re-encoding `apps/api/src/brand.ts`; see `README.md`.
- **The footer identifies the company, and that is a legal requirement rather than a design
  choice.** It used to end on the brand's positioning tagline, which told a recipient nothing about
  who had written to them. What is there now — razón social, RUT, domicilio, a link to the contact form (never a mailbox) and
  links to the Terms of Service and the Privacy Policy — comes from `company.ts` and is identical in
  every message, because an identity that varied by template would be worse than none. The legal
  links are fragments (`/legal#terms-of-service`), because the website serves every legal document
  from one route and selects between them by the slug seeded in `apps/cms/migrations/`. Each fact is
  its own `<Text>`: html-to-text keeps a block boundary as a line break, so the plain-text part gets
  the same legible lines instead of one run-on paragraph.
- **`ContentEmail`'s editor HTML keeps its own link styling.** Anchors inside the injected body come
  out in the client's default blue rather than `iris-500`, because reaching them would mean either a
  `<style>` block or rewriting the editor's markup, and both are ruled out above. Default link blue
  clears AA on white, so this is a known, bounded cosmetic gap — not something to fix by parsing the
  fragment.
