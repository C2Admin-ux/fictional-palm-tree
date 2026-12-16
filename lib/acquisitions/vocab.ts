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
  // Transaction parties (0036)
  { value: 'buyer_attorney',   label: 'Our attorney' },
  { value: 'seller_attorney',  label: 'Seller attorney' },
  { value: 'lender_attorney',  label: 'Lender attorney' },
  { value: 'title',            label: 'Title' },
  { value: 'escrow',           label: 'Escrow' },
  { value: 'insurance',        label: 'Insurance broker' },
  { value: 'property_manager', label: 'Property manager' },
  { value: 'inspector',        label: 'Inspector or engineer' },
  { value: 'appraiser',        label: 'Appraiser' },
  { value: 'surveyor',         label: 'Surveyor' },
  { value: 'environmental',    label: 'Environmental' },
  { value: 'tax',              label: 'Tax or accounting' },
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

// ── Life cycle (0033) ────────────────────────────────────────
export const UW_KINDS = [
  { value: 'quick',  label: 'Quick screen' },
  { value: 'full',   label: 'Full model' },
  { value: 'ic',     label: 'IC case' },
  { value: 'broker', label: 'Broker pro forma' },
] as const
export type UwKind = typeof UW_KINDS[number]['value']

export const IC_DECISIONS = [
  { value: 'approved',                 label: 'Approved' },
  { value: 'approved_with_conditions', label: 'Approved with conditions' },
  { value: 'revise',                   label: 'Revise and come back' },
  { value: 'declined',                 label: 'Declined' },
] as const
export type IcDecision = typeof IC_DECISIONS[number]['value']

export const LOAN_TYPES = [
  { value: 'agency',       label: 'Agency' },
  { value: 'bank',         label: 'Bank' },
  { value: 'credit_union', label: 'Credit union' },
  { value: 'life_co',      label: 'Life company' },
  { value: 'debt_fund',    label: 'Debt fund' },
  { value: 'bridge',       label: 'Bridge' },
  { value: 'seller',       label: 'Seller financing' },
  { value: 'other',        label: 'Other' },
] as const
export type LoanType = typeof LOAN_TYPES[number]['value']

export const LOAN_STATUSES = [
  { value: 'indicative', label: 'Indicative' },
  { value: 'term_sheet', label: 'Term sheet' },
  { value: 'selected',   label: 'Selected' },
  { value: 'declined',   label: 'Declined' },
] as const
export type LoanStatus = typeof LOAN_STATUSES[number]['value']

export const CHECKLIST_CATEGORIES = [
  { value: 'legal',     label: 'Contract and legal' },
  { value: 'dd',        label: 'Due diligence' },
  { value: 'financing', label: 'Financing' },
  { value: 'equity',    label: 'Equity' },
  { value: 'closing',   label: 'Closing' },
  { value: 'handoff',   label: 'Hand-off to asset management' },
  { value: 'other',     label: 'Other' },
] as const
export type ChecklistCategory = typeof CHECKLIST_CATEGORIES[number]['value']

/** Key dates on a deal, in the order they usually fall. */
export const KEY_DATES = [
  { key: 'psa_date',           label: 'PSA signed' },
  { key: 'dd_end_date',        label: 'Due diligence ends' },
  { key: 'hard_date',          label: 'Earnest money hard' },
  { key: 'financing_deadline', label: 'Financing contingency' },
  { key: 'closing_date',       label: 'Closing' },
] as const
export type KeyDateField = typeof KEY_DATES[number]['key']

// ── Deal room (0034) ─────────────────────────────────────────

export const DOC_TYPES = [
  { value: 'om',                  label: 'Offering memorandum' },
  { value: 'rent_roll',           label: 'Rent roll' },
  { value: 't12',                 label: 'T12' },
  { value: 'financials',          label: 'Other financials' },
  { value: 'loi',                 label: 'LOI' },
  { value: 'psa',                 label: 'PSA' },
  { value: 'amendment',           label: 'PSA amendment' },
  { value: 'appraisal',           label: 'Appraisal' },
  { value: 'pca',                 label: 'Property condition report' },
  { value: 'environmental',       label: 'Environmental (Phase I)' },
  { value: 'title',               label: 'Title' },
  { value: 'survey',              label: 'Survey' },
  { value: 'insurance',           label: 'Insurance quote' },
  { value: 'loan',                label: 'Loan documents' },
  { value: 'operating_agreement', label: 'Operating agreement' },
  { value: 'ic_memo',             label: 'IC memo' },
  { value: 'photos',              label: 'Photos' },
  { value: 'other',               label: 'Other' },
] as const
export type DocType = typeof DOC_TYPES[number]['value']

