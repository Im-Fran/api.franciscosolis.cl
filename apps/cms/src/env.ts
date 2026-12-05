import type { Editor } from '@/middleware/auth'

/** One recipient/sender of an email sent through Cloudflare Email Sending. */
type EmailAddress = {
  email: string
  name?: string
}

type EmailMessage = {
  to: string | EmailAddress | (string | EmailAddress)[]
  from: string | EmailAddress
  subject: string
  html?: string
  text?: string
  replyTo?: string | EmailAddress
  headers?: Record<string, string>
}

/**
 * Cloudflare Email Sending binding (`send_email` in wrangler.jsonc). Declared locally instead of
 * relying on `@cloudflare/workers-types`, whose `SendEmail` type still describes the older
 * raw-MIME Email Routing binding rather than the structured `send()` of Email Sending.
 */
type EmailSender = {
  send(message: EmailMessage): Promise<{ messageId: string }>
}

/**
 * The Workers AI binding, narrowed to the one method this Worker calls.
 *
 * Written out here rather than taken from `@cloudflare/workers-types`, whose types for this binding
 * have historically lagged the runtime. Every call goes through `src/services/ai.ts`, so this is
 * the complete surface.
 */
type AiBinding = {
  run(model: string, input: Record<string, unknown>): Promise<unknown>
}

/**
 * Workers Rate Limiting binding (`ratelimits` in wrangler.jsonc). Declared locally because the
 * shipped type is not exported under a stable name across `workers-types` releases.
 */
type RateLimiter = {
  limit(options: { key: string }): Promise<{ success: boolean }>
}

type Env = {
  /** D1 database `franciscosolis_cms`. */
  DB: D1Database
  /** Cloudflare Email Sending binding, sending from the `mail.franciscosolis.cl` domain. */
  EMAIL: EmailSender
  /** Service binding to the auth Worker. Used for one thing only: reading its published JWKS. */
  AUTH: Fetcher
  /** Rate limiter for the public forms, keyed by client IP. See `routes/inbox.ts`. */
  INBOX_LIMITER: RateLimiter
  /** Workers AI. Used for one thing only: drafting a translation of a prose field. */
  AI: AiBinding

  /** Path the JWKS is read from over `AUTH`. Access tokens are verified offline against it. */
  AUTH_JWKS_URL: string
  /** Expected `iss` claim of an access token. Must match the auth Worker's `AUTH_ISSUER`. */
  AUTH_ISSUER: string
  /** Comma-separated client application ids (`aud` claim) whose tokens are accepted here. */
  CMS_ALLOWED_AUDIENCES: string
  /** Comma-separated email domains allowed into the CMS. The access gate. */
  CMS_ALLOWED_EMAIL_DOMAINS: string

  MAIL_FROM_EMAIL: string
  MAIL_FROM_NAME: string
  /** Comma-separated addresses an editor may send as. Subset of `allowed_sender_addresses`. */
  MAIL_ALLOWED_SENDERS: string

  /** Where the contact form delivers. A secret: this repository is public and the address must not be in it. */
  CONTACT_INBOX_EMAIL: string
  /** Where the support form delivers, apart from the contact inbox on purpose. A secret, for the same reason. */
  SUPPORT_INBOX_EMAIL: string
  /** Turnstile site key, the public half. Without it (or the secret) the forms challenge nobody. */
  TURNSTILE_SITE_KEY?: string
  /** Turnstile secret key, the half that verifies a token against Cloudflare. Secret. */
  TURNSTILE_SECRET_KEY?: string

  /** Workers AI text model behind the translation drafts. A var so a retired model is a deploy. */
  AI_TEXT_MODEL: string
}

/** Values `requireEditor` puts on the Hono context for downstream handlers. */
type Variables = {
  editor: Editor
}

/** Shape every Hono instance in this Worker is parameterised with. */
type AppEnv = {
  Bindings: Env
  Variables: Variables
}

export type { AiBinding, AppEnv, EmailAddress, EmailMessage, EmailSender, Env, RateLimiter, Variables }
