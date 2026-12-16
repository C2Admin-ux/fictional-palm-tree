// Buy-box screen. Pure function: given a deal's facts and the active
// buy boxes (acq_buy_boxes rows), say how well it fits and why. Runs
// on every deal save and in the ingest route, and the result is stored
// on the deal (buy_box_fit + screen) so the board can filter on it and
// automations can react to it.
//
//   fit     — every rule of at least one box passes
//   near    — one box misses on price (within 15%), units (within 5)
//             or year 2 cash-on-cash (within 1 point), and nothing else
//
// Year 2 cash-on-cash is checked only once the deal has been
// underwritten (deals.year2_coc); before that it doesn't hold the
// deal back, since most listings arrive without the rent roll.
//   miss    — no box comes close
//   unknown — units or price not known yet (price is often unstated),
//             and nothing known rules the deal out

import type { BuyBoxFit } from './vocab'

export type ScreenableDeal = {
  units: number | null
  asking_price: number | null
  city: string | null
  state: string | null
  market: string | null
  town_population: number | null
  year2_coc?: number | null
}

export type BuyBox = {
  id: string
  name: string
  markets: string[]
  states: string[]
  min_units: number | null
  max_price_per_unit: number | null
  min_town_population: number | null
  min_year2_coc?: number | null
  active: boolean
}

export type BoxResult = { box: string; fit: BuyBoxFit; checks: { rule: string; ok: boolean | null; detail: string }[] }
export type ScreenResult = { fit: BuyBoxFit; best: string | null; boxes: BoxResult[]; screened_at: string }

const norm = (s: string | null | undefined) => (s ?? '').trim().toLowerCase()

export function screenDeal(deal: ScreenableDeal, boxes: BuyBox[]): ScreenResult {
  const ppu = deal.units && deal.units > 0 && deal.asking_price != null ? deal.asking_price / deal.units : null
  const results: BoxResult[] = boxes.filter(b => b.active).map(box => {
    const checks: BoxResult['checks'] = []
    if (box.markets.length) {
      const names = box.markets.map(norm)
      const ok = names.includes(norm(deal.market)) || names.includes(norm(deal.city))
      checks.push({ rule: 'market', ok: deal.market || deal.city ? ok : null,
        detail: ok ? `${deal.market || deal.city} is a target market` : 'Not a target market' })
    }
    if (box.states.length) {
      const ok = box.states.map(norm).includes(norm(deal.state))
      checks.push({ rule: 'state', ok: deal.state ? ok : null, detail: ok ? `In ${deal.state}` : `Needs ${box.states.join(' or ')}` })
    }
    if (box.min_units != null) {
      const ok = deal.units != null ? deal.units >= box.min_units : null
      checks.push({ rule: 'units', ok, detail: deal.units == null ? 'Unit count unknown' : `${deal.units} units (min ${box.min_units})` })
    }
    if (box.max_price_per_unit != null) {
      const ok = ppu != null ? ppu <= box.max_price_per_unit : null
      checks.push({ rule: 'price', ok, detail: ppu == null ? 'Price not stated'
        : `$${Math.round(ppu).toLocaleString()}/door (max $${box.max_price_per_unit.toLocaleString()})` })
    }
    if (box.min_town_population != null) {
      const ok = deal.town_population != null ? deal.town_population >= box.min_town_population : null
      checks.push({ rule: 'population', ok, detail: deal.town_population == null ? 'Town population unknown'
        : `${deal.town_population.toLocaleString()} people (min ${box.min_town_population.toLocaleString()})` })
    }
    if (box.min_year2_coc != null && deal.year2_coc != null) {
      const ok = deal.year2_coc >= box.min_year2_coc
      checks.push({ rule: 'coc', ok, detail: `${deal.year2_coc.toFixed(1)}% year 2 cash-on-cash (min ${box.min_year2_coc}%)` })
    }

    const failed = checks.filter(c => c.ok === false)
    const unknown = checks.filter(c => c.ok === null)
    let fit: BuyBoxFit
    if (failed.length === 0) fit = unknown.length ? 'unknown' : 'fit'
    else if (failed.length === 1 && isNear(failed[0].rule, deal, box, ppu)) fit = 'near'
    else fit = 'miss'
    return { box: box.name, fit, checks }
  })

  const rank: Record<BuyBoxFit, number> = { fit: 3, near: 2, unknown: 1, miss: 0 }
  const best = results.reduce<BoxResult | null>((a, r) => (!a || rank[r.fit] > rank[a.fit] ? r : a), null)
  return { fit: best?.fit ?? 'unknown', best: best?.box ?? null, boxes: results, screened_at: new Date().toISOString() }
}

function isNear(rule: string, deal: ScreenableDeal, box: BuyBox, ppu: number | null): boolean {
  if (rule === 'price' && ppu != null && box.max_price_per_unit != null) return ppu <= box.max_price_per_unit * 1.15
  if (rule === 'units' && deal.units != null && box.min_units != null) return deal.units >= box.min_units - 5
  if (rule === 'coc' && deal.year2_coc != null && box.min_year2_coc != null) return deal.year2_coc >= box.min_year2_coc - 1
  return false
}
