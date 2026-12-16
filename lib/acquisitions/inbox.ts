// Inbox rules: which deals still need a look, which are late for a
// decision, and which fit but have no offer out. Pure functions so the
// inbox, the overview and the morning brief agree.

import type { Deal, DealOffer } from '@/lib/supabase/types'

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
 * Worth an offer: we've looked, our numbers give a price, the buy box
 * doesn't rule it out, and the deal is still open. Our price can be well
 * under the ask; the point is to put a number in front of every seller
 * whose deal works for us at some price.
 */
export function worthAnOffer(d: InboxDeal): boolean {
  return OFFERABLE_STAGES.includes(d.stage) && !!d.looked_at && d.max_price != null && d.max_price > 0 && d.buy_box_fit !== 'miss'
}

/** Our max price as a share of the ask, e.g. 0.92. Null when either is missing. */
export function maxVsAsk(d: Pick<Deal, 'max_price' | 'asking_price'>): number | null {
  if (d.max_price == null || !d.asking_price) return null
  return d.max_price / d.asking_price
}
