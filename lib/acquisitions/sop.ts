// The acquisition workflow (SOP): what happens between an accepted LOI
// and the first month of ownership. First pass, Dec 2026, drawn from:
//   * the C2 Acquisition DD Master Checklist (Kagan / Adaptive, Beyond
//     Multifamily and the Fox Hill file, with C2's Colorado additions),
//   * how Brix and Bank Lofts actually ran (DD requests through the
//     broker, a tracked chase list, radon, unit walks on a form, lease
//     file audit, Energize Denver, a base-case model refined with
//     diligence findings),
//   * common practice for agency-financed value-add multifamily.
//
// Started on a deal with one click once the LOI is accepted. Tasks are
// added by template_key, so starting it twice adds nothing, and edits
// or deletions on a deal stick. Due dates count from the deal's key
// dates; 'start' means the day the workflow was started. Refine the
// lists here as deals teach us something.

import type { KeyDateField, SopPhase, ChecklistCategory, RequestGroup } from './vocab'
import type { DealContactRole } from '@/lib/supabase/types'

export type SopDue = { from: KeyDateField | 'start'; days: number }

export type SopTask = {
  key: string
  phase: SopPhase
  section: string
  category: ChecklistCategory
  title: string
  due?: SopDue
  /** Needs a contractor, engineer or consultant on site. */
  vendor?: boolean
  /** The deal contact who usually owns it; assigned when the deal has one. */
  role?: DealContactRole
}

const T = (
  key: string, phase: SopPhase, section: string, category: ChecklistCategory, title: string,
  due?: SopDue, extra?: { vendor?: boolean; role?: DealContactRole },
): SopTask => ({ key: `sop.${key}`, phase, section, category, title, due, ...extra })

const start = (days: number): SopDue => ({ from: 'start', days })
const psa = (days: number): SopDue => ({ from: 'psa_date', days })
const dd = (days: number): SopDue => ({ from: 'dd_end_date', days })
const fin = (days: number): SopDue => ({ from: 'financing_deadline', days })
const close = (days: number): SopDue => ({ from: 'closing_date', days })

