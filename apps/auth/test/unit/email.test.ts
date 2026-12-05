import { env } from 'cloudflare:test'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { accountAccessTemplate, invitationTemplate, magicLinkTemplate, sendEmail, type Template } from '@/services/email'
import { captureEmails } from '../helpers/email'

const mailbox = captureEmails()
afterEach(() => {
  mailbox.sent.length = 0
})

describe('magicLinkTemplate', () => {
  let template: Template

  beforeAll(async () => {
    template = await magicLinkTemplate({
      url: 'https://api.franciscosolis.cl/auth/magic-link/callback?token=abc',
      applicationName: 'franciscosolis.cl',
      expiresInMinutes: 15,
    })
  })

  it('names the application in the subject and the body', () => {
    expect(template.subject).toBe('Your sign-in link for franciscosolis.cl')
    expect(template.html).toContain('Sign in to franciscosolis.cl')
    expect(template.text).toContain('Sign in to franciscosolis.cl')
  })

  it('carries the link in both the HTML and the plain-text part', () => {
    expect(template.text).toContain('https://api.franciscosolis.cl/auth/magic-link/callback?token=abc')
    expect(template.html).toContain('magic-link/callback?token=abc')
  })

  it('tells the recipient how long the link lasts and that it works once', () => {
    expect(template.text).toContain('expires in 15 minutes')
    expect(template.text).toContain('works once')
  })

  it('reassures a recipient who did not ask for it', () => {
    expect(template.text).toContain('If you did not request this link')
  })

  it('embeds its styling inline, since mail clients strip style blocks', () => {
    expect(template.html).not.toContain('<style')
    expect(template.html).toContain('style="')
  })

  it('sets an inbox preview line instead of letting the client invent one', () => {
    // react-email renders `<Preview>` as a hidden block marked `data-skip-in-text`, which is also
    // why it must not turn up in the plain-text alternative.
    expect(template.html).toContain('data-skip-in-text="true"')
    expect(template.text).not.toContain('Your sign-in link for')
  })

  it('leaves the heading in sentence case in the plain-text part', () => {
    // html-to-text upper-cases headings unless told otherwise, which reads as shouting and is a
    // shape spam filters score against.
    expect(template.text).not.toContain('SIGN IN TO')
  })
})

/**
 * These pin the decisions in `packages/emails/src/theme.ts` from the consumer side, because that
 * package has no suite of its own — rendering has to be exercised inside `workerd`, and this is
 * where that happens. They are about the shape of the document, not about taste: each one is a way
 * an email has actually arrived unreadable in a real client.
 */
describe('branding and legibility', () => {
  let html: string

  beforeAll(async () => {
    html = (await magicLinkTemplate({
      url: 'https://api.test/cb',
      applicationName: 'App',
      expiresInMinutes: 15,
    })).html
  })

  it('declares a light colour scheme, so Apple Mail and iOS do not invert it', () => {
    expect(html).toContain('name="color-scheme" content="light"')
    expect(html).toContain('name="supported-color-schemes" content="light"')
  })

  it('carries the brand lockup from a public URL, with the wordmark as its alt text', () => {
    // A `data:` URI would be blocked by Gmail and inline SVG stripped, so the logo has to be an
    // ordinary hosted image — served from the asset CDN, which `assets/lockup.png` is uploaded to.
    expect(html).toContain('src="https://cdn.franciscosolis.cl/emails/lockup.png"')
    expect(html).toContain('alt="FranciscoSolis"')
  })

  it('paints its surfaces with a bgcolor attribute as well as an inline style', () => {
    // Outlook's Word engine and several webmail sanitisers honour the attribute and not the
    // property. A card that only declares one of the two is a card that can lose its background.
    expect(html).toContain('bgcolor="#ffffff"')
    expect(html).toContain('background-color:#ffffff')
  })

  it('keeps body copy at ink rather than a grey that dies on a repainted background', () => {
    // The palette used to be dark, with `#a1a1aa` body text: 2.4:1 the moment a client forces the
    // card back to white, which is exactly what Outlook.com does.
    expect(html).toContain('color:#1e1e1e')
    expect(html).not.toContain('#a1a1aa')
    expect(html).not.toContain('#15151c')
  })

  it('gives the gradient rule a flat fallback, since Outlook drops background images', () => {
    expect(html).toContain('background-color:#75549c;background-image:linear-gradient(45deg')
  })

  it('identifies the company that sent it, in both parts of the message', async () => {
    // Transactional mail from a company has to say which company: the legal name, the taxpayer id
    // and the address are what let a recipient who does not recognise the message check it against
    // the website rather than reply and ask. The plain-text alternative carries them too, because
    // that is the part a client showing no HTML falls back to.
    const { text } = await magicLinkTemplate({ url: 'https://api.test/cb', applicationName: 'App', expiresInMinutes: 15 })

    for (const fact of [
      'DESARROLLO Y MANTENCION DE SERVICIOS INFORMATICOS FRANCISCO SOLIS MATURANA E.I.R.L.',
      'RUT 78.473.345-9',
      'Av. Irarr\u00e1zaval 2401, Oficina 607, \u00d1u\u00f1oa, Santiago, Chile',
      'https://franciscosolis.cl/contact',
    ]) {
      expect(html).toContain(fact)
      expect(text).toContain(fact)
    }
  })

  it('links the terms and the privacy policy at the documents the CMS publishes', () => {
    // Fragments, not paths: the website serves every legal document from one `/legal` route and
    // selects between them by the slug seeded in the CMS migration.
    expect(html).toContain('href="https://franciscosolis.cl/legal#terms-of-service"')
    expect(html).toContain('href="https://franciscosolis.cl/legal#privacy-policy"')
    expect(html).toContain('Terms of Service')
    expect(html).toContain('Privacy Policy')
  })

  it('no longer carries the marketing tagline the footer used to end on', () => {
    // It told a recipient nothing about who wrote to them, which is the only question a footer on
    // a transactional message is there to answer.
    expect(html).not.toContain('for businesses of every size')
  })

  it('keeps the decorative rule out of the plain-text part', async () => {
    // The rule is a non-breaking space in a table cell. Left alone it opens every plain-text
    // alternative with a run of blank lines.
    const { text } = await magicLinkTemplate({ url: 'https://api.test/cb', applicationName: 'App', expiresInMinutes: 15 })

    expect(text.startsWith('Sign in to App')).toBe(true)
  })
})

