// Morning acquisitions brief: the inbox in one email. Built from the
// same rules as the Inbox page (lib/acquisitions/inbox) so the two
// always agree. Ink-conscious HTML: white, thin rules, no filled bands.

import type { Deal, DealOffer } from '@/lib/supabase/types'
import { escHtml } from '@/lib/utils'
import { DECISION_DAYS, arrivedAt, businessDaysSince, decisionLate, inInbox, isWatching, offerState, worthAnOffer } from './inbox'
import { offerPriceFor } from './loi'

export type BriefDeal = Deal & { broker: { full_name: string } | null }

export type Brief = {
  fresh: BriefDeal[]      // arrived since the previous business morning
  late: BriefDeal[]       // in the inbox past the decision window
  push: BriefDeal[]       // work at some price, no offer out
  due: BriefDeal[]        // offers due in the next 7 days
  toLook: number
}

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : `$${Math.round(n).toLocaleString('en-US')}`

export function buildBrief(deals: BriefDeal[], offers: Pick<DealOffer, 'deal_id' | 'status'>[], now = new Date()): Brief {
  const today = now.toISOString().slice(0, 10)
  const week = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
  // "New" means since the previous business morning, so Monday covers the weekend.
  const back = now.getDay() === 1 ? 3 : 1
  const since = new Date(now.getTime() - back * 86_400_000).toISOString()
  const look = deals.filter(d => inInbox(d, today) && d.buy_box_fit !== 'miss')
  return {
    fresh: deals.filter(d => arrivedAt(d) >= since).sort((a, b) => arrivedAt(b).localeCompare(arrivedAt(a))),
    late: look.filter(d => decisionLate(d, now)),
    push: deals.filter(d => worthAnOffer(d) && offerState(d.id, offers) !== 'out' && !isWatching(d, today))
      .sort((a, b) => (a.offers_due_date ?? '9999').localeCompare(b.offers_due_date ?? '9999')),
    due: deals.filter(d => d.offers_due_date && d.offers_due_date >= today && d.offers_due_date <= week)
      .sort((a, b) => (a.offers_due_date as string).localeCompare(b.offers_due_date as string)),
    toLook: look.length,
  }
}

export function briefSubject(b: Brief): string {
  const bits = [`${b.fresh.length} new`, `${b.push.length} to offer on`]
  if (b.late.length) bits.push(`${b.late.length} late`)
  if (b.due.length) bits.push(`${b.due.length} offers due this week`)
  return `Acquisitions: ${bits.join(', ')}`
}

export function briefHtml(b: Brief, appUrl: string, roundTo: number): string {
  const link = (d: BriefDeal) =>
    `<a href="${escHtml(`${appUrl}/acquisitions/deals/${d.id}`)}" style="color:#1d4ed8;text-decoration:none">${escHtml(d.name)}</a>`
  const where = (d: BriefDeal) => escHtml([d.city, d.state].filter(Boolean).join(', '))
  const row = (cells: string[]) =>
    `<tr>${cells.map(c => `<td style="padding:6px 8px;border-top:1px solid #e2e8f0;vertical-align:top">${c}</td>`).join('')}</tr>`
  const table = (head: string[], rows: string[]) => rows.length === 0 ? '' :
    `<table style="width:100%;border-collapse:collapse;font-size:13px"><tr>${head.map(h => `<th style="text-align:left;padding:4px 8px;font-weight:600;color:#475569;font-size:12px">${h}</th>`).join('')}</tr>${rows.join('')}</table>`
  const section = (title: string, body: string, empty: string) =>
    `<h2 style="font-size:14px;margin:20px 0 6px;color:#0f172a;border-bottom:1px solid #cbd5e1;padding-bottom:4px">${title}</h2>${body || `<p style="color:#64748b;font-size:13px;margin:4px 0">${empty}</p>`}`
  const fitLabel = (f: Deal['buy_box_fit']) => (f === 'fit' ? 'Fits' : f === 'near' ? 'Close' : f === 'miss' ? 'Outside' : 'Not screened')

  const fresh = table(['Deal', 'Size', 'Ask', 'Fit', 'Broker'], b.fresh.map(d => row([
    `${link(d)}<div style="color:#64748b;font-size:12px">${where(d)}</div>`,
    d.units ? `${d.units} units` : '', money(d.asking_price), fitLabel(d.buy_box_fit), escHtml(d.broker?.full_name ?? ''),
  ])))
  const late = table(['Deal', 'In inbox', 'Ask'], b.late.map(d => row([
    link(d), `${businessDaysSince(arrivedAt(d))} business days`, money(d.asking_price),
  ])))
  const push = table(['Deal', 'Ask', 'Our price', 'Offers due'], b.push.map(d => {
    const ours = offerPriceFor(d.max_price, d.asking_price, roundTo)
    const pct = ours && d.asking_price ? ` (${Math.round((ours / d.asking_price) * 100)}% of ask)` : ''
    return row([link(d), money(d.asking_price), `${money(ours)}${pct}`, escHtml(d.offers_due_date ?? '')])
  }))
  const due = table(['Deal', 'Offers due'], b.due.map(d => row([link(d), escHtml(d.offers_due_date ?? '')])))

  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:680px;color:#1e293b;background:#ffffff">
<p style="font-size:14px;margin:0 0 4px">${b.toLook} deal${b.toLook === 1 ? '' : 's'} waiting on a look, ${b.push.length} that work for us with no offer out.</p>
<p style="font-size:12px;color:#64748b;margin:0"><a href="${escHtml(`${appUrl}/acquisitions/inbox`)}" style="color:#1d4ed8">Open the inbox</a></p>
${section('Offer push: these work at our price and have no offer out', push, 'Nothing waiting on an offer.')}
${section(`Late: in the inbox more than ${DECISION_DAYS} business days`, late, 'Nothing late.')}
${section('Offers due in the next 7 days', due, 'No offer deadlines this week.')}
${section('New since the last brief', fresh, 'No new deals.')}
</div>`
}
