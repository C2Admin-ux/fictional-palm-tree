// The standard C2 LOI as a Word document, filled from a deal and its
// offer terms. Wording follows the C2 LOIs for The Quimby and Bank Lofts:
// a non-binding letter with run-in bold section labels, an Exhibit A list
// of due diligence materials, and seller countersign lines left blank.
// The app only builds the file; the LOI is proofed and sent by hand.

import { format } from 'date-fns'
import { buildDocx, type Para, type Run } from './docx'
import type { LoiTerms } from './loi'

export type LoiDocInput = {
  propertyName: string
  city: string | null
  state: string | null
  units: number | null
  price: number
  earnest: number
  ddDays: number
  closeDays: number
  terms: LoiTerms
}

const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
  'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty']
const TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety']

function words(n: number): string {
  if (n < 0 || !Number.isInteger(n) || n > 999) return String(n)
  if (n <= 20) return WORDS[n]
  if (n < 100) return TENS[Math.floor(n / 10)] + (n % 10 ? `-${WORDS[n % 10]}` : '')
  return `${WORDS[Math.floor(n / 100)]} hundred${n % 100 ? ` ${words(n % 100)}` : ''}`
}
/** "thirty (30)" */
const days = (n: number) => `${words(n)} (${n})`
const usd = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`

const b = (text: string): Run => ({ text, bold: true })
const t = (text: string): Run => ({ text })
const P = (...runs: Run[]): Para => ({ kind: 'p', runs })
const section = (label: string, body: string): Para => P(b(`${label}. `), t(body))

/** Exhibit A for an existing, operating property (the Bank Lofts list
 *  without the construction items in The Quimby's). */
export const EXHIBIT_A: { heading: string; items: string[] }[] = [
  { heading: 'Title, Survey & Legal', items: [
    'Up-to-date ALTA survey and Title insurance commitment including all exception documents, restrictive covenants, easements and common area agreements;',
    'Access to tenant lease files, with copies of all leases, subleases, as well as any other agreement which affects the obligations of Seller and the affected tenants;',
    'A copy of all documents pertaining to Land Use Restrictions, if applicable;',
    'A copy of Parking Agreements, Access Agreements, and Reciprocal Easements (recorded and unrecorded);',
    'If applicable, a copy of all documents pertaining to an HOA or Special Metro District including bylaws, plans, agreements, disclosures, historical statements, budgets, and the previous 12 months of minutes;',
  ] },
  { heading: 'Operations & Property Management', items: [
    'A copy of operating statements and general ledger for the previous 3 years (if applicable);',
    'A copy of current rent roll and historical monthly rent rolls for previous 12 months (as available);',
    'A copy of property leasing reports and internal market surveys;',
    'A copy of the standard lease form, addendums, and community rules and policies;',
    'A copy of rentable items inventory;',
    'A schedule of rent concession and lease expirations;',
    'A copy of the most recent year’s operating and capital budget;',
    'A property staffing roster with compensation and benefits detail;',
    'A copy of the site plan, floor plans, property photographs, and marketing collateral;',
    'A copy of property website source code and hosting information;',
    'A copy of all service contracts and vendor contact information;',
    'A copy of property utility bills for the previous 3 years (if applicable);',
    'A copy of all material contracts, including property management and leasing agreements;',
    'A schedule of all receivable balances for the previous 90 days;',
    'A copy of the resident demographics report;',
  ] },
  { heading: 'Physical Assessment', items: [
    'A copy of all design documents, as-builts, architectural and engineering studies and drawings;',
    'A copy of all Property Condition Reports, Phase I & Phase II Environmental Site Assessment Reports, O&M Plans, Appraisals, ADA/FHA Accessibility Studies, and Engineering Reports in Seller’s possession;',
    'A copy of all Building Permits & Certificate(s) of Occupancy;',
    'A copy of all government-issued operating permits and licenses;',
    'A copy of all warranties, assignable and non-assignable;',
    'A copy of Insurance Loss Runs (Property and General Liability policies);',
    'A copy of all Crime, Accident, and Incident Reports;',
    'A summary of all capital improvements made within the past five years;',
    'A copy of a summary list of work orders for the last 12 months;',
    'A copy of any ongoing, pending, or threatened legal actions affecting the Property;',
    'Notice of any violations, including but not limited to those regarding building and fire codes;',
    'A copy of any government correspondence or notices;',
    'A copy of the most recent tax bill notices of increased valuation, special assessments and status of tax appeals, if any;',
    'A copy of the Personal Property schedule;',
    'A copy of the current annual Fire & Life Safety inspection and deficiency close-out report;',
  ] },
  { heading: 'General', items: [
    'If applicable to the transaction, note, agreement and all related documentation for the existing loan;',
    'Any other information pertaining to the Property in Seller’s possession and reasonably requested by Purchaser and/or Purchaser’s Lender, and;',
    'Physical access to the Property, common areas, and residential units to conduct inspections (subject to applicable notice provisions under the existing leases and Purchase and Sales Agreement).',
  ] },
]

export function loiParagraphs(x: LoiDocInput): Para[] {
  const tm = x.terms
  const loiDate = new Date(`${tm.loi_date || new Date().toISOString().slice(0, 10)}T12:00:00`)
  const expires = new Date(loiDate.getTime() + (tm.response_days || 0) * 86400000)
  const buyer = tm.co_buyer_entity ? `${tm.buyer_entity} and ${tm.co_buyer_entity}` : tm.buyer_entity
  const place = [x.city, x.state].filter(Boolean).join(', ')
  const extDeposit = tm.extension_deposit > 0 ? tm.extension_deposit : x.earnest
  const sf = tm.rentable_sf > 0 ? ` that comprise approximately ${tm.rentable_sf.toLocaleString('en-US')} rentable square feet` : ''
  const commercial = tm.commercial_sf > 0 ? ` and approximately ${tm.commercial_sf.toLocaleString('en-US')} square feet of commercial space` : ''
  const unitsText = x.units ? `${x.units} apartment units${sf}${commercial}` : `apartment units${sf}${commercial}`

  const out: Para[] = [
    P(t(format(loiDate, 'MMMM d, yyyy'))),
  ]
  const toLines = [tm.broker_name, tm.broker_firm, tm.broker_email ? `<${tm.broker_email}>` : ''].filter(Boolean)
  for (const l of toLines) out.push({ kind: 'p', runs: [t(l)], spaceAfter: 0 })
  out.push({ kind: 'p', runs: [t('')], spaceAfter: 0 })
  out.push(P(t('Re: Letter of Intent to Purchase')))
  out.push({ kind: 'p', runs: [b(`${x.propertyName}${place ? `, ${place}` : ''} (“Property”)`)], align: 'center' })
  out.push(P(t(tm.broker_name ? `Dear ${tm.broker_name.split(' ')[0]}:` : 'Gentlemen:')))

  out.push(P(t(
    `This Letter of Intent (the “LOI”) is intended to outline the general terms upon which ${buyer} (“Buyer”), or its affiliated assignee (the “Purchaser”), would be willing to purchase a 100% fee simple interest in “${x.propertyName}”. This Letter constitutes an expression of Purchaser’s intent only and any final and binding agreement shall be subject to the preparation, negotiation, and execution of definitive legal documents, including without limitation, a definitive Purchase and Sale Agreement.`,
  )))
  out.push(section('Property',
    `The Property, generally located at ${tm.property_address || x.propertyName}${x.city ? `, in the City of ${x.city}` : ''}${x.state ? `, State of ${stateName(x.state)}` : ''}, consists of ${unitsText}. Together with all buildings, fixtures, equipment, furniture, amenities, and other improvements and personal property thereon, including all of the Seller’s right, title, and interest, if any, in any applicable licenses, trade names, phone numbers, permits, franchises, license agreements, and equipment leases (to the extent any of the foregoing are assignable by the Current Owner), and together with all rents, issues, profits, appurtenant easements and other rights, parking areas, tenements, and hereditaments belonging or pertaining to any of the foregoing (the “Real Property”), and any and all personal property owned by the Current Owner, sufficient to operate the apartment project (the “Personal Property”) (all of the foregoing, collectively, the “Property”).`))
  out.push(section('Purchase Price', `The purchase price for the Property shall be ${usd(x.price)}.`))
  out.push(section('Termination of Letter',
    `If Seller has not counter-signed a copy of this Letter by 5:00PM MT on ${format(expires, 'MMMM d, yyyy')} this Letter shall automatically terminate and become null and void.`))
  out.push(section('Purchase Agreement',
    `Upon mutual acceptance of this Letter, Seller shall deliver to Buyer within ${days(tm.psa_days)} business days the Purchase Agreement. Seller and Purchaser agree to use diligent good faith efforts to fully negotiate and promptly execute the Purchase Agreement.`))
  out.push(section('Earnest Money Deposit',
    `Within ${tm.em_days} business days following execution of the Purchase and Sale Agreement, Purchaser will deposit ${usd(x.earnest)} (the “Initial Deposit”) with an escrow agent chosen by the Purchaser. The Deposit will be non-refundable upon expiration of Study Period except for matters relating to condemnation, major property damage, or Seller default, as further defined in the Purchase and Sale Agreement. At closing (as defined below), the Deposit shall be credited by the Seller against the cash portion of the Purchase Price.`))
  out.push(section('Study Period',
    `Purchaser shall have a period of up to ${days(x.ddDays)} days immediately following the execution of the Purchase Agreement (the “Study Period”) to perform due diligence on the Property. For the purpose of performing due diligence on the Property, Seller shall deliver or otherwise make available to Purchaser within ${tm.seller_docs_days} business days of executing a Purchase and Sale Agreement all the items listed on Exhibit A.`))
  out.push(section('Closing',
    `Payment of the Purchase Price, delivery of the deed, and transfer of the title (the “Closing”) shall occur ${days(x.closeDays)} days after the Study Period${tm.extension_days > 0 ? ' unless extended per the Extension paragraph below' : ''}.`))
  if (tm.extension_days > 0) {
    out.push(section('Extension',
      `Notwithstanding the foregoing, Purchaser shall have the one time right to extend (The “Extension”) the Closing Date for a period of not more than ${days(tm.extension_days)} days by delivering written notice to the Seller not less than seven (7) days prior to the then-scheduled Closing Date and simultaneously delivering to Escrow Agent an additional deposit of ${usd(extDeposit)} (which such amount shall be added to, and become part of, the Deposit for all purposes hereunder).`))
  }
  for (const block of tm.extra_terms.split(/\n\s*\n|\n/).map(s => s.trim()).filter(Boolean)) {
    const m = block.match(/^([^:.]{2,60})[:.]\s+([\s\S]+)$/)
    out.push(m ? section(m[1].trim(), m[2].trim()) : P(t(block)))
  }
  out.push(section('Commissions',
    'Each party shall indemnify the other party against claims for all other fees and commissions of any brokers claimed to be due and payable in connection with the sale of the Property as a result of such other broker’s dealings with the indemnifying party. This covenant shall survive the termination of this Letter.'))
  out.push(section('Confidentiality',
    'Purchaser and Seller agree that all documents delivered to Purchaser, the subject matter of this Letter and all negotiations will remain confidential. Purchaser and Seller shall only disclose such information to those parties who are required to know the same, such as employees of the parties, consultants, advisers, and attorneys.'))
  out.push(section('Exclusivity',
    `Commencing on the date this Letter is executed by both parties and continuing ${tm.exclusivity || 'through the expiration of the Study Period'}, as the same may be extended (the "Exclusivity Period"), Seller shall not directly or indirectly solicit, pursue, initiate, encourage, negotiate, or enter into any discussions, proposals, agreements, or transactions with any other party concerning the sale of the Property or any interest therein. The Exclusivity Period shall terminate early only upon (i) Purchaser's written termination of the Purchase and Sale Agreement, or (ii) the failure of the parties to execute the Purchase and Sale Agreement within thirty (30) days after mutual execution of this Letter, unless otherwise agreed in writing by both parties.`))
  out.push(P(t('Both Buyer and Seller agree to work in good faith during the Exclusivity Period to negotiate the terms of and execute a mutually agreeable Purchase and Sale Agreement. Following the expiration of the Study Period, Seller\'s obligations with respect to marketing the Property shall be governed by the Purchase and Sale Agreement.')))
  out.push(section('Conveyance of the Property Title and Survey',
    'During the Study Period, Purchaser shall obtain an updated title report and ALTA survey after receipt of the title documents and survey from Seller under the Study Period paragraph above, and either approve title report and ALTA survey or state in writing any objections, as further defined in the Purchase and Sale Agreement.'))
  out.push(section('Closing Costs', 'Each party shall bear its own legal expenses in connection with this transaction. Closing costs shall be allocated according to local customs.'))
  out.push(section('Closing Prorations', 'Seller shall receive the revenue and incur expenses attributable to the day of closing.'))
  out.push(section('Prior Agreements', 'This Letter supersedes all previous discussions and communications by Purchaser with respect to the Property.'))
  out.push(section('Non-Binding Agreement',
    'This Letter of Intent, although entered in good faith by both parties, does not constitute a binding agreement between them with respect to the purchase and sale of the Property, save and except for the Exclusivity provisions of this Letter of Intent. This Letter of Intent is non-binding on either party and is subject to the mutual execution of the Purchase and Sale Agreement.'))
  out.push(P(t('If the foregoing proposal is acceptable, we request that you please indicate your acceptance by having an authorized representative of the Seller sign two originals of this Letter in the space provided below and returning one original to us by the date set forth in the Termination of Letter paragraph above. It is understood that the terms and conditions of this Letter are meant to serve as the basis for a mutually acceptable Purchase Agreement to be negotiated until which no party shall be legally bound to the other. We look forward to hearing from you.')))

  out.push(P(t('Respectfully,')))
  const signBlock = (entity: string, name: string, title: string) => {
    out.push({ kind: 'p', runs: [t(`${entity},`)], spaceAfter: 0, keepNext: true })
    if (/C2 Capital Partners/i.test(entity)) out.push({ kind: 'p', runs: [t('a Colorado limited liability company')], spaceAfter: 480, keepNext: true })
    else out.push({ kind: 'p', runs: [t('')], spaceAfter: 480, keepNext: true })
    out.push({ kind: 'p', runs: [t('______________________________')], spaceAfter: 0, keepNext: true })
    out.push({ kind: 'p', runs: [t(name || 'Name')], spaceAfter: 0, keepNext: true })
    out.push(P(t(title || 'Title')))
  }
  signBlock(tm.buyer_entity, tm.signer_name, tm.signer_title)
  if (tm.co_buyer_entity) signBlock(tm.co_buyer_entity, tm.co_signer_name, tm.co_signer_title)

  out.push(P(t(`The undersigned hereby agrees to the terms and conditions of this Letter of Intent as of the ___ day of ________________, ${format(loiDate, 'yyyy')}.`)))
  out.push({ kind: 'p', runs: [b('SELLER:')], spaceAfter: 360 })
  for (const l of ['By: ______________________________', 'Name: ____________________________', 'Its: ______________________________']) {
    out.push({ kind: 'p', runs: [t(l)], spaceAfter: 120 })
  }

  out.push({ kind: 'break' })
  out.push({ kind: 'p', runs: [b('Exhibit A – Due Diligence Materials')], align: 'center' })
  for (const g of EXHIBIT_A) {
    out.push({ kind: 'p', runs: [b(`${g.heading}:`)], keepNext: true, spaceAfter: 80 })
    for (const it of g.items) out.push({ kind: 'bullet', runs: [t(it)] })
  }
  return out
}

export function buildLoiDocx(x: LoiDocInput): Uint8Array {
  return buildDocx(loiParagraphs(x))
}

export function loiFileName(propertyName: string, loiDate: string): string {
  const clean = propertyName.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, ' ')
  return `${clean} LOI - C2 Capital - DRAFT ${loiDate}.docx`
}

const STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois', IN: 'Indiana', IA: 'Iowa',
  KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana', NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire',
  NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio',
  OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia',
  WI: 'Wisconsin', WY: 'Wyoming', DC: 'District of Columbia',
}
function stateName(s: string): string {
  return STATES[s.trim().toUpperCase()] ?? s
}