describe('invitationTemplate', () => {
  it('names the inviter when one is known', async () => {
    const template = await invitationTemplate({
      url: 'https://cms.franciscosolis.cl',
      applicationName: 'the CMS',
      invitedByName: 'Ada',
      expiresInDays: 7,
    })

    expect(template.subject).toBe('You have been invited to the CMS')
    expect(template.text).toContain('Ada invited you to the CMS.')
    expect(template.text).toContain('expires in 7 days')
  })

  it('falls back to an impersonal phrasing when the inviter is anonymous', async () => {
    const template = await invitationTemplate({
      url: 'https://cms.franciscosolis.cl',
      applicationName: 'the CMS',
      invitedByName: null,
      expiresInDays: 3,
    })

    expect(template.text).toContain('You have been invited to the CMS.')
    expect(template.text).not.toContain('invited you to')
  })

  it('warns that the invitation is bound to the address it was sent to', async () => {
    const template = await invitationTemplate({
      url: 'https://cms.franciscosolis.cl',
      applicationName: 'the CMS',
      invitedByName: null,
      expiresInDays: 7,
    })

    expect(template.text).toContain('tied to this email address')
  })
})

describe('accountAccessTemplate', () => {
  const details = {
    applicationName: 'franciscosolis.cl',
    providerName: 'Google',
    occurredAt: '17 Sept 2026, 14:32 UTC',
    device: 'Chrome on macOS',
    location: 'Santiago, Chile',
    ipAddress: '203.0.113.24',
  } as const

  it('leads with what happened, in the subject and the heading alike', async () => {
    const signIn = await accountAccessTemplate({ event: 'sign_in', ...details })
    const authorization = await accountAccessTemplate({ event: 'authorization', ...details })

    expect(signIn.subject).toBe('New sign-in to franciscosolis.cl')
    expect(signIn.text).toContain('New sign-in to franciscosolis.cl')
    expect(authorization.subject).toBe('franciscosolis.cl was authorized on your account')
    expect(authorization.text).toContain('from a browser that was already signed in')
  })

  it('carries every detail of the access into the plain-text part with its label', async () => {
    // The labels are the point: html-to-text renders a table as stranded cells, which is why these
    // are rows of text rather than one. "Where was this" has to survive in a text-only client.
    const { text } = await accountAccessTemplate({ event: 'sign_in', ...details })

    expect(text).toContain('When: 17 Sept 2026, 14:32 UTC')
    expect(text).toContain('Application: franciscosolis.cl')
    expect(text).toContain('Signed in with: Google')
    expect(text).toContain('Device: Chrome on macOS')
    expect(text).toContain('Location: Santiago, Chile')
    expect(text).toContain('IP address: 203.0.113.24')
  })

  it('renders a detail it does not have rather than dropping the row', async () => {
    // A missing line is invisible; "Unknown" is a fact the recipient can weigh.
    const { text } = await accountAccessTemplate({
      event: 'sign_in',
      ...details,
      device: null,
      location: null,
      ipAddress: null,
    })

    expect(text).toContain('Device: Unknown')
    expect(text).toContain('Location: Unknown')
    expect(text).toContain('IP address: Unknown')
  })

  it('tells the recipient what to do if it was not them', async () => {
    const { text } = await accountAccessTemplate({ event: 'authorization', ...details })

    expect(text).toContain('close every session you do not recognise')
  })

  it('embeds its styling inline, like every other body here', async () => {
    const { html } = await accountAccessTemplate({ event: 'sign_in', ...details })

    expect(html).not.toContain('<style')
    expect(html).toContain('style="')
  })

  it('neutralises markup arriving through an application name or a user agent', async () => {
    const { html } = await accountAccessTemplate({
      event: 'sign_in',
      ...details,
      applicationName: '<script>alert(1)</script>',
      device: '"><img src=x onerror=alert(1)>',
    })

    expect(html).not.toContain('<script>')
    expect(html).not.toContain('<img src=x')
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })
})

