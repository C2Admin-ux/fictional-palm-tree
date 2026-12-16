// Template underwriting from deal documents. The deal's rent roll, T12
// and OM are read on the server (/api/acquisitions/template-uw) into the
// facts below; this file turns those facts into underwriting inputs and
// into an Excel workbook with live formulas for a person to refine.
//
// A template is always saved as a draft. It never becomes the current
// underwriting, and never opens the LOI, until someone marks it reviewed.

import * as XLSX from 'xlsx'
import { runQuickUw, type UwDefaults, type UwInputs, type UwOutputs } from './underwriting'

export type UnitMixRow = { type: string; count: number; avg_sf: number | null; in_place_rent: number | null; market_rent: number | null }

export const T12_LINES = [
  { key: 'taxes', label: 'Real estate taxes' },
  { key: 'insurance', label: 'Insurance' },
  { key: 'utilities', label: 'Utilities' },
  { key: 'repairs_maintenance', label: 'Repairs and maintenance' },
  { key: 'turnover', label: 'Turnover' },
  { key: 'contract_services', label: 'Contract services' },
  { key: 'payroll', label: 'Payroll' },
  { key: 'management', label: 'Management fee' },
  { key: 'admin', label: 'General and admin' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'other', label: 'Other expenses' },
] as const
export type T12Key = typeof T12_LINES[number]['key']

export type TemplateFacts = {
  units: number | null
  rentable_sf: number | null
  commercial_sf: number | null
  asking_price: number | null
  rent_roll_as_of: string | null
  occupancy_pct: number | null
  avg_in_place_rent: number | null
  avg_market_rent: number | null
  unit_mix: UnitMixRow[]
  t12_period: string | null
  gpr: number | null
  vacancy_loss: number | null
  concessions: number | null
  bad_debt: number | null
  other_income: number | null
  egi: number | null
  expenses: Partial<Record<T12Key, number>>
  total_opex: number | null
  noi: number | null
  flags: string[]
  sources: string[]
}

/** Stored on deal_underwritings.inputs for a template: the model inputs plus what they came from. */
export type TemplateInputs = UwInputs & {
  rentable_sf: number | null
  commercial_sf: number | null
  template: TemplateFacts
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))

export function inputsFromFacts(f: TemplateFacts, deal: { units: number | null; asking_price: number | null }, d: UwDefaults): TemplateInputs {
  const units = f.units ?? deal.units
  const avgRent = f.avg_in_place_rent ?? (f.gpr && units ? f.gpr / units / 12 : null)
  // Economic vacancy from the T12 when it has the lines; the default otherwise.
  let vacancy = d.vacancy_pct
  if (f.gpr && f.gpr > 0) {
    const loss = (f.vacancy_loss ?? 0) + (f.concessions ?? 0) + (f.bad_debt ?? 0)
    if (loss > 0) vacancy = clamp((loss / f.gpr) * 100, 2, 25)
    else if (f.egi != null && f.other_income != null) vacancy = clamp(((f.gpr - (f.egi - f.other_income)) / f.gpr) * 100, 2, 25)
  } else if (f.occupancy_pct != null) {
    vacancy = clamp(100 - f.occupancy_pct + 2, 3, 25)
  }
  const expSum = Object.values(f.expenses).reduce<number>((s, v) => s + (typeof v === 'number' ? v : 0), 0)
  const opex = f.total_opex ?? (expSum > 0 ? expSum : null)
  return {
    ...d,
    purchase_price: deal.asking_price ?? f.asking_price,
    units,
    avg_rent: avgRent != null ? Math.round(avgRent) : null,
    other_income_per_unit: f.other_income != null && units ? Math.round(f.other_income / units / 12) : d.other_income_per_unit,
    vacancy_pct: Math.round(vacancy * 10) / 10,
    opex_annual: opex != null ? Math.round(opex) : null,
    upfront_capex: 0,
    rentable_sf: f.rentable_sf,
    commercial_sf: f.commercial_sf,
    template: f,
  }
}

