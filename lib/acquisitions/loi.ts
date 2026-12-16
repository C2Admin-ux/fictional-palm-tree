// LOI defaults and offer-price helpers. Pure functions plus one loader,
// shared by the inbox's offer push, the deal page and the LOI page.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/types'

export type LoiDefaults = {
  buyer_entity: string
  earnest_money_pct: number     // % of price
  dd_days: number               // from the effective date
  financing_days: number        // from the effective date
  close_days: number            // after due diligence ends
  response_days: number         // LOI expires if not accepted
  price_round_to: number        // offer price rounds down to this
  signer_name: string
  signer_title: string
  extra_terms: string
}

export const FALLBACK_LOI_DEFAULTS: LoiDefaults = {
  buyer_entity: 'C2 Capital Partners, LLC, or its assignee',
  earnest_money_pct: 1,
  dd_days: 30,
  financing_days: 45,
  close_days: 30,
  response_days: 5,
  price_round_to: 5000,
  signer_name: '',
  signer_title: 'Partner',
  extra_terms: '',
}

/** Terms stored on an offer (deal_offers.loi_terms). Price, earnest money,
 *  DD days and close days live in their own columns. */
export type LoiTerms = Pick<LoiDefaults, 'buyer_entity' | 'financing_days' | 'response_days' | 'signer_name' | 'signer_title' | 'extra_terms'>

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

export function readLoiTerms(stored: unknown, d: LoiDefaults): LoiTerms {
  const base: LoiTerms = {
    buyer_entity: d.buyer_entity, financing_days: d.financing_days, response_days: d.response_days,
    signer_name: d.signer_name, signer_title: d.signer_title, extra_terms: d.extra_terms,
  }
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
