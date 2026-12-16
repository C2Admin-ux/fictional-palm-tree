// LOI defaults and offer-price helpers. Pure functions plus one loader,
// shared by the inbox, the deal page and the LOI page. The terms follow
// the standard C2 LOI (Quimby, Bank Lofts): PSA from the seller within a
// few business days, earnest money after the PSA, a study period, closing
// a set number of days after it, one paid extension, exclusivity, and a
// countersign deadline at 5:00 PM Mountain.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'

export type LoiDefaults = {
  buyer_entity: string          // "C2 Capital Partners, LLC"
  co_buyer_entity: string       // a partner buying with us, e.g. Bank Lofts; blank for none
  earnest_money_pct: number     // % of price, rounded to the nearest $1,000
  dd_days: number               // study period, from the signed PSA
  financing_days: number        // internal key date only; the C2 LOI has no financing contingency
  close_days: number            // after the study period ends
  response_days: number         // countersign by 5:00 PM MT this many days after the LOI date
  psa_days: number              // business days for the seller to deliver the PSA
  em_days: number               // business days after the PSA to fund earnest money
  seller_docs_days: number      // business days after the PSA for the Exhibit A items
  extension_days: number        // one-time closing extension; 0 for none
  extension_deposit: number     // added deposit for the extension; 0 = same as the earnest money
  exclusivity: string           // how long the seller stays off the market
  price_round_to: number        // offer price rounds down to this
  signer_name: string
  signer_title: string
  co_signer_name: string
  co_signer_title: string
  extra_terms: string           // added sections, one per paragraph
}

export const FALLBACK_LOI_DEFAULTS: LoiDefaults = {
  buyer_entity: 'C2 Capital Partners, LLC',
  co_buyer_entity: '',
  earnest_money_pct: 1,
  dd_days: 30,
  financing_days: 45,
  close_days: 30,
  response_days: 5,
  psa_days: 5,
  em_days: 3,
  seller_docs_days: 3,
  extension_days: 30,
  extension_deposit: 0,
  exclusivity: 'through the end of the Study Period',
  price_round_to: 5000,
  signer_name: 'Cory Jurasits',
  signer_title: 'Managing Partner',
  co_signer_name: '',
  co_signer_title: '',
  extra_terms: '',
}

/** Terms stored on an offer (deal_offers.loi_terms). Price, earnest money,
 *  DD days and close days live in their own columns. */
export type LoiTerms = Omit<LoiDefaults, 'earnest_money_pct' | 'dd_days' | 'close_days' | 'price_round_to'> & {
  // Filled from the deal and documents; editable before download.
  broker_name: string
  broker_firm: string
  broker_email: string
  property_address: string
  rentable_sf: number
  commercial_sf: number
  loi_date: string              // YYYY-MM-DD
}

export function readLoiDefaults(stored: unknown): LoiDefaults {
  const out = { ...FALLBACK_LOI_DEFAULTS }
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const s = stored as Record<string, unknown>
    for (const k of Object.keys(out) as (keyof LoiDefaults)[]) {
      const v = s[k]
      if (typeof out[k] === 'number' && typeof v === 'number' && Number.isFinite(v)) (out as Record<string, unknown>)[k] = v
      if (typeof out[k] === 'string' && typeof v === 'string') (out as Record<string, unknown>)[k] = v
    }
  }
  return out
}

export function termsFromDefaults(d: LoiDefaults): LoiTerms {
  const { earnest_money_pct: _e, dd_days: _d, close_days: _c, price_round_to: _p, ...rest } = d
  void _e; void _d; void _c; void _p
  return {
    ...rest,
    broker_name: '', broker_firm: '', broker_email: '', property_address: '',
    rentable_sf: 0, commercial_sf: 0, loi_date: new Date().toISOString().slice(0, 10),
  }
}

export function readLoiTerms(stored: unknown, d: LoiDefaults): LoiTerms {
  const base = termsFromDefaults(d)
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    const s = stored as Record<string, unknown>
    for (const k of Object.keys(base) as (keyof LoiTerms)[]) {
      const v = s[k]
      if (typeof base[k] === 'number' && typeof v === 'number' && Number.isFinite(v)) (base as Record<string, unknown>)[k] = v
      if (typeof base[k] === 'string' && typeof v === 'string') (base as Record<string, unknown>)[k] = v
    }
  }
  return base
}

export async function loadLoiDefaults(supabase: SupabaseClient<Database>): Promise<LoiDefaults> {
  const { data } = await supabase.from('acq_settings').select('value').eq('key', 'loi_defaults').maybeSingle()
  return readLoiDefaults(data?.value)
}

/**
 * The price to put in an LOI: our max price at the hurdle, never above
 * the ask, rounded down. Null when we have no max price yet.
 */
export function offerPriceFor(maxPrice: number | null, asking: number | null, roundTo: number): number | null {
  if (maxPrice == null || maxPrice <= 0) return null
  const p = asking != null && asking > 0 ? Math.min(maxPrice, asking) : maxPrice
  const r = roundTo > 0 ? roundTo : 1
  return Math.floor(p / r) * r
}

export function earnestFor(price: number, pct: number): number {
  return Math.round((price * pct) / 100 / 1000) * 1000
}
