// Quick underwriting: the year 2 cash-on-cash screen. Pure functions,
// no I/O, so the deal page, the buy-box screen and later automations
// all get the same numbers.
//
// The idea is to screen a deal in a few minutes from the OM or a rent
// roll, without a CA or a full model: in-place rent, a vacancy and
// expense assumption, and a loan. Year 2 = year 1 grown by the rent
// and expense growth assumptions, with year 2 debt service.

export type UwInputs = {
  purchase_price: number | null
  units: number | null
  avg_rent: number | null              // $/unit/month, in place
  other_income_per_unit: number        // $/unit/month
  vacancy_pct: number                  // vacancy + credit loss, % of gross rent
  opex_annual: number | null           // T12 or estimate; blank → opex_ratio_pct of EGI
  opex_ratio_pct: number
  capex_reserve_per_unit: number       // $/unit/year, below NOI
  upfront_capex: number                // total, funded with equity
  closing_cost_pct: number             // % of price, funded with equity
  ltv_pct: number
  rate_pct: number
  amort_years: number
  io_years: number
  rent_growth_pct: number              // year 1 → year 2
  expense_growth_pct: number
}

/** Assumptions only; the deal supplies price, units and rent. Stored in acq_settings 'uw_defaults'. */
export type UwDefaults = Omit<UwInputs, 'purchase_price' | 'units' | 'avg_rent' | 'opex_annual' | 'upfront_capex'>

export const FALLBACK_UW_DEFAULTS: UwDefaults = {
  vacancy_pct: 7,
  other_income_per_unit: 0,
  opex_ratio_pct: 45,
  capex_reserve_per_unit: 300,
  closing_cost_pct: 2,
  ltv_pct: 70,
  rate_pct: 6.25,
  amort_years: 30,
  io_years: 0,
  rent_growth_pct: 3,
  expense_growth_pct: 3,
}

export type UwOutputs = {
  gpr_y1: number
  egi_y1: number
  opex_y1: number
  noi_y1: number
  egi_y2: number
  opex_y2: number
  noi_y2: number
  reserves: number
  loan_amount: number
  debt_service_y2: number
  equity_required: number
  cash_flow_y2: number
  year2_coc: number          // percent
  going_in_cap: number       // percent
  dscr_y2: number | null
  breakeven_occupancy: number | null  // percent of gross potential income
  /** Highest price at which year 2 CoC still meets the hurdle; null if no price works. */
  max_price_at_hurdle: number | null
  hurdle_pct: number
}

/** Annual payment on a fully amortizing loan. */
export function annualDebtService(loan: number, ratePct: number, amortYears: number): number {
  const r = ratePct / 100 / 12
  const n = Math.max(1, Math.round(amortYears * 12))
  if (r === 0) return (loan / n) * 12
  return ((loan * r) / (1 - Math.pow(1 + r, -n))) * 12
}

/** Year 2 debt service per dollar of loan: interest-only while io_years covers year 2. */
function debtConstantY2(i: UwInputs): number {
  return i.io_years >= 2 ? i.rate_pct / 100 : annualDebtService(1, i.rate_pct, i.amort_years)
}

export function missingInputs(i: Partial<UwInputs>): string[] {
  const out: string[] = []
  if (!i.purchase_price) out.push('price')
  if (!i.units) out.push('units')
  if (!i.avg_rent) out.push('average rent')
  return out
}

export function runQuickUw(i: UwInputs, hurdlePct: number): UwOutputs | null {
  if (!i.purchase_price || !i.units || !i.avg_rent) return null
  const price = i.purchase_price
  const units = i.units

  const gpr_y1 = i.avg_rent * units * 12
  const other_y1 = i.other_income_per_unit * units * 12
  const egi_y1 = gpr_y1 * (1 - i.vacancy_pct / 100) + other_y1
  const opex_y1 = i.opex_annual ?? egi_y1 * (i.opex_ratio_pct / 100)
  const noi_y1 = egi_y1 - opex_y1

  const egi_y2 = egi_y1 * (1 + i.rent_growth_pct / 100)
  const opex_y2 = opex_y1 * (1 + i.expense_growth_pct / 100)
  const noi_y2 = egi_y2 - opex_y2

  const reserves = i.capex_reserve_per_unit * units
  const k = debtConstantY2(i)
  const ltv = i.ltv_pct / 100
  const loan_amount = price * ltv
  const debt_service_y2 = loan_amount * k
  const equityPerDollar = 1 - ltv + i.closing_cost_pct / 100
  const equity_required = price * equityPerDollar + i.upfront_capex
  const cash_flow_y2 = noi_y2 - reserves - debt_service_y2
  const year2_coc = equity_required > 0 ? (cash_flow_y2 / equity_required) * 100 : 0

  // CF(P) = NOI2 - R - k·ltv·P ; Equity(P) = e·P + C ; solve CF = h·Equity.
  const h = hurdlePct / 100
  const denom = k * ltv + h * equityPerDollar
  const maxP = denom > 0 ? (noi_y2 - reserves - h * i.upfront_capex) / denom : null

  const gpi_y2 = (gpr_y1 + other_y1) * (1 + i.rent_growth_pct / 100)
  return {
    gpr_y1, egi_y1, opex_y1, noi_y1, egi_y2, opex_y2, noi_y2, reserves,
    loan_amount, debt_service_y2, equity_required, cash_flow_y2,
    year2_coc: round2(year2_coc),
    going_in_cap: round2((noi_y1 / price) * 100),
    dscr_y2: debt_service_y2 > 0 ? round2(noi_y2 / debt_service_y2) : null,
    breakeven_occupancy: gpi_y2 > 0 ? round2(((opex_y2 + debt_service_y2 + reserves) / gpi_y2) * 100) : null,
    max_price_at_hurdle: maxP != null && maxP > 0 ? Math.floor(maxP / 1000) * 1000 : null,
    hurdle_pct: hurdlePct,
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Merge stored defaults (any shape) over the fallbacks, keeping only numbers. */
export function readDefaults(stored: unknown): UwDefaults {
  const out = { ...FALLBACK_UW_DEFAULTS }
  if (stored && typeof stored === 'object') {
    for (const k of Object.keys(out) as (keyof UwDefaults)[]) {
      const v = (stored as Record<string, unknown>)[k]
      if (typeof v === 'number' && Number.isFinite(v)) out[k] = v
    }
  }
  return out
}
