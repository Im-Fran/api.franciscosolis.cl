import type { Env } from '@/env'

/** Cloudflare's server-side verification endpoint (Turnstile "siteverify"). */
const TURNSTILE_VERIFY_ENDPOINT = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'

/** How long to wait for Cloudflare before treating the verification as failed. */
const TURNSTILE_TIMEOUT_MS = 5_000

type SiteVerifyResponse = {
  success: boolean
  'error-codes'?: string[]
}

type TurnstileVerdict = 'passed' | 'missing' | 'refused' | 'unavailable'

/**
 * Whether this deployment challenges bots at all. Both halves must be present: the secret verifies
 * a token and the site key is what the website needs to render a widget. A deployment with neither
 * — a local run, the test suite — challenges nobody rather than refusing everybody, which is the
 * same shape `apps/auth` uses for its own sign-in.
 */
const isTurnstileConfigured = (env: Env) => Boolean(env.TURNSTILE_SITE_KEY && env.TURNSTILE_SECRET_KEY)

/** What the website is told: the site key when a challenge is required, and nothing otherwise. */
const describeTurnstile = (env: Env) => ({
  required: isTurnstileConfigured(env),
  site_key: isTurnstileConfigured(env) ? (env.TURNSTILE_SITE_KEY as string) : null,
})

/**
 * Verifies a Turnstile token against Cloudflare.
 *
 * Answers a verdict instead of throwing, so the route decides the status code. An unreachable
 * Cloudflare is `unavailable`, never `passed`: this guards an endpoint that sends mail, and failing
 * open would make an outage at Cloudflare the moment to point a script at it. A token is
 * single-use on Cloudflare's side, so a replay comes back refused by this same path.
 */
const verifyTurnstile = async (
  env: Env,
  token: string | undefined | null,
  remoteIp: string | null,
): Promise<TurnstileVerdict> => {
  if (!isTurnstileConfigured(env)) {
    return 'passed'
  }
  if (!token) {
    return 'missing'
  }

  const body = new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY as string, response: token })
  if (remoteIp) {
    body.set('remoteip', remoteIp)
  }

  try {
    const response = await fetch(TURNSTILE_VERIFY_ENDPOINT, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(TURNSTILE_TIMEOUT_MS),
    })
    if (!response.ok) {
      console.error('turnstile verification failed', response.status)
      return 'unavailable'
    }
    const result = (await response.json()) as SiteVerifyResponse
    if (!result.success) {
      // Logged, never returned: telling a caller why their token was refused tells a script how to
      // fix it.
      console.warn('turnstile token refused', result['error-codes'])
      return 'refused'
    }
    return 'passed'
  } catch (error) {
    console.error('turnstile verification unreachable', error)
    return 'unavailable'
  }
}

export { describeTurnstile, isTurnstileConfigured, verifyTurnstile }
export type { TurnstileVerdict }
