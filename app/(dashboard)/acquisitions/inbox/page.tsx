'use client'

// Acquisitions inbox: every deal that comes in, from any broker or the
// listing digest, until we send it up, put it on watch or pass. The goal
// is a real look at each one within two business days. Offers are not
// the default: deals that fit go up to a full underwrite, a person
// refines and reviews it, and only then does an LOI get drafted.
//
//   To look at   New and screening deals not on watch. A fast look is
//                the quick underwrite; saving one gives our max price
//                at the year 2 hurdle and the buy-box fit.
//   Underwrite   Deals that fit or nearly fit, waiting to be sent up;
//                deals in full underwrite (draft or reviewed); and
//                deals with a reviewed underwrite and no offer out,
//                which can get an LOI.
//   Watching     Deals put aside until a date (price, timing).
//   Outside box  Deals the buy box rules out, kept for the record.

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { addDays, format } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealOffer, DealUnderwriting } from '@/lib/supabase/types'
import { CONTACT_LITE_SELECT, type ContactLite } from '@/lib/acquisitions/contacts'
import { cn, formatCurrency, formatDateShort, todayISO } from '@/lib/utils'
import { EmptyState } from '@/components/ui/empty-state'
import { Modal } from '@/components/ui/modal'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { FitBadge } from '@/components/acquisitions/badges'
import { AddDealModal } from '@/components/acquisitions/add-deal-modal'
import { QuickUwModal } from '@/components/acquisitions/underwriting-section'
import { hurdleFrom, loadBuyBoxes, loadUwDefaults } from '@/lib/acquisitions/data'
import { FALLBACK_UW_DEFAULTS, type UwDefaults } from '@/lib/acquisitions/underwriting'
import { FALLBACK_LOI_DEFAULTS, loadLoiDefaults, offerPriceFor, type LoiDefaults } from '@/lib/acquisitions/loi'
import {
  DECISION_DAYS, arrivedAt, businessDaysSince, decisionLate, fullUwState, inInbox, isWatching, maxVsAsk, offerState,
  readyForLoi, triageUp, type FullUwState, type OfferState,
} from '@/lib/acquisitions/inbox'
import { PASS_REASONS, STAGE_LABEL, type PassReason } from '@/lib/acquisitions/vocab'
import { ArrowUpCircle, Calculator, Clock, Eye, Mail, FileSignature, Inbox as InboxIcon, Plus, ThumbsUp, XCircle } from 'lucide-react'

const ROW_SELECT = '*, broker:crm_contacts!deals_broker_id_fkey(id, full_name), deal_sources(count)'
type Row = Deal & { broker: { id: string; full_name: string } | null; deal_sources: { count: number }[] }
type Tab = 'look' | 'underwrite' | 'watch' | 'outside'
type UwLite = Pick<DealUnderwriting, 'deal_id' | 'kind' | 'status'>

const TABS: { key: Tab; label: string }[] = [
  { key: 'look', label: 'To look at' },
  { key: 'underwrite', label: 'Underwrite' },
  { key: 'watch', label: 'Watching' },
  { key: 'outside', label: 'Outside the box' },
]

export default function InboxPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
      <InboxInner />
    </Suspense>
  )
}

