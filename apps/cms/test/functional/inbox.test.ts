import { SELF, env } from 'cloudflare:test'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { EmailMessage, EmailSender, RateLimiter } from '@/env'
import { clearDatabase } from '../helpers/db'

let realEmail: EmailSender
let realLimiter: RateLimiter
let sent: EmailMessage[]
let sendError: Error | null
/** Keys the limiter was asked about, and the ones it should refuse. */
let limited: string[]
let refused: Set<string>

const valid = {
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  subject: 'Hello there',
  message: 'I would like to talk about a project.',
}

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  SELF.fetch(`https://cms.internal${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  })

const errorOf = async (response: Response) => (await response.json<{ error: string }>()).error

beforeAll(() => {
  realEmail = env.EMAIL
  realLimiter = env.INBOX_LIMITER
})

afterAll(() => {
  env.EMAIL = realEmail
  env.INBOX_LIMITER = realLimiter
})

beforeEach(async () => {
  await clearDatabase()
  sent = []
  sendError = null
  limited = []
  refused = new Set()
  env.EMAIL = {
    send: async (message) => {
      sent.push(message)
      if (sendError) {
        throw sendError
      }
      return { messageId: '<id@mail.franciscosolis.cl>' }
    },
  }
  env.INBOX_LIMITER = {
    limit: async ({ key }) => {
      limited.push(key)
      return { success: !refused.has(key) }
    },
  }
})

afterEach(() => {
  vi.unstubAllGlobals()
  env.TURNSTILE_SITE_KEY = undefined
  env.TURNSTILE_SECRET_KEY = undefined
})

describe('GET /inbox/config', () => {
  it('says no challenge is required when no keypair is configured', async () => {
    const response = await SELF.fetch('https://cms.internal/inbox/config')
    expect(response.status).toBe(200)
    expect((await response.json<{ data: unknown }>()).data).toEqual({
      turnstile: { required: false, site_key: null },
    })
  })

  it('advertises the site key, and only the site key, when one is configured', async () => {
    env.TURNSTILE_SITE_KEY = 'site-key'
    env.TURNSTILE_SECRET_KEY = 'secret-key'
    const text = await (await SELF.fetch('https://cms.internal/inbox/config')).text()
    expect(text).toContain('site-key')
    expect(text).not.toContain('secret-key')
    expect(text).not.toContain('example.test')
  })
})

describe('POST /contact', () => {
  it('delivers to the contact inbox with the visitor as reply-to, and never as sender', async () => {
    const response = await post('/contact', valid)

    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ code: 200, data: { received: true } })
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({
      to: ['contact-inbox@example.test'],
      replyTo: 'ada@example.com',
      subject: '[Contact] Hello there',
    })
    expect(sent[0]?.from).toMatchObject({ email: 'hola@mail.franciscosolis.cl' })
    expect(sent[0]?.html).toContain('I would like to talk about a project.')
    expect(sent[0]?.text).toContain('Ada Lovelace')
  })

  it('never reveals the destination in the response', async () => {
    const text = await (await post('/contact', valid)).text()
    expect(text).not.toContain('example.test')
  })

  it('records every submission in the email log', async () => {
    await post('/contact', valid)
    const row = await env.DB.prepare('SELECT status, sent_by, reply_to FROM email_messages').first<{
      status: string
      sent_by: string
      reply_to: string
    }>()
    expect(row).toEqual({ status: 'sent', sent_by: 'public:contact-form', reply_to: 'ada@example.com' })
  })

  it('escapes what the visitor typed', async () => {
    await post('/contact', { ...valid, name: '<script>alert(1)</script>', message: '<img src=x onerror=alert(1)> hello there' })
    expect(sent[0]?.html).not.toContain('<script>')
    expect(sent[0]?.html).not.toContain('<img src=x')
  })

  it.each([
    ['a missing name', { ...valid, name: '' }],
    ['an invalid email', { ...valid, email: 'not-an-email' }],
    ['a newline in the subject', { ...valid, subject: 'Hi\r\nBcc: victim@example.com' }],
    ['a message that is too short', { ...valid, message: 'hi' }],
    ['a message that is too long', { ...valid, message: 'x'.repeat(5_001) }],
  ])('refuses %s', async (_label, body) => {
    const response = await post('/contact', body)
    expect(response.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('ignores a recipient the caller tries to choose', async () => {
    await post('/contact', { ...valid, to: 'victim@example.com', cc: 'victim@example.com' })
    expect(sent[0]?.to).toEqual(['contact-inbox@example.test'])
  })

  it('answers a honeypot hit like a success and sends nothing', async () => {
    const response = await post('/contact', { ...valid, website: 'https://spam.example' })
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ code: 200, data: { received: true } })
    expect(sent).toHaveLength(0)
    expect(limited).toHaveLength(0)
  })

  it('rate limits per client IP', async () => {
    refused.add('ip:203.0.113.7')
    const response = await post('/contact', valid)
    expect(response.status).toBe(429)
    expect(response.headers.get('Retry-After')).toBe('60')
    expect(sent).toHaveLength(0)
  })

  it('rate limits per sender address, so one address cannot be used to flood another inbox', async () => {
    refused.add('sender:ada@example.com')
    expect((await post('/contact', valid, { 'CF-Connecting-IP': '198.51.100.9' })).status).toBe(429)
    expect(sent).toHaveLength(0)
  })

  it('tells the visitor to retry when the provider fails, without leaking the provider error', async () => {
    sendError = new Error('smtp exploded for contact-inbox@example.test')
    const response = await post('/contact', valid)
    expect(response.status).toBe(502)
    expect(await errorOf(response)).not.toContain('example.test')
    const row = await env.DB.prepare('SELECT status FROM email_messages').first<{ status: string }>()
    expect(row?.status).toBe('failed')
  })
})

describe('POST /support', () => {
  it('delivers to the support inbox, apart from the contact one', async () => {
    const response = await post('/support', { ...valid, product: 'Simple Backups' })

    expect(response.status).toBe(200)
    expect(sent[0]).toMatchObject({
      to: ['support-inbox@example.test'],
      replyTo: 'ada@example.com',
      subject: '[Support] Hello there',
    })
    expect(sent[0]?.html).toContain('Simple Backups')
    const row = await env.DB.prepare('SELECT sent_by FROM email_messages').first<{ sent_by: string }>()
    expect(row?.sent_by).toBe('public:support-form')
  })

  it('works without a product', async () => {
    expect((await post('/support', valid)).status).toBe(200)
  })
})

describe('Turnstile', () => {
  beforeEach(() => {
    env.TURNSTILE_SITE_KEY = 'site-key'
    env.TURNSTILE_SECRET_KEY = 'secret-key'
  })

  const stubSiteVerify = (answer: () => Response | Promise<Response>) => {
    const fetchMock = vi.fn(async () => answer())
    vi.stubGlobal('fetch', fetchMock)
    return fetchMock
  }

  it('refuses a submission with no token', async () => {
    const response = await post('/contact', valid)
    expect(response.status).toBe(400)
    expect(sent).toHaveLength(0)
  })

  it('delivers once Cloudflare accepts the token', async () => {
    const verify = stubSiteVerify(() => Response.json({ success: true }))
    const response = await post('/contact', { ...valid, turnstile_token: 'good' })

    expect(response.status).toBe(200)
    expect(sent).toHaveLength(1)
    const [, init] = verify.mock.calls[0] as unknown as [string, RequestInit]
    expect(String(init.body)).toContain('response=good')
    expect(String(init.body)).toContain('remoteip=203.0.113.7')
  })

  it('refuses a token Cloudflare rejects', async () => {
    stubSiteVerify(() => Response.json({ success: false, 'error-codes': ['timeout-or-duplicate'] }))
    const response = await post('/contact', { ...valid, turnstile_token: 'spent' })
    expect(response.status).toBe(400)
    expect(await errorOf(response)).not.toContain('timeout-or-duplicate')
    expect(sent).toHaveLength(0)
  })

  it('fails closed when Cloudflare cannot be reached', async () => {
    stubSiteVerify(() => {
      throw new Error('network down')
    })
    const response = await post('/contact', { ...valid, turnstile_token: 'good' })
    expect(response.status).toBe(503)
    expect(sent).toHaveLength(0)
  })
})