export const SOP_TASKS: SopTask[] = [
  // ── LOI to PSA ──────────────────────────────────────────────
  T('start', 'pre_psa', 'Kick-off', 'legal', 'LOI countersigned and saved to the deal room', start(0)),
  T('kickoff_call', 'pre_psa', 'Kick-off', 'other', 'Kick-off call with the listing broker: process, seller’s counsel, title, access', start(2), { role: 'listing_broker' }),
  T('team', 'pre_psa', 'Kick-off', 'other', 'Transaction contacts filled in: attorneys, title, escrow, lender, insurance, property manager', start(3)),
  T('calendar', 'pre_psa', 'Kick-off', 'other', 'Key dates, deposit hard dates and extension rights on everyone’s calendar', start(3)),
  T('requests_sent', 'pre_psa', 'Kick-off', 'dd', 'Seller document request list sent through the broker; deadline logged', start(2), { role: 'listing_broker' }),
  T('psa_draft', 'pre_psa', 'Contract', 'legal', 'PSA draft received from seller’s counsel', start(5), { role: 'seller_attorney' }),
  T('psa_review', 'pre_psa', 'Contract', 'legal', 'PSA reviewed by our counsel; DD period, extension, deposit and default terms match the LOI', start(9), { role: 'buyer_attorney' }),
  T('psa_signed', 'pre_psa', 'Contract', 'legal', 'PSA fully executed', start(14)),
  T('escrow', 'pre_psa', 'Contract', 'legal', 'Escrow opened and instructions signed', psa(1), { role: 'escrow' }),
  T('em_wire', 'pre_psa', 'Contract', 'legal', 'Earnest money wired; wire instructions confirmed by phone with title', psa(3), { role: 'title' }),
  T('access', 'pre_psa', 'Contract', 'dd', 'Access agreement for unit walks, inspections and third-party reports', psa(2)),
  T('vendors', 'pre_psa', 'Contract', 'dd', 'Third-party reports scoped and booked so they land inside the DD window', psa(3)),
  T('lender_kickoff', 'pre_psa', 'Debt', 'financing', 'Lender selected or shortlisted; application and deposit', psa(5), { role: 'lender' }),
  T('equity_kickoff', 'pre_psa', 'Equity', 'equity', 'Equity partners told the deal is under contract; timeline shared', psa(5)),

  // ── Diligence: physical ─────────────────────────────────────
  T('pca', 'dd_physical', 'Third-party reports', 'dd', 'Property condition report (lender PCA; equity PCA if needed)', dd(-10), { vendor: true, role: 'inspector' }),
  T('phase1', 'dd_physical', 'Third-party reports', 'dd', 'Phase I environmental report', dd(-10), { vendor: true, role: 'environmental' }),
  T('radon', 'dd_physical', 'Third-party reports', 'dd', 'Radon testing (Colorado), and asbestos or lead sampling if pre-1980', dd(-10), { vendor: true }),
  T('zoning', 'dd_physical', 'Third-party reports', 'legal', 'Zoning report or letter; use is conforming', dd(-7), { vendor: true }),
  T('roof', 'dd_physical', 'Inspections', 'dd', 'Roof inspection: age, remaining life, hail claim history, insurability', dd(-10), { vendor: true }),
  T('sewer', 'dd_physical', 'Inspections', 'dd', 'Sewer scope of main lines', dd(-10), { vendor: true }),
  T('mechanical', 'dd_physical', 'Inspections', 'dd', 'HVAC, boilers and water heaters: age, condition, service records', dd(-10), { vendor: true }),
  T('structural', 'dd_physical', 'Inspections', 'dd', 'Structural look at decks, stairs, balconies and foundations', dd(-10), { vendor: true }),
  T('site', 'dd_physical', 'Inspections', 'dd', 'Paving, drainage, lighting, fencing and parking count against the rent roll', dd(-8)),
  T('fire_life', 'dd_physical', 'Inspections', 'dd', 'Fire and life safety: last inspection and open deficiencies', dd(-8)),
  T('unit_walks', 'dd_physical', 'Unit walks', 'dd', 'Walk every unit on the inspection form; photos saved', dd(-10)),
  T('walk_findings', 'dd_physical', 'Unit walks', 'dd', 'Unit walk findings tallied: down units, interiors scope, life-safety items', dd(-7)),
  T('capex_bids', 'dd_physical', 'Scope and budget', 'dd', 'Capital plan priced: roof, paving, mechanical and interiors bids', dd(-5), { vendor: true }),
  T('energy', 'dd_physical', 'Scope and budget', 'dd', 'Energy benchmarking and building performance rules (Energize Denver or local) checked', dd(-7)),

  // ── Diligence: financial and legal ──────────────────────────
  T('docs_in', 'dd_financial', 'Seller documents', 'dd', 'Seller deliverables received; open requests chased', psa(5), { role: 'listing_broker' }),
  T('rent_roll_tieout', 'dd_financial', 'Financials', 'dd', 'Rent roll tied to the general ledger and bank deposits', dd(-10)),
  T('t12_review', 'dd_financial', 'Financials', 'dd', 'T12 and three years of operating statements reviewed line by line', dd(-10)),
  T('lease_audit', 'dd_financial', 'Leases', 'dd', 'Lease file audit against the rent roll: rents, deposits, concessions, signatures', dd(-7), { vendor: true }),
  T('delinquency', 'dd_financial', 'Leases', 'dd', 'Delinquency, evictions and receivables aged 90 days reviewed', dd(-7)),
  T('market_rents', 'dd_financial', 'Leases', 'dd', 'Rent comps shopped directly; loss to lease confirmed', dd(-7)),
  T('compliance', 'dd_financial', 'Leases', 'legal', 'Affordability covenants, LURA, Section 8 contracts and rental licensing checked', dd(-7)),
  T('contracts', 'dd_financial', 'Contracts', 'dd', 'Service contracts reviewed; keep or terminate list sent', dd(-3)),
  T('utilities', 'dd_financial', 'Contracts', 'dd', 'Three years of utility bills; RUBS setup and billing transfer planned', dd(-5)),
  T('staffing', 'dd_financial', 'Contracts', 'dd', 'Staffing roster and pay; who stays', dd(-5)),
  T('title_commitment', 'dd_financial', 'Title and survey', 'legal', 'Title commitment and every exception document reviewed', dd(-10), { role: 'title' }),
  T('survey', 'dd_financial', 'Title and survey', 'legal', 'ALTA survey ordered and reviewed', dd(-7), { vendor: true, role: 'surveyor' }),
  T('title_objections', 'dd_financial', 'Title and survey', 'legal', 'Title and survey objections sent', dd(-3), { role: 'buyer_attorney' }),
  T('taxes', 'dd_financial', 'Taxes and insurance', 'dd', 'Property tax reassessment after sale estimated and in the model', dd(-7), { role: 'tax' }),
  T('insurance_quote', 'dd_financial', 'Taxes and insurance', 'dd', 'Insurance quote, loss runs and hail deductible structure', dd(-5), { role: 'insurance' }),
  T('pm_plan', 'dd_financial', 'Business plan', 'dd', 'Property manager proposal, year 1 budget and takeover plan', dd(-5), { role: 'property_manager' }),
  T('final_uw', 'dd_financial', 'Business plan', 'dd', 'Underwriting updated with every diligence finding; reviewed version saved', dd(-3)),
  T('retrade', 'dd_financial', 'Business plan', 'dd', 'Credits or price change asked for, if findings justify it', dd(-2), { role: 'listing_broker' }),
  T('ic_final', 'dd_financial', 'Business plan', 'other', 'Final investment committee: go or no-go before deposits go hard', dd(-1)),
  T('contingency_signoff', 'dd_financial', 'Business plan', 'dd', 'Every diligence line read and initialed before removing contingencies', dd(-1)),

  // ── Closing ─────────────────────────────────────────────────
  T('entity', 'closing', 'Entity and equity', 'legal', 'Acquisition entity formed: LLC, EIN, bank account', dd(0)),
  T('op_agreement', 'closing', 'Entity and equity', 'equity', 'Operating agreement and offering documents out to investors', dd(0)),
  T('equity_committed', 'closing', 'Entity and equity', 'equity', 'Equity fully committed', { from: 'hard_date', days: -1 }),
  T('equity_funded', 'closing', 'Entity and equity', 'equity', 'Equity funded', close(-5)),
  T('appraisal', 'closing', 'Loan', 'financing', 'Appraisal ordered and received', psa(21), { vendor: true, role: 'appraiser' }),
  T('commitment', 'closing', 'Loan', 'financing', 'Loan commitment', fin(0), { role: 'lender' }),
  T('rate_lock', 'closing', 'Loan', 'financing', 'Rate locked', close(-15), { role: 'lender' }),
  T('loan_docs', 'closing', 'Loan', 'financing', 'Loan documents reviewed by our counsel', close(-5), { role: 'lender_attorney' }),
  T('estoppels', 'closing', 'Settlement', 'closing', 'Estoppels or tenant certifications, if the lender or PSA requires', close(-10)),
  T('insurance_bound', 'closing', 'Settlement', 'closing', 'Insurance bound; lender named as mortgagee', close(-3), { role: 'insurance' }),
  T('settlement', 'closing', 'Settlement', 'closing', 'Settlement statement checked: prorations, deposits, credits, rent collected', close(-2), { role: 'escrow' }),
  T('wire', 'closing', 'Settlement', 'closing', 'Closing wire instructions confirmed by phone with title', close(-2), { role: 'title' }),
  T('walkthrough', 'closing', 'Settlement', 'closing', 'Final walk-through', close(-1)),
  T('closed', 'closing', 'Settlement', 'closing', 'Closed and funded; closing set saved to the deal room', close(0)),

  // ── Takeover ────────────────────────────────────────────────
  T('pm_onboard', 'post_close', 'Takeover', 'handoff', 'Property manager takeover: bank accounts, software, keys, vendor notices', close(0), { role: 'property_manager' }),
  T('resident_letter', 'post_close', 'Takeover', 'handoff', 'Resident notice of new ownership and where to pay rent', close(1)),
  T('utilities_transfer', 'post_close', 'Takeover', 'handoff', 'Utilities, service contracts and deposits moved to the new owner', close(3)),
  T('rubs', 'post_close', 'Takeover', 'handoff', 'RUBS billing live, with resident notice', close(30)),
  T('day30', 'post_close', 'Takeover', 'handoff', 'First 30-day plan: down units, life-safety items, quick-win capex', close(30)),
  T('handoff', 'post_close', 'Takeover', 'handoff', 'Hand off to asset management in C2Admin', close(1)),
  T('post_mortem', 'post_close', 'Takeover', 'other', 'What surprised us on this deal, added to this workflow', close(45)),
]