describe('HTML escaping', () => {
  it('neutralises markup coming from an application name', async () => {
    const template = await magicLinkTemplate({
      url: 'https://api.test/callback?token=abc',
      applicationName: '<script>alert(1)</script>',
      expiresInMinutes: 15,
    })

    expect(template.html).not.toContain('<script>')
    expect(template.html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;')
  })

  it('escapes an inviter name that would otherwise break out of the markup', async () => {
    const template = await invitationTemplate({
      url: 'https://client.test',
      applicationName: 'App',
      invitedByName: '"><img src=x onerror=alert(1)>',
      expiresInDays: 7,
    })

    // Not a bare `not.toContain('<img')`: the layout carries a legitimate one, the brand lockup.
    // What must not survive is the attacker's tag, so the angle brackets are what get asserted on —
    // `onerror=alert(1)` itself is expected to be present, inert, inside the escaped text.
    expect(template.html).not.toContain('<img src=x')
    expect(template.html).not.toContain('alert(1)>')
    expect(template.html).toContain('&quot;&gt;&lt;img src=x onerror=alert(1)&gt;')
  })

  it('escapes the ampersands inside the link itself', async () => {
    const template = await magicLinkTemplate({
      url: 'https://api.test/cb?token=abc&next=/x',
      applicationName: 'App',
      expiresInMinutes: 15,
    })

    expect(template.html).toContain('href="https://api.test/cb?token=abc&amp;next=/x"')
    // The plain-text part is not markup, so it keeps the URL usable as typed.
    expect(template.text).toContain('https://api.test/cb?token=abc&next=/x')
  })

  it('escapes an apostrophe rather than leaving it to break a single-quoted attribute', async () => {
    const template = await magicLinkTemplate({
      url: 'https://api.test/cb',
      applicationName: "Fran's site",
      expiresInMinutes: 15,
    })

    expect(template.html).toContain('Fran&#x27;s site')
    expect(template.html).not.toContain("Fran's site")
  })
})

describe('sendEmail', () => {
  it('sends from the pinned sender identity and returns the message id', async () => {
    const template = await magicLinkTemplate({
      url: 'https://api.test/cb',
      applicationName: 'App',
      expiresInMinutes: 15,
    })

    await expect(sendEmail(env, 'someone@example.test', template)).resolves.toBe('test-1')

    expect(mailbox.last()).toEqual({
      from: { email: env.MAIL_FROM_EMAIL, name: env.MAIL_FROM_NAME },
      to: ['someone@example.test'],
      subject: template.subject,
      html: template.html,
      text: template.text,
    })
  })

  it('always sends both an HTML and a plain-text part', async () => {
    await sendEmail(env, 'someone@example.test', await invitationTemplate({
      url: 'https://client.test',
      applicationName: 'App',
      invitedByName: null,
      expiresInDays: 7,
    }))

    expect(mailbox.last().html).toBeTruthy()
    expect(mailbox.last().text).toBeTruthy()
  })

  it('propagates a delivery failure instead of swallowing it', async () => {
    const original = env.EMAIL.send
    env.EMAIL.send = async () => {
      throw new Error('mailbox full')
    }

    await expect(
      sendEmail(
        env,
        'someone@example.test',
        await magicLinkTemplate({ url: 'https://a.test', applicationName: 'A', expiresInMinutes: 1 }),
      ),
    ).rejects.toThrow('mailbox full')

    env.EMAIL.send = original
  })
})