// The five every deal needs before IC; shown as chips on the deal.
export const CORE_DOCS: { value: DocType; short: string }[] = [
  { value: 'om', short: 'OM' },
  { value: 'rent_roll', short: 'Rent roll' },
  { value: 't12', short: 'T12' },
  { value: 'loi', short: 'LOI' },
  { value: 'psa', short: 'PSA' },
]

export const DOC_STATUSES = [
  { value: 'requested', label: 'Requested' },
  { value: 'received',  label: 'Received' },
  { value: 'reviewed',  label: 'Reviewed' },
] as const
export type DocStatus = typeof DOC_STATUSES[number]['value']


// ── Path to close (0036) ─────────────────────────────────────
export const SOP_PHASES = [
  { value: 'pre_psa',      label: 'LOI to PSA',               hint: 'Accepted LOI through signed contract' },
  { value: 'dd_physical',  label: 'Diligence: physical',      hint: 'Inspections, reports, unit walks' },
  { value: 'dd_financial', label: 'Diligence: financial and legal', hint: 'Title, financials, leases, contracts, debt' },
  { value: 'closing',      label: 'Closing',                  hint: 'Loan, equity, insurance, settlement' },
  { value: 'post_close',   label: 'Takeover',                 hint: 'First 30 days under our ownership' },
] as const
export type SopPhase = typeof SOP_PHASES[number]['value']

export const TASK_STATUSES = [
  { value: 'open',        label: 'Not started' },
  { value: 'in_progress', label: 'In progress' },
  { value: 'blocked',     label: 'Blocked' },
  { value: 'done',        label: 'Done' },
  { value: 'na',          label: 'Not needed' },
] as const
export type TaskStatus = typeof TASK_STATUSES[number]['value']

export const REQUEST_GROUPS = [
  { value: 'title_legal', label: 'Title, survey and legal' },
  { value: 'operations',  label: 'Operations and management' },
  { value: 'physical',    label: 'Physical' },
  { value: 'general',     label: 'General' },
] as const
export type RequestGroup = typeof REQUEST_GROUPS[number]['value']

export const REQUEST_STATUSES = [
  { value: 'open',      label: 'Not asked' },
  { value: 'requested', label: 'Requested' },
  { value: 'partial',   label: 'Partial' },
  { value: 'received',  label: 'Received' },
  { value: 'na',        label: 'Not applicable' },
] as const
export type RequestStatus = typeof REQUEST_STATUSES[number]['value']

export const QUESTION_KINDS = [
  { value: 'broker', label: 'Ask the broker' },
  { value: 'onsite', label: 'Confirm on site' },
  { value: 'seller', label: 'Ask the seller' },
  { value: 'lender', label: 'Ask the lender' },
  { value: 'other',  label: 'Other' },
] as const
export const QUESTION_STATUSES = [
  { value: 'open',     label: 'Open' },
  { value: 'asked',    label: 'Asked' },
  { value: 'answered', label: 'Answered' },
  { value: 'verified', label: 'Verified' },
  { value: 'dropped',  label: 'Dropped' },
] as const
export const IMPACTS = [
  { value: 'high',   label: 'High' },
  { value: 'medium', label: 'Medium' },
  { value: 'low',    label: 'Low' },
] as const

export const COST_CATEGORIES = [
  { value: 'third_party', label: 'Third-party report' },
  { value: 'legal',       label: 'Legal' },
  { value: 'lender',      label: 'Lender fees' },
  { value: 'travel',      label: 'Travel' },
  { value: 'deposit_fee', label: 'Deposit or escrow fee' },
  { value: 'other',       label: 'Other' },
] as const

// ── Reach-out cadence (0036) ─────────────────────────────────
/** Days between touches when a contact has no cadence of its own. */
export const FALLBACK_CADENCE: Record<string, number> = { broker: 30, investor: 60, equity_partner: 45, lender: 90 }
export const CADENCE_TYPES = ['broker', 'investor', 'equity_partner', 'lender'] as const