// ── Seller document request list: Exhibit A of the C2 LOI ────
export type SopRequest = { key: string; grp: RequestGroup; item: string }
const R = (key: string, grp: RequestGroup, item: string): SopRequest => ({ key: `req.${key}`, grp, item })

export const SOP_REQUESTS: SopRequest[] = [
  R('alta_title', 'title_legal', 'ALTA survey and title commitment with all exception documents, covenants and easements'),
  R('lease_files', 'title_legal', 'Access to tenant lease files, leases, subleases and other tenant agreements'),
  R('land_use', 'title_legal', 'Land use restrictions, if any'),
  R('parking_access', 'title_legal', 'Parking, access and reciprocal easement agreements, recorded and unrecorded'),
  R('hoa_metro', 'title_legal', 'HOA or metro district documents, budgets and the last 12 months of minutes, if any'),
  R('op_statements', 'operations', 'Operating statements and general ledger, previous 3 years'),
  R('rent_rolls', 'operations', 'Current rent roll and monthly rent rolls for the previous 12 months'),
  R('leasing_reports', 'operations', 'Leasing reports and internal market surveys'),
  R('lease_form', 'operations', 'Standard lease form, addenda and community rules'),
  R('rentable_items', 'operations', 'Rentable items inventory'),
  R('concessions', 'operations', 'Schedule of concessions and lease expirations'),
  R('budget', 'operations', 'Current year operating and capital budget'),
  R('staffing', 'operations', 'Staffing roster with pay and benefits'),
  R('marketing', 'operations', 'Site plan, floor plans, photos and marketing material'),
  R('website', 'operations', 'Property website and domain hosting details'),
  R('service_contracts', 'operations', 'Service contracts and vendor contacts'),
  R('utility_bills', 'operations', 'Utility bills, previous 3 years'),
  R('material_contracts', 'operations', 'Property management, leasing and other material contracts'),
  R('receivables', 'operations', 'Receivables for the previous 90 days'),
  R('demographics', 'operations', 'Resident demographics report'),
  R('design_docs', 'physical', 'Design documents, as-builts, architectural and engineering drawings'),
  R('reports', 'physical', 'Property condition, environmental, appraisal, accessibility and engineering reports on hand'),
  R('permits_co', 'physical', 'Building permits and certificates of occupancy'),
  R('operating_permits', 'physical', 'Government operating permits and licenses'),
  R('warranties', 'physical', 'Warranties, assignable and not'),
  R('loss_runs', 'physical', 'Insurance loss runs, property and general liability'),
  R('incidents', 'physical', 'Crime, accident and incident reports'),
  R('capex_history', 'physical', 'Capital improvements in the last five years'),
  R('work_orders', 'physical', 'Work orders for the last 12 months'),
  R('litigation', 'physical', 'Pending or threatened legal actions'),
  R('violations', 'physical', 'Notices of violations, including building and fire codes'),
  R('gov_notices', 'physical', 'Government correspondence or notices'),
  R('tax_bills', 'physical', 'Tax bills, valuation notices, special assessments and appeals'),
  R('personal_property', 'physical', 'Personal property schedule'),
  R('fire_inspection', 'physical', 'Current fire and life safety inspection and deficiency close-out'),
  R('existing_loan', 'general', 'Existing loan note and documents, if the loan is being assumed'),
  R('lender_requests', 'general', 'Anything else in the seller’s possession that we or our lender reasonably ask for'),
  R('site_access', 'general', 'Access to the property, common areas and units for inspections'),
]

