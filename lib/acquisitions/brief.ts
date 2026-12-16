// Morning acquisitions brief: the inbox in one email to us. Built from
// the same rules as the Inbox page (lib/acquisitions/inbox) so the two
// always agree. Ink-conscious HTML: white, thin rules, no filled bands.
// It only ever goes to our own address; nothing here writes to brokers.

import type { CrmContact, Deal, DealOffer, DealUnderwriting } from '@/lib/supabase/types'
import { escHtml } from '@/lib/utils'
import {
  DECISION_DAYS, arrivedAt, businessDaysSince, decisionLate, fullUwState, inInbox, isWatching, readyForLoi, triageUp,
} from './inbox'
import { offerPriceFor } from './loi'
import { daysOverdue, touchDue, type CadenceDefaults } from './cadence'

export type BriefDeal = Deal & { broker: { full_name: string } | null }

export type Brief = {
  fresh: BriefDeal[]      // arrived since the previous business morning
  late: BriefDeal[]       // in the inbox past the decision window
  sendUp: BriefDeal[]     // fit or near fit, waiting to go to a full underwrite
  review: BriefDeal[]     // full underwrite drafted, waiting on a person's review
  ready: BriefDeal[]      // reviewed underwrite, no offer out
  due: BriefDeal[]        // offers due in the next 7 days
  calls: BriefContact[]   // brokers and investors due a touch
  toLook: number
}

export type BriefContact = Pick<CrmContact, 'id' | 'full_name' | 'types' | 'cadence_days' | 'last_contact_at' | 'created_at'>

const money = (n: number | null | undefined) =>
  n == null || !Number.isFinite(n) ? '—' : `$${Math.round(n).toLocaleString('en-US')}`

export function buildBrief(
  deals: BriefDeal[],
  offers: Pick<DealOffer, 'deal_id' | 'status'>[],
  uws: Pick<DealUnderwriting, 'deal_id' | 'kind' | 'status'>[],
  contacts: BriefContact[],
  cadence: CadenceDefaults,
  now = new Date(),
): Brief {
  const today = now.toISOString().slice(0, 10)
  const week = new Date(now.getTime() + 7 * 86_400_000).toISOString().slice(0, 10)
  // "New" means since the previous business morning, so Monday covers the weekend.
  const back = now.getDay() === 1 ? 3 : 1
  const since = new Date(now.getTime() - back * 86_400_000).toISOString()
  const look = deals.filter(d => inInbox(d, today) && d.buy_box_fit !== 'miss')
  return {
    fresh: deals.filter(d => arrivedAt(d) >= since).sort((a, b) => arrivedAt(b).localeCompare(arrivedAt(a))),
    late: look.filter(d => decisionLate(d, now)),
    sendUp: deals.filter(d => triageUp(d) && !isWatching(d, today))
      .sort((a, b) => (a.offers_due_date ?? '9999').localeCompare(b.offers_due_date ?? '9999')),
    review: deals.filter(d => d.stage === 'underwriting' && fullUwState(d.id, uws) === 'draft'),
    ready: deals.filter(d => !isWatching(d, today) && readyForLoi(d, uws, offers))
      .sort((a, b) => (a.offers_due_date ?? '9999').localeCompare(b.offers_due_date ?? '9999')),
    calls: contacts.filter(c => touchDue(c, cadence, today))
      .sort((a, b) => daysOverdue(b, cadence, today) - daysOverdue(a, cadence, today)).slice(0, 15),
    due: deals.filter(d => d.offers_due_date && d.offers_due_date >= today && d.offers_due_date <= week)
      .sort((a, b) => (a.offers_due_date as string).localeCompare(b.offers_due_date as string)),
    toLook: look.length,
  }
}

export function briefSubject(b: Brief): string {
  const bits = [`${b.fresh.length} new`, `${b.sendUp.length} to send up`]
  if (b.ready.length) bits.push(`${b.ready.length} ready for an LOI`)
  if (b.late.length) bits.push(`${b.late.length} late`)
  if (b.due.length) bits.push(`${b.due.length} offers due this week`)
  return `Acquisitions: ${bits.join(', ')}`
}

export function briefHtml(b: Brief, appUrl: string, roundTo: number, cadence: CadenceDefaults): string {
  const today = new Date().toISOString().slice(0, 10)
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
  const sendUp = table(['Deal', 'Ask', 'Fast-look max', 'Fit', 'Offers due'], b.sendUp.map(d => row([
    link(d), money(d.asking_price), money(d.max_price), fitLabel(d.buy_box_fit), escHtml(d.offers_due_date ?? ''),
  ])))
  const review = table(['Deal', 'Ask'], b.review.map(d => row([link(d), money(d.asking_price)])))
  const ready = table(['Deal', 'Ask', 'LOI price', 'Offers due'], b.ready.map(d => {
    const ours = offerPriceFor(d.max_price, d.asking_price, roundTo)
    const pct = ours && d.asking_price ? ` (${Math.round((ours / d.asking_price) * 100)}% of ask)` : ''
    return row([link(d), money(d.asking_price), `${money(ours)}${pct}`, escHtml(d.offers_due_date ?? '')])
  }))
  const calls = table(['Contact', 'Last touch', 'Overdue'], b.calls.map(c => row([
    `<a href="${escHtml(`${appUrl}/acquisitions/contacts/${c.id}`)}" style="color:#1d4ed8;text-decoration:none">${escHtml(c.full_name)}</a>`,
    escHtml(c.last_contact_at ? c.last_contact_at.slice(0, 10) : 'Never'),
    `${daysOverdue(c, cadence, today)} days`,
  ])))
  const due = table(['Deal', 'Offers due'], b.due.map(d => row([link(d), escHtml(d.offers_due_date ?? '')])))

  return `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:680px;color:#1e293b;background:#ffffff">
<p style="font-size:14px;margin:0 0 4px">${b.toLook} deal${b.toLook === 1 ? '' : 's'} waiting on a look, ${b.sendUp.length} that fit and wait to go to a full underwrite, ${b.ready.length} ready for an LOI.</p>
<p style="font-size:12px;color:#64748b;margin:0"><a href="${escHtml(`${appUrl}/acquisitions/inbox`)}" style="color:#1d4ed8">Open the inbox</a></p>
${section('Ready for an LOI: reviewed underwrite, no offer out', ready, 'Nothing ready for an LOI.')}
${section('Full underwrite drafted, waiting on review', review, 'No drafts waiting.')}
${section('Fit after a fast look: send up for a full underwrite', sendUp, 'Nothing waiting to go up.')}
${section(`Late: in the inbox more than ${DECISION_DAYS} business days`, late, 'Nothing late.')}
${section('Offers due in the next 7 days', due, 'No offer deadlines this week.')}
${section('New since the last brief', fresh, 'No new deals.')}
${section('Calls due: brokers and investors past their reach-out cadence', calls, 'Everyone is within their cadence.')}
</div>`
}