export function runTemplate(i: TemplateInputs, hurdle: number): UwOutputs | null {
  return runQuickUw(i, hurdle)
}

// ── Excel template ───────────────────────────────────────────

type Cell = XLSX.CellObject
const v = (x: number | string | null | undefined): Cell =>
  x == null || x === '' ? { t: 's', v: '' } : typeof x === 'number' ? { t: 'n', v: x } : { t: 's', v: x }
const fx = (f: string, cached: number | null | undefined): Cell => ({ t: 'n', f, v: cached ?? 0 })

/**
 * Build the workbook: Summary (inputs and formulas that match the app's
 * year 2 cash-on-cash math), T12, Rent roll and Notes. Blue-cell inputs can
 * be changed in Excel and everything below them recalculates.
 */
export function templateWorkbook(dealName: string, i: TemplateInputs, hurdle: number): XLSX.WorkBook {
  const f = i.template
  const out = runQuickUw(i, hurdle)
  const wb = XLSX.utils.book_new()

  // T12 sheet first so the summary can point at its total.
  const t12: Cell[][] = [
    [v(`T12 ${f.t12_period ? `(${f.t12_period})` : ''}`.trim()), v('Annual')],
    [v('Gross potential rent'), v(f.gpr)],
    [v('Vacancy loss'), v(f.vacancy_loss)],
    [v('Concessions'), v(f.concessions)],
    [v('Bad debt'), v(f.bad_debt)],
    [v('Other income'), v(f.other_income)],
    [v('Effective gross income'), v(f.egi)],
    [v(''), v('')],
    [v('Expenses'), v('')],
  ]
  const firstExp = t12.length + 1
  let lines = T12_LINES.filter(l => f.expenses[l.key] != null)
  const listedSum = lines.reduce((s, l) => s + (f.expenses[l.key] ?? 0), 0)
  for (const l of lines) t12.push([v(l.label), v(f.expenses[l.key] ?? 0)])
  if (!lines.length && f.total_opex != null) { t12.push([v('Total from the T12 (no line detail)'), v(f.total_opex)]); lines = [] }
  else if (f.total_opex != null && Math.abs(f.total_opex - listedSum) > 1) {
    t12.push([v('Unallocated, to match the T12 total'), v(Math.round(f.total_opex - listedSum))])
  }
  const lastExp = t12.length
  const hasOpex = lastExp >= firstExp
  t12.push([v('Total operating expenses'), hasOpex ? fx(`SUM(B${firstExp}:B${lastExp})`, i.opex_annual) : v('')])
  const totalRow = t12.length
  t12.push([v('NOI, as reported'), v(f.noi)])
  const t12Sheet = XLSX.utils.aoa_to_sheet(t12)
  t12Sheet['!cols'] = [{ wch: 40 }, { wch: 16 }]

  // Summary.
  const s: Cell[][] = []
  const row = (label: string, cell: Cell) => { s.push([v(label), cell]); return s.length }
  row(`Template underwrite: ${dealName}`, v(''))
  row('Draft from the deal documents. Refine the inputs in column B; the results recalculate.', v(''))
  row('', v(''))
  row('INPUTS', v(''))
  const rPrice = row('Purchase price', v(i.purchase_price))
  const rUnits = row('Units', v(i.units))
  const rRent = row('Average in-place rent, per unit per month', v(i.avg_rent))
  const rOther = row('Other income, per unit per month', v(i.other_income_per_unit))
  const rVac = row('Vacancy and credit loss, %', v(i.vacancy_pct))
  const rOpex = row('Operating expenses, year 1', hasOpex && i.opex_annual != null ? fx(`'T12'!B${totalRow}`, i.opex_annual) : v(i.opex_annual))
  const rRes = row('Reserves, per unit per year', v(i.capex_reserve_per_unit))
  const rCapex = row('Upfront capex, paid with equity', v(i.upfront_capex))
  const rClose = row('Closing costs, % of price', v(i.closing_cost_pct))
  const rLtv = row('Loan to value, %', v(i.ltv_pct))
  const rRate = row('Interest rate, %', v(i.rate_pct))
  const rAmort = row('Amortization, years', v(i.amort_years))
  const rIo = row('Interest-only, years', v(i.io_years))
  const rRg = row('Rent growth, year 1 to 2, %', v(i.rent_growth_pct))
  const rEg = row('Expense growth, year 1 to 2, %', v(i.expense_growth_pct))
  const rHurdle = row('Hurdle, year 2 cash-on-cash, %', v(hurdle))
  row('', v(''))
  row('RESULTS', v(''))
  const B = (r: number) => `B${r}`
  const rGpr = row('Gross potential rent, year 1', fx(`${B(rUnits)}*${B(rRent)}*12`, out?.gpr_y1))
  const rOi = row('Other income, year 1', fx(`${B(rUnits)}*${B(rOther)}*12`, i.units ? i.other_income_per_unit * i.units * 12 : 0))
  const rEgi = row('Effective income, year 1', fx(`${B(rGpr)}*(1-${B(rVac)}/100)+${B(rOi)}`, out?.egi_y1))
  const rOpY1 = row('Expenses, year 1', fx(B(rOpex), out?.opex_y1))
  const rNoi1 = row('NOI, year 1', fx(`${B(rEgi)}-${B(rOpY1)}`, out?.noi_y1))
  const rEgi2 = row('Effective income, year 2', fx(`${B(rEgi)}*(1+${B(rRg)}/100)`, out?.egi_y2))
  const rOp2 = row('Expenses, year 2', fx(`${B(rOpY1)}*(1+${B(rEg)}/100)`, out?.opex_y2))
  const rNoi2 = row('NOI, year 2', fx(`${B(rEgi2)}-${B(rOp2)}`, out?.noi_y2))
  const rReserves = row('Reserves', fx(`${B(rRes)}*${B(rUnits)}`, out?.reserves))
  const rLoan = row('Loan', fx(`${B(rPrice)}*${B(rLtv)}/100`, out?.loan_amount))
  const rK = row('Debt constant, year 2', fx(`IF(${B(rIo)}>=2,${B(rRate)}/100,-PMT(${B(rRate)}/100/12,${B(rAmort)}*12,1)*12)`,
    out && out.loan_amount > 0 ? out.debt_service_y2 / out.loan_amount : null))
  const rDs = row('Debt service, year 2', fx(`${B(rLoan)}*${B(rK)}`, out?.debt_service_y2))
  const rEq = row('Equity needed', fx(`${B(rPrice)}*(1-${B(rLtv)}/100+${B(rClose)}/100)+${B(rCapex)}`, out?.equity_required))
  const rCf = row('Cash flow, year 2', fx(`${B(rNoi2)}-${B(rReserves)}-${B(rDs)}`, out?.cash_flow_y2))
  row('Year 2 cash-on-cash, %', fx(`IF(${B(rEq)}>0,${B(rCf)}/${B(rEq)}*100,0)`, out?.year2_coc))
  row('Going-in cap rate, %', fx(`${B(rNoi1)}/${B(rPrice)}*100`, out?.going_in_cap))
  row('DSCR, year 2', fx(`IF(${B(rDs)}>0,${B(rNoi2)}/${B(rDs)},0)`, out?.dscr_y2))
  row('Highest price that meets the hurdle', fx(
    `FLOOR((${B(rNoi2)}-${B(rReserves)}-${B(rHurdle)}/100*${B(rCapex)})/(${B(rK)}*${B(rLtv)}/100+${B(rHurdle)}/100*(1-${B(rLtv)}/100+${B(rClose)}/100)),1000)`,
    out?.max_price_at_hurdle))
  const summary = XLSX.utils.aoa_to_sheet(s)
  summary['!cols'] = [{ wch: 46 }, { wch: 18 }]
  for (let r = rPrice; r <= rHurdle; r++) {
    const c = summary[`B${r}`] as Cell | undefined
    if (c && c.t === 'n' && r >= rVac && r <= rHurdle && ![rOpex].includes(r)) c.z = '0.00'
  }
  for (const r of [rPrice, rRent, rOther, rOpex, rRes, rCapex, rGpr, rOi, rEgi, rOpY1, rNoi1, rEgi2, rOp2, rNoi2, rReserves, rLoan, rDs, rEq, rCf, s.length]) {
    const c = summary[`B${r}`] as Cell | undefined
    if (c) c.z = '$#,##0'
  }

  // Rent roll summary.
  const rr: Cell[][] = [[v('Unit type'), v('Count'), v('Avg SF'), v('In-place rent'), v('Market rent'), v('Loss to lease')]]
  for (const m of f.unit_mix) {
    const r = rr.length + 1
    rr.push([v(m.type), v(m.count), v(m.avg_sf), v(m.in_place_rent), v(m.market_rent),
      m.in_place_rent != null && m.market_rent != null ? fx(`IF(E${r}>0,1-D${r}/E${r},0)`, m.market_rent > 0 ? 1 - m.in_place_rent / m.market_rent : 0) : v('')])
  }
  if (f.unit_mix.length) {
    const n = rr.length
    rr.push([v('Total / average'), fx(`SUM(B2:B${n})`, f.unit_mix.reduce((a, m) => a + m.count, 0)), v(''),
      fx(`SUMPRODUCT(B2:B${n},D2:D${n})/SUM(B2:B${n})`, f.avg_in_place_rent), fx(`SUMPRODUCT(B2:B${n},E2:E${n})/SUM(B2:B${n})`, f.avg_market_rent), v('')])
  }
  rr.push([v('')], [v(`Rent roll as of ${f.rent_roll_as_of ?? 'unknown'}; occupancy ${f.occupancy_pct != null ? `${f.occupancy_pct}%` : 'unknown'}`)])
  const rrSheet = XLSX.utils.aoa_to_sheet(rr)
  rrSheet['!cols'] = [{ wch: 18 }, { wch: 8 }, { wch: 9 }, { wch: 14 }, { wch: 14 }, { wch: 13 }]

  const notes: Cell[][] = [[v('Check before marking reviewed')]]
  for (const fl of f.flags) notes.push([v(`• ${fl}`)])
  if (!f.flags.length) notes.push([v('• Nothing flagged. Still tie the numbers to the documents.')])
  notes.push([v('')], [v('Read from')])
  for (const src of f.sources) notes.push([v(`• ${src}`)])
  notes.push([v('')], [v('Standard checks: taxes reassessed at our price, insurance at our quote, management at our fee, payroll per unit, utilities against the bills, and rent against the rent roll, not the OM.')])
  const notesSheet = XLSX.utils.aoa_to_sheet(notes)
  notesSheet['!cols'] = [{ wch: 110 }]

  XLSX.utils.book_append_sheet(wb, summary, 'Summary')
  XLSX.utils.book_append_sheet(wb, t12Sheet, 'T12')
  XLSX.utils.book_append_sheet(wb, rrSheet, 'Rent roll')
  XLSX.utils.book_append_sheet(wb, notesSheet, 'Notes')
  return wb
}

export function downloadTemplate(dealName: string, i: TemplateInputs, hurdle: number) {
  const wb = templateWorkbook(dealName, i, hurdle)
  const clean = dealName.replace(/[^\w\s-]/g, '').trim().replace(/\s+/g, ' ')
  XLSX.writeFile(wb, `${clean} - Template underwrite.xlsx`)
}

export function readTemplateInputs(stored: unknown): TemplateInputs | null {
  if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null
  const s = stored as Partial<TemplateInputs>
  if (!s.template || typeof s.template !== 'object') return null
  return s as TemplateInputs
}