function InboxInner() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const tab = (TABS.some(t => t.key === params.get('tab')) ? params.get('tab') : 'look') as Tab

  const [rows, setRows] = useState<Row[]>([])
  const [offers, setOffers] = useState<Pick<DealOffer, 'deal_id' | 'status'>[]>([])
  const [uws, setUws] = useState<UwLite[]>([])
  const [contacts, setContacts] = useState<ContactLite[]>([])
  const [markets, setMarkets] = useState<string[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [hurdle, setHurdle] = useState(6)
  const [uwDefaults, setUwDefaults] = useState<UwDefaults>(FALLBACK_UW_DEFAULTS)
  const [loi, setLoi] = useState<LoiDefaults>(FALLBACK_LOI_DEFAULTS)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [looking, setLooking] = useState<{ deal: Row; previous: DealUnderwriting | null } | null>(null)
  const [passing, setPassing] = useState<Row | null>(null)
  const [watching, setWatching] = useState<Row | null>(null)
  const [sending, setSending] = useState(false)
  const [brief, setBrief] = useState<{ subject: string; html: string } | null>(null)

  const fetchAll = useCallback(async () => {
    const [dRes, oRes, uRes, cRes, boxes, uw, loiD, auth] = await Promise.all([
      supabase.from('deals').select(ROW_SELECT).in('stage', ['new', 'screening', 'underwriting', 'offer'])
        .order('first_seen_at', { ascending: false, nullsFirst: false }),
      supabase.from('deal_offers').select('deal_id, status'),
      supabase.from('deal_underwritings').select('deal_id, kind, status').in('kind', ['full', 'ic']),
      supabase.from('crm_contacts').select(CONTACT_LITE_SELECT).order('full_name'),
      loadBuyBoxes(supabase),
      loadUwDefaults(supabase),
      loadLoiDefaults(supabase),
      supabase.auth.getUser(),
    ])
    const firstErr = dRes.error ?? uRes.error
    if (firstErr) {
      if (isSchemaGapError(firstErr)) setSchemaGap(firstErr)
      else toast('Could not load the inbox', { tone: 'error' })
      setLoading(false)
      return
    }
    const ds = (dRes.data ?? []) as unknown as Row[]
    setRows(ds)
    setOffers((oRes.data ?? []) as Pick<DealOffer, 'deal_id' | 'status'>[])
    setUws((uRes.data ?? []) as UwLite[])
    setContacts((cRes.data ?? []) as unknown as ContactLite[])
    setHurdle(hurdleFrom(boxes))
    setUwDefaults(uw)
    setLoi(loiD)
    const m = new Set<string>()
    boxes.forEach(b => b.markets.forEach(x => m.add(x)))
    ds.forEach(d => { if (d.market) m.add(d.market) })
    setMarkets(Array.from(m).sort())
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase])

  useEffect(() => { void fetchAll() }, [fetchAll])

  const today = todayISO()
  const toLook = rows.filter(d => inInbox(d, today) && d.buy_box_fit !== 'miss')
  const outside = rows.filter(d => inInbox(d, today) && d.buy_box_fit === 'miss')
  const watchingRows = rows.filter(d => isWatching(d, today))
  // Underwrite tab: fits waiting to be sent up, deals in full underwrite,
  // and deals cleared for an LOI.
  const sendUp = rows.filter(d => triageUp(d) && !isWatching(d, today))
  const inUw = rows.filter(d => (d.stage === 'underwriting' || d.stage === 'offer') && !isWatching(d, today))
  const ready = inUw.filter(d => readyForLoi(d, uws, offers))
  const uwRows = [...sendUp, ...inUw]
  const late = toLook.filter(d => decisionLate(d))
  const dueSoon = rows.filter(d => d.offers_due_date && d.offers_due_date >= today && d.offers_due_date <= format(addDays(new Date(), 7), 'yyyy-MM-dd'))

  const counts: Record<Tab, number> = { look: toLook.length, underwrite: uwRows.length, watch: watchingRows.length, outside: outside.length }
  // Late deals first, then the newest.
  const lookSorted = [...toLook].sort((a, b) => Number(decisionLate(b)) - Number(decisionLate(a)) || arrivedAt(b).localeCompare(arrivedAt(a)))
  // Ready for an LOI first, then in underwrite, then waiting to go up; offer dates break ties.
  const uwRank = (d: Row) => readyForLoi(d, uws, offers) ? 0 : (d.stage === 'underwriting' || d.stage === 'offer') ? 1 : 2
  const uwSorted = [...uwRows].sort((a, b) => uwRank(a) - uwRank(b)
    || (a.offers_due_date ?? '9999').localeCompare(b.offers_due_date ?? '9999') || (maxVsAsk(b) ?? 0) - (maxVsAsk(a) ?? 0))

  function setTab(t: Tab) {
    const q = new URLSearchParams(params.toString())
    if (t === 'look') q.delete('tab'); else q.set('tab', t)
    router.replace(`/acquisitions/inbox${q.toString() ? `?${q}` : ''}`)
  }

  async function update(d: Row, fields: Partial<Deal>, msg: string) {
    const { error } = await supabase.from('deals').update(fields).eq('id', d.id)
    if (error) { toast('Could not save', { tone: 'error' }); return }
    toast(msg)
    await fetchAll()
  }

  async function openLook(d: Row) {
    const { data } = await supabase.from('deal_underwritings').select('*').eq('deal_id', d.id).eq('is_current', true).maybeSingle()
    setLooking({ deal: d, previous: (data ?? null) as DealUnderwriting | null })
  }

  async function draftLoi(d: Row) {
    if (fullUwState(d.id, uws) !== 'reviewed') {
      toast('An LOI waits on a reviewed full underwrite', { tone: 'error' })
      return
    }
    // The LOI page fills its terms from the reviewed underwrite and the
    // LOI defaults, and saves the draft offer itself.
    router.push(`/acquisitions/deals/${d.id}/loi`)
  }

  // Preview only: nothing is emailed from here.
  async function previewBrief() {
    setSending(true)
    const res = await fetch('/api/acquisitions/brief?preview=1', { method: 'POST' })
    const body = await res.json().catch(() => ({}))
    setSending(false)
    if (!res.ok) { toast(body.error ?? 'Could not build the brief', { tone: 'error' }); return }
    setBrief({ subject: String(body.subject ?? ''), html: String(body.html ?? '') })
  }

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="page-title">Inbox</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Every deal gets a look within {DECISION_DAYS} business days. Deals that fit go to a full underwrite before any offer.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => void previewBrief()} disabled={sending} className="btn-secondary" title="The morning brief: late decisions, deals to send up, underwrites, offers due and calls due">
            <Mail size={14} />{sending ? 'Building…' : 'Morning brief'}
          </button>
          <button onClick={() => setShowAdd(true)} className="btn-primary"><Plus size={14} />Add a deal</button>
        </div>
      </div>

      {schemaGap && <SchemaGapNotice error={schemaGap} detail="The inbox needs migration 0035. Nothing has been lost." />}

      {!schemaGap && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
            <Stat label="To look at" value={toLook.length} onClick={() => setTab('look')} />
            <Stat label={`Late, over ${DECISION_DAYS} business days`} value={late.length} tone={late.length ? 'bad' : undefined} onClick={() => setTab('look')} />
            <Stat label="Fit, send to full underwrite" value={sendUp.length} tone={sendUp.length ? 'warn' : undefined} onClick={() => setTab('underwrite')} />
            <Stat label={`In underwrite · ${ready.length} ready for an LOI`} value={inUw.length} onClick={() => setTab('underwrite')} />
            <Stat label="Offers due in 7 days" value={dueSoon.length} tone={dueSoon.length ? 'warn' : undefined} onClick={() => setTab('underwrite')} />
          </div>

          <div className="flex gap-1 border-b border-slate-200">
            {TABS.map(t => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={cn('px-3 py-2 text-sm -mb-px border-b-2',
                  tab === t.key ? 'border-slate-900 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800')}>
                {t.label} <span className="text-xs text-slate-400">{counts[t.key]}</span>
              </button>
            ))}
          </div>

          {loading ? <div className="text-sm text-slate-400">Loading…</div> : (
            <>
              {tab === 'look' && (
                lookSorted.length === 0
                  ? <EmptyState icon={<InboxIcon size={36} />} title="Nothing waiting" hint="New deals from brokers and the listing digest land here." />
                  : <DealTable rows={lookSorted} offers={offers} hurdle={hurdle} mode="look"
                      uws={uws} onLook={openLook} onPursue={d => void update(d, { stage: 'underwriting', watch_until: null }, `${d.name} sent to full underwrite`)}
                      onWatch={setWatching} onPass={setPassing} onDraft={draftLoi} />
              )}
              {tab === 'underwrite' && (
                uwSorted.length === 0
                  ? <EmptyState icon={<FileSignature size={36} />} title="Nothing in underwrite"
                      hint="Deals that fit or nearly fit after a fast look show here to send up for a full underwrite." />
                  : <DealTable rows={uwSorted} offers={offers} hurdle={hurdle} mode="underwrite" loi={loi}
                      uws={uws} onLook={openLook} onPursue={d => void update(d, { stage: 'underwriting', watch_until: null }, `${d.name} sent to full underwrite`)}
                      onWatch={setWatching} onPass={setPassing} onDraft={draftLoi} />
              )}
              {tab === 'watch' && (
                watchingRows.length === 0
                  ? <EmptyState icon={<Eye size={36} />} title="Nothing on watch" hint="Put a deal on watch when the price or timing is off. It comes back on the date you pick." />
                  : <DealTable rows={watchingRows} offers={offers} hurdle={hurdle} mode="watch"
                      uws={uws} onLook={openLook} onPursue={d => void update(d, { watch_until: null }, `${d.name} is back in the inbox`)}
                      onWatch={setWatching} onPass={setPassing} onDraft={draftLoi} />
              )}
              {tab === 'outside' && (
                outside.length === 0
                  ? <EmptyState icon={<XCircle size={36} />} title="Nothing outside the box" hint="Deals the buy box rules out wait here for a quick pass." />
                  : <DealTable rows={outside} offers={offers} hurdle={hurdle} mode="outside"
                      uws={uws} onLook={openLook} onPursue={d => void update(d, { stage: 'underwriting' }, `${d.name} sent to full underwrite`)}
                      onWatch={setWatching} onPass={setPassing} onDraft={draftLoi} />
              )}
            </>
          )}
        </>
      )}

      {showAdd && (
        <AddDealModal contacts={contacts} userId={userId} markets={markets} onClose={() => setShowAdd(false)}
          onSaved={(id, merged) => { setShowAdd(false); if (!merged) toast('Added to the inbox'); void fetchAll(); void id }} />
      )}

      {looking && (
        <QuickUwModal deal={looking.deal} defaults={uwDefaults} hurdle={hurdle} userId={userId} previous={looking.previous}
          onClose={() => setLooking(null)}
          onSaved={async () => {
            const d = looking.deal
            if (d.stage === 'new') await supabase.from('deals').update({ stage: 'screening' }).eq('id', d.id)
            setLooking(null)
            await fetchAll()
          }} />
      )}

      {brief && (
        <Modal title={brief.subject || 'Morning brief'} onClose={() => setBrief(null)} maxWidth="2xl">
          <iframe title="Morning brief" srcDoc={brief.html} sandbox="" className="w-full h-[70vh] border-0 bg-white" />
        </Modal>
      )}

      {passing && <PassModal deal={passing} onClose={() => setPassing(null)}
        onPass={async (reason, note) => {
          const d = passing
          setPassing(null)
          await update(d, { stage: 'passed', pass_reason: reason, pass_note: note || null, watch_until: null }, `Passed on ${d.name}`)
        }} />}

      {watching && <WatchModal deal={watching} onClose={() => setWatching(null)}
        onWatch={async (until, note) => {
          const d = watching
          setWatching(null)
          const fields: Partial<Deal> = { watch_until: until }
          if (note) fields.next_step = note
          await update(d, fields, `${d.name} is on watch until ${formatDateShort(until)}`)
        }} />}
    </div>
  )
}

