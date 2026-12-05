import { Hono } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { describeRoute, resolver, validator } from 'hono-openapi'
import * as v from 'valibot'
import { getDb } from '@/db/client'
import type { AppEnv } from '@/env'
import { INBOX_LIMITS } from '@/lib/config'
import { describeTurnstile, verifyTurnstile } from '@/lib/turnstile'
import { deliverInboxMessage } from '@/services/inbox'

/**
 * The website's two public forms: contact and support.
 *
 * They exist so no mailbox has to be printed on a page, in a structured-data block or in the footer
 * of every email — an address that is public gets spam, and these forms are the replacement for it.
 * Everything here is written for an endpoint that anybody on the internet can call and that ends in
 * a real inbox, so it asks for four independent things before it sends:
 *
 * 1. a **Turnstile** token, wherever a keypair is configured;
 * 2. a **rate limit** per client IP *and* per sender address, so one visitor cannot flood the inbox
 *    and one address cannot be used to flood a victim's through `replyTo`;
 * 3. a **honeypot** field a person never sees. A bot that fills it is answered with the same
 *    success a person gets, so it learns nothing and does not retry;
 * 4. **bounded, single-line headers**: name and subject are trimmed and cannot carry a newline.
 *
 * The recipient is never part of the request and never part of any response. Which inbox a message
 * goes to is decided by which route it was posted to.
 */
const app = new Hono<AppEnv>()

/** A header-like field: trimmed, one line, bounded. Control characters are refused, not stripped. */
const singleLine = (max: number) =>
  v.pipe(
    v.string(),
    v.trim(),
    v.minLength(1),
    v.maxLength(max),
    // eslint-disable-next-line no-control-regex
    v.regex(/^[^\u0000-\u001f\u007f]+$/, 'Must be a single line of text'),
  )

const messageFields = {
  name: singleLine(INBOX_LIMITS.maxNameLength),
  email: v.pipe(v.string(), v.trim(), v.toLowerCase(), v.maxLength(254), v.email()),
  subject: singleLine(INBOX_LIMITS.maxSubjectLength),
  message: v.pipe(
    v.string(),
    v.trim(),
    v.minLength(INBOX_LIMITS.minMessageLength),
    v.maxLength(INBOX_LIMITS.maxMessageLength),
  ),
  /** The Turnstile token. Required only where a keypair is configured; checked by the route. */
  turnstile_token: v.optional(v.string()),
  /** Honeypot. A real visitor never sees this field, so any value in it is a bot. */
  website: v.optional(v.string()),
}

const contactBody = v.object(messageFields)
const supportBody = v.object({
  ...messageFields,
  /** The product a request was opened from, when it was opened from a product page. */
  product: v.optional(singleLine(INBOX_LIMITS.maxProductLength)),
})

const receivedSchema = v.object({
  code: v.literal(200),
  data: v.object({ received: v.literal(true) }),
})

const configSchema = v.object({
  code: v.literal(200),
  data: v.object({
    turnstile: v.object({ required: v.boolean(), site_key: v.nullable(v.string()) }),
  }),
})

const tooMany = () =>
  new HTTPException(429, {
    res: Response.json(
      { code: 429, error: 'Too many messages; try again in a minute' },
      { status: 429, headers: { 'Retry-After': '60', 'Cache-Control': 'no-store' } },
    ),
  })

/**
 * Every gate in front of the inbox, in the order that spends the least first: the rate limit costs
 * nothing, the Turnstile check is a subrequest, and neither runs for a honeypot hit.
 *
 * Returns `true` when the message should actually be delivered.
 */
const admit = async (
  c: { env: AppEnv['Bindings']; req: { header: (name: string) => string | undefined } },
  body: { email: string; turnstile_token?: string; website?: string },
): Promise<boolean> => {
  if (body.website) {
    // The honeypot answers like a success. Rate limiting it would only tell the bot where the line is.
    return false
  }

  const ip = c.req.header('CF-Connecting-IP') ?? 'unknown'
  const [byIp, bySender] = await Promise.all([
    c.env.INBOX_LIMITER.limit({ key: `ip:${ip}` }),
    c.env.INBOX_LIMITER.limit({ key: `sender:${body.email}` }),
  ])
  if (!byIp.success || !bySender.success) {
    throw tooMany()
  }

  const verdict = await verifyTurnstile(c.env, body.turnstile_token, c.req.header('CF-Connecting-IP') ?? null)
  if (verdict === 'missing' || verdict === 'refused') {
    throw new HTTPException(400, { message: 'The verification challenge was not completed. Reload it and try again.' })
  }
  if (verdict === 'unavailable') {
    throw new HTTPException(503, { message: 'The verification service is unavailable. Try again in a moment.' })
  }
  return true
}

app.get(
  '/inbox/config',
  describeRoute({
    description:
      'What the contact and support forms need to render: whether a Turnstile challenge is required and its public site key. Nothing about where messages are delivered.',
    tags: ['Inbox'],
    responses: {
      200: {
        description: 'Form configuration',
        content: { 'application/json': { schema: resolver(configSchema) } },
      },
    },
  }),
  (c) => c.json({ code: 200, data: { turnstile: describeTurnstile(c.env) } }),
)

const deliveryFailed = () =>
  new HTTPException(502, { message: 'The message could not be delivered. Try again in a few minutes.' })

app.post(
  '/contact',
  describeRoute({
    description:
      'Sends a message to the owner of the site. Public, rate limited, and protected by a Turnstile challenge wherever one is configured. The recipient is fixed by the service; the sender\'s address becomes the reply address.',
    tags: ['Inbox'],
    responses: {
      200: { description: 'Message accepted', content: { 'application/json': { schema: resolver(receivedSchema) } } },
      400: { description: 'Invalid fields, or the verification challenge was not completed' },
      429: { description: 'Too many messages from this address or network' },
      502: { description: 'The message could not be delivered' },
      503: { description: 'The verification service is unavailable' },
    },
  }),
  validator('json', contactBody),
  async (c) => {
    const body = c.req.valid('json')
    if (await admit(c, body)) {
      const delivered = await deliverInboxMessage(getDb(c.env), c.env, {
        kind: 'contact',
        name: body.name,
        email: body.email,
        subject: body.subject,
        message: body.message,
        product: null,
      })
      if (!delivered) {
        throw deliveryFailed()
      }
    }
    return c.json({ code: 200, data: { received: true as const } })
  },
)

app.post(
  '/support',
  describeRoute({
    description:
      'Opens a support request about one of the apps, a purchase or a download. Same protections as the contact form; it is delivered to the support inbox instead, so the two never share a queue. `product` is the product page the request was opened from, when there was one.',
    tags: ['Inbox'],
    responses: {
      200: { description: 'Request accepted', content: { 'application/json': { schema: resolver(receivedSchema) } } },
      400: { description: 'Invalid fields, or the verification challenge was not completed' },
      429: { description: 'Too many messages from this address or network' },
      502: { description: 'The request could not be delivered' },
      503: { description: 'The verification service is unavailable' },
    },
  }),
  validator('json', supportBody),
  async (c) => {
    const body = c.req.valid('json')
    if (await admit(c, body)) {
      const delivered = await deliverInboxMessage(getDb(c.env), c.env, {
        kind: 'support',
        name: body.name,
        email: body.email,
        subject: body.subject,
        message: body.message,
        product: body.product ?? null,
      })
      if (!delivered) {
        throw deliveryFailed()
      }
    }
    return c.json({ code: 200, data: { received: true as const } })
  },
)

export default app
