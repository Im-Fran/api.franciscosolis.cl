import { renderContactMessageEmail } from '@franciscosolis/emails'
import type { ContactMessageKind } from '@franciscosolis/emails'
import type { Database } from '@/db/client'
import type { Env } from '@/env'
import { resolveSender, sendEmail } from '@/services/email'

/** The `sent_by` value the audit log records for mail that no editor sent. */
const SENT_BY: Record<ContactMessageKind, string> = {
  contact: 'public:contact-form',
  support: 'public:support-form',
}

type InboxMessage = {
  kind: ContactMessageKind
  name: string
  email: string
  subject: string
  message: string
  product: string | null
}

/** Where each form delivers. Read from vars so the address is configuration, not source. */
const inboxFor = (env: Env, kind: ContactMessageKind): string =>
  kind === 'support' ? env.SUPPORT_INBOX_EMAIL : env.CONTACT_INBOX_EMAIL

/** The moment of receipt, in the owner's time zone, for a human reading the message. */
const formatReceivedAt = (now: Date) =>
  new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'America/Santiago',
  }).format(now)

/**
 * Delivers a form submission to the right inbox and reports whether it went out.
 *
 * Goes through `sendEmail`, so every submission leaves a row in `email_messages` whether it was
 * delivered or not — "somebody wrote and nothing arrived" is a question the log can answer. The
 * visitor's address travels as `replyTo` only: it is never the sender, because Cloudflare accepts
 * only the addresses listed in `wrangler.jsonc` and because a message *from* a stranger's address
 * would be exactly what SPF and DMARC exist to refuse.
 *
 * Returns `false` for a failed send rather than throwing, so the route can tell the visitor to try
 * again instead of answering 500 for something that is not a bug.
 */
const deliverInboxMessage = async (db: Database, env: Env, input: InboxMessage, now = new Date()): Promise<boolean> => {
  const rendered = await renderContactMessageEmail({
    ...input,
    receivedAt: formatReceivedAt(now),
    brandName: env.MAIL_FROM_NAME,
  })

  const record = await sendEmail(db, env, {
    to: [inboxFor(env, input.kind)],
    from: resolveSender(env),
    subject: rendered.subject,
    html: rendered.html,
    text: rendered.text,
    replyTo: input.email,
    templateSlug: null,
    sentBy: SENT_BY[input.kind],
  })

  return record.status === 'sent'
}

export { deliverInboxMessage, inboxFor }
export type { InboxMessage }
