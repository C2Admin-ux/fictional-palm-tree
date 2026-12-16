'use client'

// Acquisitions overview: what a CIO checks first each morning. Deadlines
// in the next 30 days across every live deal (contract dates, offer due
// dates, next steps and open checklist items), the equity still to raise
// on deals at offer or under contract, the live pipeline by stage, and
// what the last 90 days of sourcing turned into.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { differenceInCalendarDays, parseISO, subDays } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal } from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { FitBadge, StageBadge } from '@/components/acquisitions/badges'
import { InboxStrip } from '@/components/acquisitions/inbox-strip'
import { DEAL_STAGES, KEY_DATES, LIVE_STAGES, PASS_REASONS, labelOf, type DealStage } from '@/lib/acquisitions/vocab'
import { AlertTriangle, CalendarClock, PiggyBank } from 'lucide-react'

type DealRow = Pick<Deal,
  'id' | 'name' | 'stage' | 'units' | 'asking_price' | 'buy_box_fit' | 'year2_coc' | 'created_at' | 'pass_reason'
  | 'next_step' | 'next_step_date' | 'offers_due_date' | 'equity_target' | 'equity_required'
  | 'psa_date' | 'dd_end_date' | 'hard_date' | 'financing_deadline' | 'closing_date' | 'broker_id'>
  & { broker: { id: string; full_name: string } | null }

type ChecklistRow = { id: string; title: string; due_date: string; deal_id: string; deals: { name: string; stage: DealStage } | null }
type CapitalRow = { deal_id: string; commitment: number | null; commitment_status: string | null }

type Deadline = { key: string; date: string; dealId: string; dealName: string; what: string; kind: 'contract' | 'offer' | 'step' | 'checklist' | 'investor' }
type FollowUpRow = { id: string; deal_id: string; follow_up_date: string; crm_contacts: { full_name: string } | null }

// A long column list makes the typed select parser recurse too deep; '*' keeps it simple.
const DEAL_COLS = '*, broker:crm_contacts!deals_broker_id_fkey(id, full_name)'

