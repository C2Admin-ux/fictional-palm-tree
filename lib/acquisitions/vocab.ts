// Acquisitions vocabulary — the one place stage, source, pass-reason,
// activity and relationship values get their labels. The CHECK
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

export function labelOf<T extends { value: string; label: string }>(list: readonly T[], v: string | null | undefined): string {
  return list.find(o => o.value === v)?.label ?? (v ?? '—')
}
