// Inbox rules: which deals still need a look, which are late for a
// decision, which fit well enough to go to a full underwrite, and which
// have a reviewed underwrite and are ready for an LOI. Offers are never
// the default: every deal that gets one is underwritten in full first,
// and a person signs off on that underwrite. Pure functions so the
// inbox, the overview and the morning brief agree.

import type { Deal, DealOffer, DealUnderwriting } from '@/lib/supabase/types'

/** Business days we allow between a deal arriving and a decision on it. */
export const DECISION_DAYS = 2

export const INBOX_STAGES: Deal['stage'][] = ['new', 'screening']
/** Stages where an offer still makes sense. */
export const OFFERABLE_STAGES: Deal['stage'][] = ['new', 'screening', 'underwriting', 'offer']

type InboxDeal = Pick<Deal, 'stage' | 'first_seen_at' | 'created_at' | 'watch_until' | 'looked_at' | 'buy_box_fit' | 'max_price' | 'asking_price'>
type OfferLite = Pick<DealOffer, 'deal_id' | 'status'>

/** Whole business days (Mon to Fri) from `fromIso` to `to`. */
export function businessDaysSince(fromIso: string | null, to = new Date()): number {
  if (!fromIso) return 0
  const start = new Date(fromIso)
  if (Number.isNaN(start.getTime())) return 0
  let days = 0
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate())
  const end = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  while (d < end) {
    d.setDate(d.getDate() + 1)
    const wd = d.getDay()
    if (wd !== 0 && wd !== 6) days++
  }
  return days
}

export function arrivedAt(d: Pick<Deal, 'first_seen_at' | 'created_at'>): string {
  return d.first_seen_at ?? d.created_at
}

export function isWatching(d: Pick<Deal, 'watch_until'>, todayIso: string): boolean {
  return !!d.watch_until && d.watch_until > todayIso
}

/** In the inbox: not yet decided, not on watch. */
export function inInbox(d: InboxDeal, todayIso: string): boolean {
  return INBOX_STAGES.includes(d.stage) && !isWatching(d, todayIso)
}

export function decisionLate(d: InboxDeal, now = new Date()): boolean {
  return INBOX_STAGES.includes(d.stage) && businessDaysSince(arrivedAt(d), now) > DECISION_DAYS
}

/** Offers that count as "we offered": anything that went out. */
export const LIVE_OFFER_STATUSES: DealOffer['status'][] = ['sent', 'countered', 'accepted']

export type OfferState = 'none' | 'drafted' | 'out'

export function offerState(dealId: string, offers: OfferLite[]): OfferState {
  const mine = offers.filter(o => o.deal_id === dealId)
  if (mine.some(o => LIVE_OFFER_STATUSES.includes(o.status))) return 'out'
  if (mine.some(o => o.status === 'draft')) return 'drafted'
  return 'none'
}

/**
 * Goes up to a full underwrite: we've done a fast look, the buy box says
 * it fits or nearly fits, and we haven't decided yet. Triage only; a
 * person still sends it up.
 */
export function triageUp(d: InboxDeal): boolean {
  return INBOX_STAGES.includes(d.stage) && !!d.looked_at && (d.buy_box_fit === 'fit' || d.buy_box_fit === 'near')
}

type UwLite = Pick<DealUnderwriting, 'deal_id' | 'kind' | 'status'>
export type FullUwState = 'none' | 'draft' | 'reviewed'

/** Where the deal's full underwrite stands. Only a reviewed full or IC case clears an LOI. */
export function fullUwState(dealId: string, uws: UwLite[]): FullUwState {
  const mine = uws.filter(u => u.deal_id === dealId && (u.kind === 'full' || u.kind === 'ic'))
  if (mine.some(u => u.status === 'reviewed')) return 'reviewed'
  if (mine.length) return 'draft'
  return 'none'
}

/** Ready for an LOI: reviewed full underwrite, a price, still open, no offer out. */
export function readyForLoi(d: InboxDeal & { id: string }, uws: UwLite[], offers: OfferLite[]): boolean {
  return OFFERABLE_STAGES.includes(d.stage) && fullUwState(d.id, uws) === 'reviewed'
    && d.max_price != null && d.max_price > 0 && offerState(d.id, offers) !== 'out'
}

/** Our max price as a share of the ask, e.g. 0.92. Null when either is missing. */
export function maxVsAsk(d: Pick<Deal, 'max_price' | 'asking_price'>): number | null {
  if (d.max_price == null || !d.asking_price) return null
  return d.max_price / d.asking_price
}
