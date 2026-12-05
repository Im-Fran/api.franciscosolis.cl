/** @jsxImportSource react */
import { Text } from 'react-email'
import { DetailRows } from '../components/detail-rows'
import { EmailLayout } from '../components/email-layout'
import { renderEmail, type RenderedEmail } from '../render'
import { theme } from '../theme'

/** Which of the two public forms the message came from. */
type ContactMessageKind = 'contact' | 'support'

type ContactMessageEmailProps = {
  kind: ContactMessageKind
  /** What the visitor typed. All of it is free text from outside, and every field is escaped. */
  name: string
  email: string
  subject: string
  message: string
  /** The product a support request was opened from, when it was opened from a product page. */
  product: string | null
  /** Already formatted for a reader; the sending Worker owns the formatting. */
  receivedAt: string
  brandName?: string
}

const heading: Record<ContactMessageKind, string> = {
  contact: 'New message from the contact form',
  support: 'New support request',
}

/**
 * The subject line the inbox sees. Prefixed so a Google Group or a filter can tell the two forms
 * apart without opening the message, and so a visitor cannot make one look like the other.
 */
const contactMessageSubject = (kind: ContactMessageKind, subject: string) =>
  `[${kind === 'support' ? 'Support' : 'Contact'}] ${subject}`

/**
 * A message somebody wrote in one of the website's forms, addressed to the owner of the inbox.
 *
 * This is mail *to us*, not from us, so there is no action to take and no unsubscribe: the Worker
 * sets `replyTo` to the visitor, and answering is just replying. The visitor's text is rendered as
 * React children — escaped — with its line breaks kept, because a message that arrives as one
 * unbroken paragraph is a message nobody wants to answer.
 */
const ContactMessageEmail = ({
  kind,
  name,
  email,
  subject,
  message,
  product,
  receivedAt,
  brandName,
}: ContactMessageEmailProps) => (
  <EmailLayout preview={`${name}: ${subject}`} heading={heading[kind]} brandName={brandName}>
    <DetailRows
      rows={[
        { label: 'From', value: name },
        { label: 'Email', value: email },
        { label: 'Subject', value: subject },
        ...(product ? [{ label: 'Product', value: product }] : []),
        { label: 'Received', value: receivedAt },
      ]}
    />
    <Text
      style={{
        margin: '0 0 24px',
        fontSize: '16px',
        lineHeight: '1.65',
        color: theme.colors.body,
        whiteSpace: 'pre-wrap',
      }}
    >
      {message}
    </Text>
    <Text style={{ margin: '0 0 24px', fontSize: '13px', lineHeight: '1.6', color: theme.colors.muted }}>
      Reply to this email to answer {name} directly.
    </Text>
  </EmailLayout>
)

ContactMessageEmail.PreviewProps = {
  kind: 'support',
  name: 'Ada Lovelace',
  email: 'ada@example.com',
  subject: 'The installer will not start',
  message: 'Hi,\n\nI bought Simple Backups yesterday and the installer closes right after opening.\n\nThanks!',
  product: 'Simple Backups',
  receivedAt: '5 December 2026, 14:32 (America/Santiago)',
  brandName: 'FranciscoSolis',
} satisfies ContactMessageEmailProps

const renderContactMessageEmail = (props: ContactMessageEmailProps): Promise<RenderedEmail> =>
  renderEmail(contactMessageSubject(props.kind, props.subject), <ContactMessageEmail {...props} />)

export { ContactMessageEmail, contactMessageSubject, renderContactMessageEmail }
export type { ContactMessageEmailProps, ContactMessageKind }
export default ContactMessageEmail
