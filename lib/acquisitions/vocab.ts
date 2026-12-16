// Acquisitions vocabulary — the one place stage, source, pass-reason,
// activity, contact and relationship values get their labels. The CHECK
// constraints in supabase/migrations/0031_acquisitions.sql must list
// the same values.

export const DEAL_STAGES = [
  { key: 'new',            label: 'New',            hint: 'Sourced, not yet looked at' },
  { key: 'screening',      label: 'Screening',      hint: 'OM requested or in review' },
  { key: 'underwriting',   label: 'Underwriting',   hint: 'Model in progress' },
  { key: 'offer',          label: 'Offer',          hint: 'LOI out or bidding' },
  { key: 'under_contract', label: 'Under contract', hint: 'PSA signed, due diligence' },
  { key: 'closed',         label: 'Closed',         hint: 'Acquired' },
] as const

export const DEAL_EXITS = [
  { key: 'passed', label: 'Passed', hint: 'We walked' },
  { key: 'lost',   label: 'Lost',   hint: 'Outbid or pulled' },
] as const

export type DealStage = typeof DEAL_STAGES[number]['key'] | typeof DEAL_EXITS[number]['key']

export const STAGE_LABEL: Record<DealStage, string> = Object.fromEntries(
  [...DEAL_STAGES, ...DEAL_EXITS].map(s => [s.key, s.label]),
) as Record<DealStage, string>

// Stages that count as "live" (board columns, sidebar list).
export const LIVE_STAGES: DealStage[] = ['new', 'screening', 'underwriting', 'offer', 'under_contract']

export const DEAL_SOURCES = [
  { value: 'broker_listing', label: 'Broker listing' },
  { value: 'off_market',     label: 'Off-market' },
  { value: 'digest',         label: 'Listing digest' },
  { value: 'hud_list',       label: 'HUD target list' },
  { value: 'inbound',        label: 'Inbound' },
  { value: 'referral',       label: 'Referral' },
  { value: 'other',          label: 'Other' },
] as const
export type DealSource = typeof DEAL_SOURCES[number]['value']

export const PASS_REASONS = [
  { value: 'price',       label: 'Price' },
  { value: 'market',      label: 'Market or location' },
  { value: 'size',        label: 'Size' },
  { value: 'condition',   label: 'Condition or capex' },
  { value: 'financials',  label: 'Financials' },
  { value: 'competition', label: 'Outbid or competition' },
  { value: 'timing',      label: 'Timing' },
  { value: 'seller',      label: 'Seller' },
  { value: 'structure',   label: 'Deal structure or debt' },
  { value: 'other',       label: 'Other' },
] as const
export type PassReason = typeof PASS_REASONS[number]['value']

export const ACTIVITY_KINDS = [
  { value: 'email',       label: 'Email' },
  { value: 'call',        label: 'Call' },
  { value: 'meeting',     label: 'Meeting' },
  { value: 'tour',        label: 'Tour' },
  { value: 'text',        label: 'Text' },
  { value: 'note',        label: 'Note' },
  { value: 'om_received', label: 'OM received' },
  { value: 'loi_sent',    label: 'LOI sent' },
] as const
export type ActivityKind = typeof ACTIVITY_KINDS[number]['value']

export const RELATIONSHIPS = [
  { value: 'new',    label: 'New' },
  { value: 'warm',   label: 'Warm' },
  { value: 'active', label: 'Active' },
  { value: 'cold',   label: 'Cold' },
] as const
export type Relationship = typeof RELATIONSHIPS[number]['value']

export const OFFER_STATUSES = [
  { value: 'draft',     label: 'Draft' },
  { value: 'sent',      label: 'Sent' },
  { value: 'countered', label: 'Countered' },
  { value: 'accepted',  label: 'Accepted' },
  { value: 'rejected',  label: 'Rejected' },
  { value: 'withdrawn', label: 'Withdrawn' },
] as const
export type OfferStatus = typeof OFFER_STATUSES[number]['value']

export type BuyBoxFit = 'fit' | 'near' | 'miss' | 'unknown'
export const FIT_LABEL: Record<BuyBoxFit, string> = {
  fit: 'Fits buy box', near: 'Near buy box', miss: 'Outside buy box', unknown: 'Not screened',
}
export const FIT_CLASS: Record<BuyBoxFit, string> = {
  fit: 'border-green-300 text-green-700',
  near: 'border-amber-300 text-amber-700',
  miss: 'border-slate-200 text-slate-500',
  unknown: 'border-slate-200 text-slate-400',
}

// ── CRM ──────────────────────────────────────────────────────

export const CONTACT_TYPES = [
  { value: 'broker',         label: 'Broker' },
  { value: 'investor',       label: 'Investor' },
  { value: 'equity_partner', label: 'Equity partner' },
  { value: 'lender',         label: 'Lender' },
  { value: 'seller',         label: 'Seller' },
  { value: 'attorney',       label: 'Attorney' },
  { value: 'vendor',         label: 'Vendor' },
  { value: 'other',          label: 'Other' },
] as const
export type ContactType = typeof CONTACT_TYPES[number]['value']

/** Contact types the viewer role can't see (enforced in RLS, migration 0031). */
export const CAPITAL_TYPES: ContactType[] = ['investor', 'equity_partner']

export const ORG_KINDS = [
  { value: 'brokerage',        label: 'Brokerage' },
  { value: 'investment_firm',  label: 'Investment firm' },
  { value: 'family_office',    label: 'Family office' },
  { value: 'institution',      label: 'Institution' },
  { value: 'lender',           label: 'Lender' },
  { value: 'law_firm',         label: 'Law firm' },
  { value: 'property_manager', label: 'Property manager' },
  { value: 'other',            label: 'Other' },
] as const
export type OrgKind = typeof ORG_KINDS[number]['value']

export const DEAL_CONTACT_ROLES = [
  { value: 'listing_broker', label: 'Listing broker' },
  { value: 'buyer_broker',   label: 'Buyer broker' },
  { value: 'seller',         label: 'Seller' },
  { value: 'equity_partner', label: 'Equity partner' },
  { value: 'investor',       label: 'Investor' },
  { value: 'lender',         label: 'Lender' },
  { value: 'attorney',       label: 'Attorney' },
  { value: 'other',          label: 'Other' },
] as const
export type DealContactRole = typeof DEAL_CONTACT_ROLES[number]['value']

export const COMMITMENT_STATUSES = [
  { value: 'interested',   label: 'Interested' },
  { value: 'soft_circled', label: 'Soft-circled' },
  { value: 'committed',    label: 'Committed' },
  { value: 'funded',       label: 'Funded' },
  { value: 'declined',     label: 'Declined' },
] as const
export type CommitmentStatus = typeof COMMITMENT_STATUSES[number]['value']

/** The role a contact most likely plays on a deal, from their types. */
export function defaultRoleFor(types: readonly string[]): DealContactRole {
  if (types.includes('equity_partner')) return 'equity_partner'
  if (types.includes('investor')) return 'investor'
  if (types.includes('lender')) return 'lender'
  if (types.includes('broker')) return 'buyer_broker'
  if (types.includes('seller')) return 'seller'
  if (types.includes('attorney')) return 'attorney'
  return 'other'
}

export function labelOf<T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined): string {
  return list.find(o => o.value === v)?.label ?? (v ?? '—')
}
