// The standard due-diligence and closing checklist. Added to a deal in
// one click once it's under contract; each item gets a due date counted
// from the deal's key dates when those are set. Items are added by
// template_key, so adding the list twice doesn't duplicate anything,
// and items removed from a deal stay removed unless re-added.

import type { ChecklistCategory, KeyDateField } from './vocab'

export type ChecklistTemplateItem = {
  key: string
  category: ChecklistCategory
  title: string
  /** Due relative to a key date, in days (negative = before). */
  due?: { from: KeyDateField; days: number }
}

export const STANDARD_CHECKLIST: ChecklistTemplateItem[] = [
  // Contract and legal
  { key: 'legal.psa_executed',      category: 'legal', title: 'PSA fully executed', due: { from: 'psa_date', days: 0 } },
  { key: 'legal.em_deposited',      category: 'legal', title: 'Earnest money deposited with title', due: { from: 'psa_date', days: 3 } },
  { key: 'legal.entity',            category: 'legal', title: 'Acquisition entity formed (LLC, EIN, bank account)', due: { from: 'dd_end_date', days: 0 } },
  { key: 'legal.title_commitment',  category: 'legal', title: 'Title commitment and exception documents reviewed', due: { from: 'dd_end_date', days: -10 } },
  { key: 'legal.survey',            category: 'legal', title: 'Survey ordered and reviewed', due: { from: 'dd_end_date', days: -5 } },
  { key: 'legal.title_objections',  category: 'legal', title: 'Title and survey objections sent', due: { from: 'dd_end_date', days: -3 } },
  { key: 'legal.zoning',            category: 'legal', title: 'Zoning report or letter', due: { from: 'dd_end_date', days: -5 } },
  // Due diligence
  { key: 'dd.docs_received',        category: 'dd', title: 'Seller deliverables received (rent roll, T12, leases, contracts, utility bills)', due: { from: 'psa_date', days: 5 } },
  { key: 'dd.lease_audit',          category: 'dd', title: 'Lease audit against rent roll', due: { from: 'dd_end_date', days: -7 } },
  { key: 'dd.unit_walks',           category: 'dd', title: 'Walk every unit', due: { from: 'dd_end_date', days: -10 } },
  { key: 'dd.pca',                  category: 'dd', title: 'Property condition report', due: { from: 'dd_end_date', days: -5 } },
  { key: 'dd.phase1',               category: 'dd', title: 'Phase I environmental report', due: { from: 'dd_end_date', days: -5 } },
  { key: 'dd.sewer_scope',          category: 'dd', title: 'Sewer scope, roof and mechanical inspections', due: { from: 'dd_end_date', days: -7 } },
  { key: 'dd.tax_reassessment',     category: 'dd', title: 'Property tax reassessment estimate', due: { from: 'dd_end_date', days: -7 } },
  { key: 'dd.insurance_quote',      category: 'dd', title: 'Insurance quote', due: { from: 'dd_end_date', days: -5 } },
  { key: 'dd.service_contracts',    category: 'dd', title: 'Service contracts reviewed (keep or terminate)', due: { from: 'dd_end_date', days: -3 } },
  { key: 'dd.pm_proposal',          category: 'dd', title: 'Property management proposal and budget', due: { from: 'dd_end_date', days: -3 } },
  { key: 'dd.final_underwriting',   category: 'dd', title: 'Underwriting updated with diligence findings', due: { from: 'dd_end_date', days: -2 } },
  { key: 'dd.go_no_go',             category: 'dd', title: 'Go or no-go decision before due diligence ends', due: { from: 'dd_end_date', days: -1 } },
  // Financing
  { key: 'fin.lender_selected',     category: 'financing', title: 'Lender selected and term sheet signed', due: { from: 'psa_date', days: 10 } },
  { key: 'fin.appraisal',           category: 'financing', title: 'Appraisal ordered', due: { from: 'psa_date', days: 14 } },
  { key: 'fin.loan_approval',       category: 'financing', title: 'Loan approval / commitment letter', due: { from: 'financing_deadline', days: 0 } },
  { key: 'fin.rate_lock',           category: 'financing', title: 'Rate locked', due: { from: 'closing_date', days: -15 } },
  { key: 'fin.loan_docs',           category: 'financing', title: 'Loan documents reviewed', due: { from: 'closing_date', days: -5 } },
  // Equity
  { key: 'eq.offering_docs',        category: 'equity', title: 'Operating agreement and offering documents', due: { from: 'dd_end_date', days: 0 } },
  { key: 'eq.commitments',          category: 'equity', title: 'Equity fully committed', due: { from: 'hard_date', days: -1 } },
  { key: 'eq.funded',               category: 'equity', title: 'Equity funded', due: { from: 'closing_date', days: -3 } },
  // Closing
  { key: 'close.insurance_bound',   category: 'closing', title: 'Insurance bound', due: { from: 'closing_date', days: -3 } },
  { key: 'close.settlement',        category: 'closing', title: 'Settlement statement reviewed (prorations, credits)', due: { from: 'closing_date', days: -2 } },
  { key: 'close.wire_verified',     category: 'closing', title: 'Wire instructions confirmed by phone with title', due: { from: 'closing_date', days: -2 } },
  { key: 'close.estoppel_utilities',category: 'closing', title: 'Utilities transferred and deposits moved', due: { from: 'closing_date', days: 0 } },
  // Hand-off
  { key: 'handoff.pm_onboarding',   category: 'handoff', title: 'Property manager onboarding and takeover plan', due: { from: 'closing_date', days: -7 } },
  { key: 'handoff.resident_letter', category: 'handoff', title: 'Resident notice of new ownership', due: { from: 'closing_date', days: 1 } },
  { key: 'handoff.add_property',    category: 'handoff', title: 'Hand off to asset management in C2Admin', due: { from: 'closing_date', days: 1 } },
  { key: 'handoff.drive_folder',    category: 'handoff', title: 'Closing documents saved to the shared drive', due: { from: 'closing_date', days: 7 } },
]

/** Due date for a template item, given the deal's key dates (ISO yyyy-mm-dd). */
export function templateDueDate(item: ChecklistTemplateItem, dates: Partial<Record<KeyDateField, string | null>>): string | null {
  if (!item.due) return null
  const base = dates[item.due.from]
  if (!base) return null
  const d = new Date(`${base}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + item.due.days)
  return d.toISOString().slice(0, 10)
}
