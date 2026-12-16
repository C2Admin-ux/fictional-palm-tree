// Shared data helpers for the Acquisitions pages and the ingest route.
// Works with either the browser client or the service-role client.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database, Json } from '@/lib/supabase/types'
import { screenDeal, type BuyBox, type ScreenableDeal } from './screen'
import type { BuyBoxFit } from './vocab'
import { readDefaults, type UwDefaults } from './underwriting'

type Client = SupabaseClient<Database>

export async function loadBuyBoxes(supabase: Client): Promise<BuyBox[]> {
  const { data } = await supabase.from('acq_buy_boxes').select('*').eq('active', true)
  return (data ?? []) as BuyBox[]
}

/** The buy-box fields to write alongside a deal's facts. */
export function screenFields(deal: ScreenableDeal, boxes: BuyBox[]): { buy_box_fit: BuyBoxFit; screen: Json } {
  const result = screenDeal(deal, boxes)
  return { buy_box_fit: result.fit, screen: result as unknown as Json }
}

/** Fields that change the screen result. A save touching any of them re-screens. */
export const SCREEN_INPUTS = ['units', 'asking_price', 'city', 'state', 'market', 'town_population', 'year2_coc'] as const

/** Parse "$3.6M", "3,600,000", "3600k" into a number; blank → null. */
export function parseMoney(input: string): number | null {
  const s = input.trim().toLowerCase().replace(/[$,\s]/g, '')
  if (!s) return null
  const m = /^(\d+(?:\.\d+)?)([km])?$/.exec(s)
  if (!m) return null
  const n = parseFloat(m[1])
  return Math.round(m[2] === 'm' ? n * 1_000_000 : m[2] === 'k' ? n * 1_000 : n)
}

/** Underwriting defaults from acq_settings, over the built-in fallbacks. */
export async function loadUwDefaults(supabase: Client): Promise<UwDefaults> {
  const { data } = await supabase.from('acq_settings').select('value').eq('key', 'uw_defaults').maybeSingle()
  return readDefaults(data?.value)
}

/** The hurdle to show on the calculator: the lowest active box's, else 6%. */
export function hurdleFrom(boxes: BuyBox[]): number {
  const hs = boxes.filter(b => b.active && b.min_year2_coc != null).map(b => b.min_year2_coc as number)
  return hs.length ? Math.min(...hs) : 6
}

export function parseIntOrNull(input: string): number | null {
  const n = parseInt(input.replace(/[,\s]/g, ''), 10)
  return Number.isFinite(n) ? n : null
}