export default function AcquisitionsOverviewPage() {
  const supabase = useMemo(() => createClient(), [])
  const [deals, setDeals] = useState<DealRow[]>([])
  const [checklist, setChecklist] = useState<ChecklistRow[]>([])
  const [capital, setCapital] = useState<CapitalRow[]>([])
  const [followUps, setFollowUps] = useState<FollowUpRow[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)

  const fetchAll = useCallback(async () => {
    const horizon = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)
    const [dRes, cRes, kRes, fRes] = await Promise.all([
      supabase.from('deals').select(DEAL_COLS).order('created_at', { ascending: false }),
      supabase.from('deal_checklist_items').select('id, title, due_date, deal_id, deals(name, stage)')
        .is('done_at', null).not('due_date', 'is', null).lte('due_date', horizon).order('due_date'),
      supabase.from('deal_contacts').select('deal_id, commitment, commitment_status').in('role', ['equity_partner', 'investor']),
      // Investor follow-ups (0034); an error just means the column isn't there yet.
      supabase.from('deal_contacts').select('id, deal_id, follow_up_date, crm_contacts(full_name)')
        .in('role', ['equity_partner', 'investor']).not('follow_up_date', 'is', null).lte('follow_up_date', horizon)
        .or('commitment_status.is.null,commitment_status.not.in.(funded,declined)').order('follow_up_date'),
    ])
    if (dRes.error) {
      if (isSchemaGapError(dRes.error)) setSchemaGap(dRes.error)
      setLoading(false)
      return
    }
    setDeals((dRes.data ?? []) as unknown as DealRow[])
    setChecklist(cRes.error ? [] : (cRes.data ?? []) as unknown as ChecklistRow[])
    setCapital(kRes.error ? [] : (kRes.data ?? []) as CapitalRow[])
    setFollowUps(fRes.error ? [] : (fRes.data ?? []) as unknown as FollowUpRow[])
    if (cRes.error && isSchemaGapError(cRes.error)) setSchemaGap(cRes.error)
    setLoading(false)
  }, [supabase])

  useEffect(() => { void fetchAll() }, [fetchAll])

  const live = useMemo(() => deals.filter(d => LIVE_STAGES.includes(d.stage)), [deals])

  const deadlines = useMemo(() => {
    const out: Deadline[] = []
    const today = new Date()
    const within = (iso: string | null) => iso != null && differenceInCalendarDays(parseISO(iso), today) <= 30
    for (const d of live) {
      for (const k of KEY_DATES) {
        const v = d[k.key]
        // Contract dates matter once there's a contract; before that they're guesses.
        if (v && within(v) && (d.stage === 'under_contract' || d.stage === 'offer') && differenceInCalendarDays(parseISO(v), today) >= -7) {
          out.push({ key: `${d.id}-${k.key}`, date: v, dealId: d.id, dealName: d.name, what: k.label, kind: 'contract' })
        }
      }
      if (d.offers_due_date && within(d.offers_due_date) && differenceInCalendarDays(parseISO(d.offers_due_date), today) >= -3) {
        out.push({ key: `${d.id}-offers`, date: d.offers_due_date, dealId: d.id, dealName: d.name, what: 'Offers due', kind: 'offer' })
      }
      if (d.next_step_date && within(d.next_step_date)) {
        out.push({ key: `${d.id}-step`, date: d.next_step_date, dealId: d.id, dealName: d.name, what: d.next_step || 'Next step', kind: 'step' })
      }
    }
    for (const c of checklist) {
      if (!c.deals || (!LIVE_STAGES.includes(c.deals.stage) && c.deals.stage !== 'closed')) continue
      out.push({ key: c.id, date: c.due_date, dealId: c.deal_id, dealName: c.deals.name, what: c.title, kind: 'checklist' })
    }
    for (const f of followUps) {
      const d = live.find(x => x.id === f.deal_id)
      if (!d) continue
      out.push({ key: f.id, date: f.follow_up_date, dealId: d.id, dealName: d.name, what: `Follow up with ${f.crm_contacts?.full_name ?? 'investor'}`, kind: 'investor' })
    }
    return out.sort((a, b) => a.date.localeCompare(b.date))
  }, [live, checklist, followUps])

  const equity = useMemo(() => live
    .filter(d => d.stage === 'offer' || d.stage === 'under_contract')
    .map(d => {
      const rows = capital.filter(c => c.deal_id === d.id)
      const sum = (statuses: string[]) => rows.filter(r => r.commitment_status && statuses.includes(r.commitment_status)).reduce((s, r) => s + (r.commitment ?? 0), 0)
      return { deal: d, target: d.equity_target ?? d.equity_required, committed: sum(['committed', 'funded']), soft: sum(['soft_circled']) }
    }), [live, capital])

  const recent = useMemo(() => {
    const since = subDays(new Date(), 90).toISOString()
    const r = deals.filter(d => d.created_at >= since)
    const reasons = new Map<string, number>()
    for (const d of r) if (d.stage === 'passed' && d.pass_reason) reasons.set(d.pass_reason, (reasons.get(d.pass_reason) ?? 0) + 1)
    const brokers = new Map<string, { id: string; name: string; n: number; fits: number }>()
    for (const d of r) if (d.broker) {
      const b = brokers.get(d.broker.id) ?? { id: d.broker.id, name: d.broker.full_name, n: 0, fits: 0 }
      b.n++
      if (d.buy_box_fit === 'fit') b.fits++
      brokers.set(d.broker.id, b)
    }
    return {
      added: r.length,
      fit: r.filter(d => d.buy_box_fit === 'fit').length,
      near: r.filter(d => d.buy_box_fit === 'near').length,
      offers: r.filter(d => ['offer', 'under_contract', 'closed'].includes(d.stage)).length,
      contract: r.filter(d => ['under_contract', 'closed'].includes(d.stage)).length,
      reasons: Array.from(reasons.entries()).sort((a, b) => b[1] - a[1]).slice(0, 5),
      brokers: Array.from(brokers.values()).sort((a, b) => b.n - a.n).slice(0, 5),
    }
  }, [deals])

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions overview needs migrations 0031 and 0033. Nothing has been lost." />
    </div>
  )

  const overdue = deadlines.filter(d => differenceInCalendarDays(parseISO(d.date), new Date()) < 0).length

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="page-title">Acquisitions overview</h1>
        <p className="text-sm text-slate-500 mt-1">
          {live.length} live deal{live.length === 1 ? '' : 's'} · {deadlines.length} deadline{deadlines.length === 1 ? '' : 's'} in the next 30 days
          {overdue > 0 && <span className="text-red-600"> · {overdue} overdue</span>}
        </p>
      </div>

      <InboxStrip />

      {/* Pipeline by stage */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {DEAL_STAGES.filter(s => LIVE_STAGES.includes(s.key)).map(s => {
          const inStage = live.filter(d => d.stage === s.key)
          const units = inStage.reduce((n, d) => n + (d.units ?? 0), 0)
          const value = inStage.reduce((n, d) => n + (d.asking_price ?? 0), 0)
          return (
            <Link key={s.key} href="/acquisitions" className="card p-3 hover:border-blue-200">
              <div className="text-xs text-slate-500">{s.label}</div>
              <div className="text-xl font-semibold text-slate-900">{inStage.length}</div>
              <div className="text-[11px] text-slate-400">{units.toLocaleString()} units{value > 0 && <> · {formatCurrency(value, true)}</>}</div>
            </Link>
          )
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Deadlines */}
        <section className="card p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><CalendarClock size={14} />Next 30 days</h2>
          {deadlines.length === 0 ? (
            <p className="text-sm text-slate-400">Nothing due. Contract dates, offer deadlines, next steps, checklist items and investor follow-ups show here as they come up.</p>
          ) : (
            <ul className="divide-y divide-slate-50">
              {deadlines.map(d => {
                const days = differenceInCalendarDays(parseISO(d.date), new Date())
                return (
                  <li key={d.key} className="py-1.5 flex items-center gap-3 text-sm">
                    <span className={cn('w-24 flex-shrink-0 text-xs tabular-nums', days < 0 ? 'text-red-600 font-medium' : days <= 7 ? 'text-amber-600' : 'text-slate-500')}>
                      {days < 0 ? <span className="flex items-center gap-1"><AlertTriangle size={11} />{formatDate(d.date)}</span> : formatDate(d.date)}
                    </span>
                    <span className="flex-1 min-w-0 truncate text-slate-800">{d.what}</span>
                    <Link href={`/acquisitions/deals/${d.dealId}`} className="text-xs text-blue-600 hover:underline truncate max-w-[12rem]">{d.dealName}</Link>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {/* Equity */}
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2 flex items-center gap-1.5"><PiggyBank size={14} />Equity to raise</h2>
          {equity.length === 0 ? (
            <p className="text-sm text-slate-400">No deals at offer or under contract.</p>
          ) : (
            <ul className="space-y-3">
              {equity.map(e => {
                const pctC = e.target ? Math.min(100, (e.committed / e.target) * 100) : 0
                const pctS = e.target ? Math.min(100 - pctC, (e.soft / e.target) * 100) : 0
                return (
                  <li key={e.deal.id}>
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <Link href={`/acquisitions/deals/${e.deal.id}`} className="font-medium text-slate-800 hover:text-blue-600 truncate">{e.deal.name}</Link>
                      <StageBadge stage={e.deal.stage} className="text-[10px]" />
                    </div>
                    {e.target ? (
                      <>
                        <div className="h-1.5 rounded-full bg-slate-100 overflow-hidden flex mt-1">
                          <div className="bg-green-500" style={{ width: `${pctC}%` }} />
                          <div className="bg-green-200" style={{ width: `${pctS}%` }} />
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                          {formatCurrency(e.committed, true)} of {formatCurrency(e.target, true)}
                          {e.soft > 0 && <> · {formatCurrency(e.soft, true)} soft</>}
                        </div>
                      </>
                    ) : <div className="text-[11px] text-slate-400 mt-0.5">No equity target yet. Underwrite the deal or set one.</div>}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Funnel */}
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">Last 90 days</h2>
          <dl className="grid grid-cols-2 gap-y-1.5 text-sm">
            <dt className="text-slate-500">Deals added</dt><dd className="text-right tabular-nums">{recent.added}</dd>
            <dt className="text-slate-500">Fit the buy box</dt><dd className="text-right tabular-nums">{recent.fit}</dd>
            <dt className="text-slate-500">Near a fit</dt><dd className="text-right tabular-nums">{recent.near}</dd>
            <dt className="text-slate-500">Got an offer</dt><dd className="text-right tabular-nums">{recent.offers}</dd>
            <dt className="text-slate-500">Went under contract</dt><dd className="text-right tabular-nums">{recent.contract}</dd>
          </dl>
        </section>

        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">Why we passed</h2>
          {recent.reasons.length === 0 ? <p className="text-sm text-slate-400">No passes in the last 90 days.</p> : (
            <ul className="space-y-1 text-sm">
              {recent.reasons.map(([r, n]) => (
                <li key={r} className="flex justify-between"><span className="text-slate-700">{labelOf(PASS_REASONS, r)}</span><span className="tabular-nums text-slate-500">{n}</span></li>
              ))}
            </ul>
          )}
        </section>

        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">Top brokers by deals sent</h2>
          {recent.brokers.length === 0 ? <p className="text-sm text-slate-400">No broker-sourced deals in the last 90 days.</p> : (
            <ul className="space-y-1 text-sm">
              {recent.brokers.map(b => (
                <li key={b.id} className="flex justify-between gap-2">
                  <Link href={`/acquisitions/contacts/${b.id}`} className="text-slate-700 hover:text-blue-600 truncate">{b.name}</Link>
                  <span className="tabular-nums text-slate-500 flex-shrink-0">{b.n} sent · {b.fits} fit</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* Live deals underwritten vs hurdle */}
      <section className="card p-4">
        <h2 className="text-sm font-semibold text-slate-900 mb-2">Live deals</h2>
        {live.length === 0 ? <p className="text-sm text-slate-400">No live deals.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                  <th className="py-1.5 font-medium">Deal</th>
                  <th className="py-1.5 font-medium">Stage</th>
                  <th className="py-1.5 font-medium">Fit</th>
                  <th className="py-1.5 font-medium text-right">Units</th>
                  <th className="py-1.5 font-medium text-right">Price</th>
                  <th className="py-1.5 font-medium text-right">Y2 CoC</th>
                  <th className="py-1.5 font-medium pl-3">Next step</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-50">
                {live.map(d => (
                  <tr key={d.id}>
                    <td className="py-1.5"><Link href={`/acquisitions/deals/${d.id}`} className="font-medium text-slate-900 hover:text-blue-600">{d.name}</Link></td>
                    <td className="py-1.5"><StageBadge stage={d.stage} className="text-[10px]" /></td>
                    <td className="py-1.5"><FitBadge fit={d.buy_box_fit} className="text-[10px]" /></td>
                    <td className="py-1.5 text-right tabular-nums">{d.units ?? '—'}</td>
                    <td className="py-1.5 text-right tabular-nums">{d.asking_price != null ? formatCurrency(d.asking_price, true) : '—'}</td>
                    <td className="py-1.5 text-right tabular-nums">{d.year2_coc != null ? `${d.year2_coc.toFixed(1)}%` : '—'}</td>
                    <td className="py-1.5 pl-3 text-xs text-slate-500 truncate max-w-[16rem]">
                      {d.next_step ?? '—'}{d.next_step_date && <> · {formatDate(d.next_step_date)}</>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
