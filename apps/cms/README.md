<div align="center">

# 📝 cms — Content Management

**Internal Cloudflare Worker behind `api.franciscosolis.cl/cms`: landing page content, legal pages and outgoing email, gated to `@franciscosolis.cl` accounts.**

[![License](https://img.shields.io/badge/license-GPL--3.0--only-blue)](https://github.com/Im-Fran/api.franciscosolis.cl/blob/dev/LICENSE)

</div>

---

## 📖 Overview

`cms` is what **franciscosolis.cl** is edited through. It is not exposed to the public internet
directly: the root gateway Worker (`apps/api`) reaches it through a Cloudflare **service binding**
and proxies `/cms/*`, so its public base URL is `https://api.franciscosolis.cl/cms`.

It owns three areas:

- **Landing page content** — projects, experience, skills, certifications and education, all in a
  single `content_entries` table discriminated by collection, with the collection-specific fields
  validated per collection.
- **Legal pages** — privacy policy, terms, cookies and so on, as documents with a version and an
  effective date.
- **Outgoing email** — ad-hoc or from a stored template, sent through **Cloudflare Email Sending**
  from the `mail.franciscosolis.cl` domain, with every attempt logged.

Reading published content is **public** — that is what the website itself calls. Everything under
`/admin` requires an access token issued by [`apps/auth`](../auth/README.md) for an
`@franciscosolis.cl` account.

---

## ✨ Features

- **One content model, many collections** — adding a collection is an entry in the registry
  (`src/lib/collections.ts`), not a migration. Shared columns cover title, slug, summary, body,
  status, ordering, dates, links and tags; a per-collection valibot schema validates the rest.
- **Strict content validation** — collection schemas are `strictObject`, so a misspelled field is
  a 422 instead of a typo silently stored in a JSON blob nobody reads again.
- **Draft / published / archived** — public routes only ever return `published` entries and 404
  everything else, so an unfinished draft is not even discoverable.
- **Manual ordering** — `position` first, then most recent, then title, with a bulk
  `POST /admin/content/:collection/reorder` for drag-and-drop front-ends.
- **Translations drafted by Workers AI, published by a person** — `POST /admin/translate` answers
  with a draft of one field in one language and writes nothing, so a model outage cannot corrupt an
  entry and nothing machine-translated reaches the site unread.
- **Bilingual content** — every entry and legal page carries a `translations` map (`en` lives in
  the row itself, other locales override it field by field). Public reads take `?locale=es` and
  answer with the text already resolved, plus a `locale` saying which language actually came back
  and an `available_locales` a language switcher is built from. A field nobody translated falls
  back rather than rendering empty, so a half-translated entry still shows.
- **Versioned legal pages** — `version` + `effective_at` alongside the body, so a published policy
  can say when it changed.
- **Email with templates** — `{{ variable }}` placeholders whose variable list is derived from the
  text itself, so the two can never drift. A send missing a value is refused rather than mailing a
  half-rendered message.
- **A house layout on every message** — the HTML body is wrapped in the shared
  [react-email](https://react.email) shell from
  [`@franciscosolis/emails`](../../packages/emails/README.md), the same one `apps/auth`'s sign-in
  links use, so everything from this domain arrives looking like the same sender. `layout: "raw"`
  opts a body out, and an HTML-only message picks up a plain-text alternative derived from the
  wrapped body.
- **Sender allowlist, twice** — an editor may only pick from `MAIL_ALLOWED_SENDERS`, and
  Cloudflare independently enforces `allowed_sender_addresses` from `wrangler.jsonc`.
- **Full email log** — every message is written to `email_messages` before it is attempted and
  updated with the outcome, rendered body included.
- **Offline token verification** — EdDSA access tokens are checked against the auth Worker's
  published JWKS, cached per isolate, with an automatic refetch when a key rotates. No service
  binding back into `auth`, no per-request call.
- **Domain-gated access** — a verified email address on an allowed domain, plus an audience that
  matches this CMS. A perfectly valid token minted for the public website does not open this door.
- **Audit trail** — every editorial write lands in `audit_logs` with the editor's address.
- **Auto-generated OpenAPI** — every route is described with `describeRoute` + valibot, published
  at `/openapi.json` and merged into the gateway's combined document under `/cms/*`.

---

## 🛠 Tech Stack

| Layer | Technology |
|-------|-----------|
| Runtime | Cloudflare Workers (`nodejs_compat`) |
| Framework | [Hono](https://hono.dev) + [hono-openapi](https://www.npmjs.com/package/hono-openapi) |
| Validation | [valibot](https://valibot.dev) |
| Database | Cloudflare D1 (`franciscosolis_cms`) + [Drizzle ORM](https://orm.drizzle.team) |
| Email | [Cloudflare Email Sending](https://developers.cloudflare.com/email-service/) |
| Email templates | [react-email](https://react.email) via `@franciscosolis/emails` |
| Auth | EdDSA JWTs from `apps/auth`, verified offline against its JWKS |
| Language | TypeScript (strict) |

---

## 🚀 Getting Started

Dependencies are installed from the **monorepo root** (`pnpm install`).

### 1. Apply migrations

The `franciscosolis_cms` D1 database already exists and its id is wired into `wrangler.jsonc`;
only the tables need creating.

```bash
pnpm run db:migrate:local     # local development
pnpm run db:migrate:remote    # production
pnpm run db:migrate:list      # what is still pending in production
```

In production these are applied by the repo's `Migrate` workflow on a push to `dev` that touches
`migrations/`, not by hand — see the root README. The commands above are for local work and for a
database that has drifted.

Four migrations run. `0000_init.sql` creates the schema and `0001_seed_landing_content.sql` fills it
with the content franciscosolis.cl already renders — its projects, work timeline, toolbox,
certifications and degree, plus the Terms of Service and the Privacy Policy. `0002_content_translations.sql`
adds the `translations` column and `0003_seed_spanish_translations.sql` fills in the Spanish. Every
insert is an `INSERT OR IGNORE` keyed on the same unique indexes the API is, and every translation
update is guarded on an empty map, so applying them twice writes nothing and an entry an editor has
since rewritten is never clobbered. Both the site and the CMS therefore
start from the same content, and editing it here is what changes it from now on.

### 2. Point the Worker at a local auth service

```bash
cp .dev.vars.example .dev.vars
```

There are no secrets to fill in — the file only redirects `AUTH_ISSUER` at the local auth Worker so
tokens minted locally are accepted. The public keys come over the `AUTH` service binding, which
`wrangler dev` wires to the auth Worker running beside this one, so they need no override.

### 3. Run it

```bash
pnpm run dev    # http://localhost:8790, inspector on 9232
```

From the monorepo root, `pnpm run dev` starts this Worker alongside `api`, `landing` and `auth`,
which is what the `/cms/*` proxy needs to have something to forward to.

---

## 🔐 Getting in

The CMS is registered in the auth database as the public client `franciscosolis-cms`
(`apps/auth/migrations/0002_cms_application.sql`). A front-end signs in with the standard
authorization code + PKCE flow against `https://api.franciscosolis.cl/auth`, asking for that
client id, and sends the resulting access token as `Authorization: Bearer <token>`.

Three conditions have to hold for a request to reach an admin route:

1. The token is valid, unexpired and signed by the configured issuer.
2. Its `aud` is listed in `CMS_ALLOWED_AUDIENCES` — a token minted for the public website is
   rejected here.
3. Its email address is **verified** and its domain is listed in `CMS_ALLOWED_EMAIL_DOMAINS`
   (`franciscosolis.cl`).

Because sign-up in `apps/auth` is invitation-only, a new editor also needs an invitation before
they can sign in at all.

The redirect URIs registered for the CMS client are placeholders until the front-end has a real
URL; update them with `PATCH /auth/admin/applications/franciscosolis-cms`.

---

## 📡 API

Paths below are relative to `https://api.franciscosolis.cl/cms`.

### Public

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/` | Status, the list of collections and the locales published |
| `GET` | `/collections` | Collections with their names and descriptions |
| `GET` | `/content/:collection` | Published entries (`locale`, `featured`, `tag`, `search`, `limit`, `offset`) |
| `GET` | `/content/:collection/:slug` | A single published entry (`locale`) |
| `GET` | `/legal` | Published legal pages, without bodies (`locale`) |
| `GET` | `/legal/:slug` | A single published legal page (`locale`) |
| `GET` | `/inbox/config` | Whether the contact and support forms need a Turnstile challenge, and its site key |
| `POST` | `/contact` | Sends a message to the site owner (`name`, `email`, `subject`, `message`, `turnstile_token`) |
| `POST` | `/support` | Same, to the support inbox, with an optional `product` |
| `GET` | `/openapi.json` | This Worker's OpenAPI document |

### Editorial (Bearer token required)

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/admin/me` | The editor behind the current token |
| `GET` | `/admin/audit` | Trail of every write made through the CMS |
| `GET` | `/admin/content/:collection` | Entries in every state (`status`, `search`, `tag`) |
| `POST` | `/admin/content/:collection` | Create an entry |
| `POST` | `/admin/content/:collection/reorder` | Bulk-set `position` |
| `GET` | `/admin/content/:collection/:id` | A single entry by id |
| `PATCH` | `/admin/content/:collection/:id` | Update an entry |
| `DELETE` | `/admin/content/:collection/:id` | Delete an entry |
| `GET` | `/admin/legal` | Every legal page, drafts included |
| `POST` | `/admin/legal` | Create a legal page |
| `GET` `PATCH` `DELETE` | `/admin/legal/:id` | Read, update or delete a legal page |
| `GET` | `/admin/email-templates` | Templates with their variables |
| `POST` | `/admin/email-templates` | Create a template |
| `GET` `PATCH` `DELETE` | `/admin/email-templates/:id` | Read, update or delete a template |
| `POST` | `/admin/emails` | Send an email |
| `GET` | `/admin/emails` | Log of every send attempt |
| `GET` | `/admin/emails/:id` | A single logged message |
| `POST` | `/admin/translate` | Draft a translation of one prose field with Workers AI |

### Example — publish a project

```bash
curl -X POST https://api.franciscosolis.cl/cms/admin/content/projects \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "title": "api.franciscosolis.cl",
    "summary": "Monorepo of Cloudflare Workers behind the public API",
    "status": "published",
    "featured": true,
    "started_at": "2026-01-15",
    "tags": ["hono", "cloudflare"],
    "data": {
      "role": "Author",
      "technologies": ["Hono", "D1"],
      "repository_url": "https://github.com/Im-Fran/api.franciscosolis.cl"
    }
  }'
```

### Example — send a templated email

```bash
curl -X POST https://api.franciscosolis.cl/cms/admin/emails \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{
    "to": ["someone@example.com"],
    "template": "contact-reply",
    "variables": { "name": "Ada", "topic": "the CMS" }
  }'
```

The response is `202` with the logged message; its `status` is `sent` or `failed`. A provider
failure is reported in the body rather than as an HTTP error, because the attempt was recorded
either way.

The HTML body is wrapped in the shared house layout before it goes out, and the message logged in
`email_messages` is the wrapped one — the log is meant to answer "what exactly did we send that
person". Two fields tune it:

| Field | Effect |
|-------|--------|
| `layout` | `branded` (default) wraps the body; `raw` sends it exactly as given, for a body that is already a complete document. |
| `heading` | Title inside the card. Defaults to the subject. Ignored when `layout` is `raw`. |

A message with only a `text` body is never promoted to HTML — that is a change of intent, not of
styling — and a `text` you supply is never overwritten. Preview the layout with
`pnpm --filter @franciscosolis/emails run preview`.

---

## 🧱 Content model

Every collection shares the same columns and differs only in its `data` blob:

| Collection | `data` fields |
|------------|---------------|
| `projects` | `role`, `client`, `technologies[]`, `repository_url`, `demo_url`, `highlights[]` |
| `experience` | `company`, `position`, `location`, `employment_type`, `company_url`, `achievements[]`, `technologies[]` |
| `skills` | `category`, `level` (1–5), `years_of_experience`, `icon` |
| `certifications` | `issuer`, `credential_id`, `credential_url`, `expires` |
| `education` | `institution`, `degree`, `field`, `location`, `institution_url` |

To add a collection, add an entry to `COLLECTIONS` in `src/lib/collections.ts` with its `data`
schema. No migration and no new route are needed — listings, validation and the OpenAPI document
pick it up from the registry.

### Translations

The columns above hold the default locale (`en`). Other languages live in a `translations` map
that overrides prose only:

```json
{ "es": { "title": "Puerta de enlace", "summary": "Enrutado en el borde" } }
```

`title`, `subtitle`, `summary` and `body` are translatable (`title`, `summary` and `body` on a
legal page). Slugs, ordering, dates, links, tags and `data` are not — they are the same fact in
every language, and duplicating them per locale is how a reorder ends up applied to one language's
list and not the other's.

Editorial responses always come back in the default locale with the raw map beside them; a
localized `title` there would be an editor saving the Spanish back over the English row. `PATCH`
replaces the map wholesale, exactly like `data`. The published languages are listed by `GET /`.

#### Drafting one with Workers AI

`POST /admin/translate` answers with a machine-translated draft of a single field, and **writes
nothing**:

```bash
curl -s https://api.franciscosolis.cl/cms/admin/translate \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"text":"Edge-routed gateway","field":"title","target_locale":"es"}'
```

```json
{ "code": 200, "data": { "translation": "Puerta de enlace enrutada en el borde", "field": "title", "source_locale": "en", "target_locale": "es", "model": "@cf/meta/llama-3.3-70b-instruct-fp8-fast" } }
```

The draft is saved, edited or discarded through the ordinary `PATCH`, and four things follow from
that. A model outage cannot corrupt an entry, because the route touches no table. Nothing
machine-translated is published without somebody having read it, because publishing is a separate
request a human makes. There is no "translated by AI" flag to keep in sync, because by the time the
text is stored it is simply what the editor wrote. And a failed, timed-out or unreadable answer is a
`200` with `translation: null` — an outage costs a button that produced nothing, not a draft.

Only the caller's own mistakes are errors: an unknown `field`, a blank `text`, a source over
`translation.max_source_chars` (reported by `GET /`) or the same locale twice. One editor may ask for
120 drafts an hour, counted in `ai_requests`, successful or not — Workers AI is billed per neuron
with no per-Worker spend cap, and that limit is the ceiling on what a loop in a front-end can cost.

The prompt itself lives in [`@franciscosolis/translate`](../../packages/translate/README.md), shared
with [`apps/marketplace`](../marketplace/README.md).

---

## ⚙️ Configuration

All configuration lives in `wrangler.jsonc` under `vars`:

| Variable | Purpose |
|----------|---------|
| `AUTH_JWKS_URL` | Path the JWKS is read from, over the `AUTH` binding |
| `AUTH_ISSUER` | Expected `iss` claim; must match the auth Worker's issuer |
| `CMS_ALLOWED_AUDIENCES` | Client application ids whose tokens are accepted |
| `CMS_ALLOWED_EMAIL_DOMAINS` | Email domains allowed into the CMS |
| `MAIL_FROM_EMAIL` / `MAIL_FROM_NAME` | Default sender identity |
| `MAIL_ALLOWED_SENDERS` | Addresses an editor may send as |
| `AI_TEXT_MODEL` | Workers AI model behind the translation drafts |
| `TURNSTILE_SITE_KEY` | Public half of the Turnstile widget the public forms render |

Secrets (`wrangler secret put <NAME>`, and again with `--env dev` — a different store):

| Secret | Purpose |
|--------|---------|
| `CONTACT_INBOX_EMAIL` | Where `POST /contact` delivers. Never in the repository: it is public |
| `SUPPORT_INBOX_EMAIL` | Where `POST /support` delivers |
| `TURNSTILE_SECRET_KEY` | Verifies a form's Turnstile token. Unset, the forms challenge nobody |

Bindings: `INBOX_LIMITER` (rate limit for the public forms), `DB` (D1 `franciscosolis_cms`), `EMAIL` (Cloudflare Email Sending, restricted by
`allowed_sender_addresses`), `AI` (Workers AI, used only by `POST /admin/translate`) and `AUTH`
(service binding to the auth Worker, used only to read its published JWKS — see the note on offline
verification below).

---

## 🌐 Deployment

```bash
pnpm run deploy
```

Migrations are not part of that: the repo's `Migrate` workflow applies them on a push to `dev` that
touches `migrations/`, and `pnpm run db:migrate:remote` is the manual fallback. See the root README
for the ordering caveat between the two.

This Worker must be deployed under exactly the name `cms` for the gateway's `CMS` service binding
to resolve. It needs no custom domain of its own — it is reached through
`api.franciscosolis.cl/cms`.

---

## 📄 License

Licensed under the **GNU General Public License v3.0** — see [LICENSE](LICENSE).
