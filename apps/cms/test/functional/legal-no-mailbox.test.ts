import { env } from 'cloudflare:test'
import { describe, expect, it } from 'vitest'

/**
 * Covers `migrations/0005_legal_contact_form.sql`. Like the seed tests it does not clear the
 * database: the rows under test are the ones the migrations left behind, which is the point.
 */

type LegalRow = { slug: string; body: string; translations: string | null }

const pages = async () => {
  const { results } = await env.DB.prepare(
    "SELECT slug, body, translations FROM legal_pages WHERE slug IN ('terms-of-service', 'privacy-policy')",
  ).all<LegalRow>()
  return results
}

describe('the seeded legal pages', () => {
  it('no longer print a mailbox, in English or in Spanish', async () => {
    const rows = await pages()
    expect(rows).toHaveLength(2)
    for (const row of rows) {
      expect(row.body).not.toMatch(/[\w.+-]+@franciscosolis\.cl/)
      expect(row.translations ?? '').not.toMatch(/[\w.+-]+@franciscosolis\.cl/)
    }
  })

  it('point at the contact form instead', async () => {
    for (const row of await pages()) {
      expect(row.body).toContain('https://franciscosolis.cl/contact')
      expect(row.translations).toContain('https://franciscosolis.cl/contact')
    }
  })

  it('keep the translations valid JSON', async () => {
    for (const row of await pages()) {
      expect(() => JSON.parse(row.translations ?? '{}')).not.toThrow()
    }
  })
})