// ── Usual third-party costs, for the pursuit budget ──────────
export const SOP_COSTS: { item: string; category: 'third_party' | 'legal' | 'lender'; budget: number }[] = [
  { item: 'Property condition report', category: 'third_party', budget: 3500 },
  { item: 'Phase I environmental', category: 'third_party', budget: 2500 },
  { item: 'ALTA survey', category: 'third_party', budget: 4500 },
  { item: 'Zoning report', category: 'third_party', budget: 1200 },
  { item: 'Sewer scope', category: 'third_party', budget: 1500 },
  { item: 'Roof inspection', category: 'third_party', budget: 1000 },
  { item: 'Radon testing', category: 'third_party', budget: 1500 },
  { item: 'Lease file audit and unit walks', category: 'third_party', budget: 3000 },
  { item: 'Appraisal', category: 'lender', budget: 5000 },
  { item: 'Buyer legal', category: 'legal', budget: 25000 },
]

/** ISO date for a due rule, or null when its key date isn't set yet. */
export function sopDueDate(due: SopDue | undefined, dates: Partial<Record<KeyDateField, string | null>>, startedOn: string): string | null {
  if (!due) return null
  const base = due.from === 'start' ? startedOn : dates[due.from]
  if (!base) return null
  const d = new Date(`${base.slice(0, 10)}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + due.days)
  return d.toISOString().slice(0, 10)
}

export const SOP_TASK_BY_KEY: Record<string, SopTask> = Object.fromEntries(SOP_TASKS.map(t => [t.key, t]))
