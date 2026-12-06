/**
 * Every email this monorepo sends is built here.
 *
 * A Worker imports a `render*Email` function, gets back `{ subject, html, text }` and hands that
 * to its Cloudflare Email Sending binding. It never assembles markup itself — that is the whole
 * point of the package: the templates live in one place, look the same, and are previewable
 * (`pnpm --filter @franciscosolis/emails run preview`) without deploying anything.
 *
 * The package ships TypeScript source, not a build. Wrangler already bundles each Worker with
 * esbuild, so a build step here would only add a stale artifact to keep in sync.
 */
export {
  ADDRESS_LINE,
  company,
  CONTACT_URL,
  LEGAL_NAME,
  PRIVACY_URL,
  RUT,
  TERMS_URL,
  TRADE_NAME,
  WEBSITE,
  WEBSITE_LABEL,
} from './company'
export { ActionLink } from './components/action-link'
export type { ActionLinkProps } from './components/action-link'
export { DetailRows } from './components/detail-rows'
export type { DetailRow, DetailRowsProps } from './components/detail-rows'
export { EmailLayout } from './components/email-layout'
export type { EmailLayoutProps } from './components/email-layout'
export { Paragraph } from './components/paragraph'
export type { ParagraphProps } from './components/paragraph'
export { EMAIL_LOCALES, resolveEmailLocale } from './locale'
export type { EmailLocale } from './locale'
export { formatDuration } from './duration'
export { formatMoney } from './money'
export { renderEmail } from './render'
export type { RenderedEmail } from './render'
export { AccountAccessEmail, accountAccessSubject, renderAccountAccessEmail } from './templates/account-access'
export type { AccountAccessEmailProps, AccountAccessEvent } from './templates/account-access'
export { ContactMessageEmail, contactMessageSubject, renderContactMessageEmail } from './templates/contact-message'
export type { ContactMessageEmailProps, ContactMessageKind } from './templates/contact-message'
export { ContentEmail, renderContentEmail } from './templates/content'
export type { ContentEmailProps } from './templates/content'
export { ContractNoticeEmail, renderContractNoticeEmail } from './templates/contract-notice'
export type { ContractNoticeEmailProps } from './templates/contract-notice'
export { InvitationEmail, renderInvitationEmail } from './templates/invitation'
export type { InvitationEmailProps } from './templates/invitation'
export { MagicLinkEmail, renderMagicLinkEmail } from './templates/magic-link'
export type { MagicLinkEmailProps } from './templates/magic-link'
export { MaintenanceNoticeEmail, renderMaintenanceNoticeEmail } from './templates/maintenance-notice'
export type { MaintenanceNoticeEmailProps, MaintenanceNoticeStage } from './templates/maintenance-notice'
export { MaintenanceRequestEmail, renderMaintenanceRequestEmail } from './templates/maintenance-request'
export type { MaintenanceRequestEmailProps } from './templates/maintenance-request'
export { NotificationEmail, renderNotificationEmail } from './templates/notification'
export type { NotificationEmailProps } from './templates/notification'
export {
  NotificationDigestEmail,
  notificationDigestSubject,
  renderNotificationDigestEmail,
} from './templates/notification-digest'
export type { DigestItem, DigestPeriod, NotificationDigestEmailProps } from './templates/notification-digest'
export { renderSaleReceiptEmail, SaleReceiptEmail } from './templates/sale-receipt'
export type { SaleReceiptEmailProps, SaleSource } from './templates/sale-receipt'
export { renderSaleRefundEmail, SaleRefundEmail } from './templates/sale-refund'
export type { RefundReason, SaleRefundEmailProps } from './templates/sale-refund'
export { palette, theme } from './theme'