function Stat({ label, value, tone, onClick }: { label: string; value: number; tone?: 'bad' | 'warn'; onClick: () => void }) {
  return (
    <button onClick={onClick} className="card px-4 py-3 text-left hover:border-slate-300">
      <div className={cn('text-2xl font-semibold tabular-nums', tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : 'text-slate-900')}>{value}</div>
      <div className="text-xs text-slate-500">{label}</div>
    </button>
  )
}

const OFFER_LABEL: Record<OfferState, string> = { none: 'No offer', drafted: 'LOI drafted', out: 'Offer out' }
const UW_LABEL: Record<FullUwState, string> = { none: 'Not started', draft: 'Draft, needs review', reviewed: 'Reviewed' }

function DealTable({ rows, offers, uws, hurdle, mode, loi, onLook, onPursue, onWatch, onPass, onDraft }: {
  rows: Row[]
  offers: Pick<DealOffer, 'deal_id' | 'status'>[]
  uws: UwLite[]
  hurdle: number
  mode: Tab
  loi?: LoiDefaults
  onLook: (d: Row) => void
  onPursue: (d: Row) => void
  onWatch: (d: Row) => void
  onPass: (d: Row) => void
  onDraft: (d: Row) => void
}) {
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
            <th className="px-3 py-2 font-medium">Property</th>
            <th className="px-3 py-2 font-medium">Ask</th>
            <th className="px-3 py-2 font-medium">Our max at {hurdle}%</th>
            <th className="px-3 py-2 font-medium">{mode === 'underwrite' ? 'Full underwrite' : 'Broker'}</th>
            <th className="px-3 py-2 font-medium">{mode === 'watch' ? 'Watch until' : 'In inbox'}</th>
            <th className="px-3 py-2 font-medium text-right">Decide</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-50">
          {rows.map(d => {
            const days = businessDaysSince(arrivedAt(d))
            const lateNow = decisionLate(d)
            const ratio = maxVsAsk(d)
            const sources = d.deal_sources?.[0]?.count ?? 0
            const state = offerState(d.id, offers)
            const ourPrice = loi ? offerPriceFor(d.max_price, d.asking_price, loi.price_round_to) : null
            const uwState = fullUwState(d.id, uws)
            const sentUp = d.stage === 'underwriting' || d.stage === 'offer'
            const canLoi = readyForLoi(d, uws, offers)
            return (
              <tr key={d.id} className="align-top">
                <td className="px-3 py-2.5">
                  <Link href={`/acquisitions/deals/${d.id}`} className="font-medium text-slate-900 hover:underline">{d.name}</Link>
                  <div className="text-xs text-slate-500">
                    {[d.city && `${d.city}${d.state ? `, ${d.state}` : ''}`, d.units && `${d.units} units`, d.year_built && `built ${d.year_built}`].filter(Boolean).join(' · ')}
                  </div>
                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                    <FitBadge fit={d.buy_box_fit} className="text-[10px]" />
                    {d.stage !== 'new' && <span className="text-[10px] text-slate-500 border border-slate-200 rounded px-1.5 py-0.5">{STAGE_LABEL[d.stage]}</span>}
                    {sources > 1 && <span className="text-[10px] text-slate-500 border border-slate-200 rounded px-1.5 py-0.5">{sources} sources</span>}
                  </div>
                </td>
                <td className="px-3 py-2.5 tabular-nums">
                  {d.asking_price ? formatCurrency(d.asking_price) : <span className="text-slate-400">Unpriced</span>}
                  {d.price_per_unit ? <div className="text-xs text-slate-500">{formatCurrency(d.price_per_unit)}/door</div> : null}
                </td>
                <td className="px-3 py-2.5 tabular-nums">
                  {d.max_price ? (
                    <>
                      {formatCurrency(d.max_price)}
                      <div className="text-xs text-slate-500">
                        {d.units ? `${formatCurrency(Math.round(d.max_price / d.units))}/door` : ''}
                        {ratio != null && (
                          <span className={cn('ml-1', ratio >= 1 ? 'text-green-700' : ratio >= 0.9 ? 'text-amber-600' : 'text-slate-500')}>
                            {ratio >= 1 ? 'at or over ask' : `${Math.round(ratio * 100)}% of ask`}
                          </span>
                        )}
                      </div>
                    </>
                  ) : d.looked_at && d.year2_coc != null ? (
                    <span className="text-xs text-red-600">No price meets {hurdle}%</span>
                  ) : <span className="text-xs text-slate-400">Not looked at</span>}
                </td>
                <td className="px-3 py-2.5 text-xs text-slate-600">
                  {mode === 'underwrite' ? (
                    sentUp ? (
                      <>
                        <div className={cn('text-sm', uwState === 'reviewed' ? 'text-green-700' : uwState === 'draft' ? 'text-amber-700' : 'text-slate-900')}>{UW_LABEL[uwState]}</div>
                        {uwState === 'reviewed' && <div>{state === 'none' ? (ourPrice ? `LOI at ${formatCurrency(ourPrice)}` : 'No price at the hurdle') : OFFER_LABEL[state]}</div>}
                      </>
                    ) : <div className="text-sm text-slate-900">Waiting to be sent up</div>
                  ) : d.broker ? (
                    <Link href={`/acquisitions/contacts/${d.broker.id}`} className="hover:underline">{d.broker.full_name}</Link>
                  ) : <span className="text-slate-400">None</span>}
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {mode === 'watch' ? (
                    <span className="text-slate-600">{formatDateShort(d.watch_until)}</span>
                  ) : (
                    <span className={cn('flex items-center gap-1', lateNow ? 'text-red-600 font-medium' : 'text-slate-600')}>
                      <Clock size={11} />{days === 0 ? 'Today' : `${days} business day${days === 1 ? '' : 's'}`}
                    </span>
                  )}
                  {d.offers_due_date && <div className="text-amber-700 mt-0.5">Offers due {formatDateShort(d.offers_due_date)}</div>}
                </td>
                <td className="px-3 py-2.5">
                  <div className="flex items-center justify-end gap-1 flex-wrap">
                    {canLoi && (
                      <button onClick={() => onDraft(d)} className="btn-primary !py-1 !px-2 text-xs"><FileSignature size={12} />{state === 'drafted' ? 'Open LOI' : 'Draft LOI'}</button>
                    )}
                    {sentUp && !canLoi && (
                      <Link href={`/acquisitions/deals/${d.id}#underwriting`} className="btn-secondary !py-1 !px-2 text-xs">
                        <Calculator size={12} />{uwState === 'none' ? 'Start underwrite' : 'Open underwrite'}
                      </Link>
                    )}
                    {!sentUp && (
                      <button onClick={() => onLook(d)} className="btn-secondary !py-1 !px-2 text-xs"><Calculator size={12} />{d.looked_at ? 'Look again' : 'Fast look'}</button>
                    )}
                    {mode === 'watch' ? (
                      <button onClick={() => onPursue(d)} className="btn-secondary !py-1 !px-2 text-xs" title="Back to the inbox"><ThumbsUp size={12} />Unwatch</button>
                    ) : (d.stage === 'new' || d.stage === 'screening') && (
                      <button onClick={() => onPursue(d)} className={cn(mode === 'underwrite' ? 'btn-primary' : 'btn-secondary', '!py-1 !px-2 text-xs')} title="Send up for a full underwrite">
                        <ArrowUpCircle size={12} />Full underwrite
                      </button>
                    )}
                    {mode !== 'watch' && <button onClick={() => onWatch(d)} className="btn-secondary !py-1 !px-2 text-xs"><Eye size={12} />Watch</button>}
                    <button onClick={() => onPass(d)} className="btn-secondary !py-1 !px-2 text-xs"><XCircle size={12} />Pass</button>
                  </div>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function PassModal({ deal, onClose, onPass }: { deal: Row; onClose: () => void; onPass: (reason: PassReason, note: string) => void }) {
  const [reason, setReason] = useState<PassReason>(deal.buy_box_fit === 'miss' ? 'market' : 'price')
  const [note, setNote] = useState('')
  return (
    <Modal title={`Pass on ${deal.name}`} onClose={onClose} maxWidth="md">
      <div className="p-6 space-y-3">
        <div>
          <label className="label">Why</label>
          <select value={reason} onChange={e => setReason(e.target.value as PassReason)} className="input">
            {PASS_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Note (optional)</label>
          <input value={note} onChange={e => setNote(e.target.value)} className="input" placeholder="e.g. Ask is 30% over our number" />
        </div>
        <p className="text-xs text-slate-500">Pass reasons build the record of which markets and brokers fit us.</p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={() => onPass(reason, note.trim())} className="btn-primary">Pass</button>
        </div>
      </div>
    </Modal>
  )
}

function WatchModal({ deal, onClose, onWatch }: { deal: Row; onClose: () => void; onWatch: (until: string, note: string) => void }) {
  const [until, setUntil] = useState(format(addDays(new Date(), 30), 'yyyy-MM-dd'))
  const [note, setNote] = useState('')
  const quick = [14, 30, 60, 90]
  return (
    <Modal title={`Watch ${deal.name}`} onClose={onClose} maxWidth="md">
      <div className="p-6 space-y-3">
        <p className="text-sm text-slate-600">It leaves the inbox and comes back on this date.</p>
        <div className="flex gap-2 flex-wrap">
          {quick.map(n => (
            <button key={n} type="button" onClick={() => setUntil(format(addDays(new Date(), n), 'yyyy-MM-dd'))} className="btn-secondary !py-1 text-xs">{n} days</button>
          ))}
        </div>
        <div>
          <label className="label">Until</label>
          <input type="date" value={until} onChange={e => setUntil(e.target.value)} className="input" />
        </div>
        <div>
          <label className="label">What would change our mind (optional)</label>
          <input value={note} onChange={e => setNote(e.target.value)} className="input" placeholder="e.g. Price cut below $4M" />
        </div>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={() => until && onWatch(until, note.trim())} className="btn-primary">Watch</button>
        </div>
      </div>
    </Modal>
  )
}
