import { describe, expect, it } from 'vitest'
import { BOOT } from '@/docs'
import { gateway } from '../helpers/gateway'

describe('GET /docs', () => {
  it('serves the Scalar reference for the merged document', async () => {
    const response = await gateway('/docs')
    const page = await response.text()

    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toContain('text/html')
    expect(page).toContain("url:'/openapi.json'")
    expect(page).toMatch(/@scalar\/api-reference@\d+\.\d+\.\d+\/.+integrity="sha384-/)
  })

  it('allows the inline boot script by its exact hash and no request off this origin', async () => {
    const csp = (await gateway('/docs')).headers.get('Content-Security-Policy')
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(BOOT))

    expect(csp).toContain(`'sha256-${btoa(String.fromCharCode(...new Uint8Array(digest)))}'`)
    expect(csp).toContain("connect-src 'self'")
  })
})
