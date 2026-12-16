'use client'

// Capital: the equity raise across every live deal in one place. Who
// has said what on which deal, through which entity, who to call back
// and by when, and each investor's total across deals. Investor and
// equity-partner rows are hidden from viewers by the database, so this
// page is effectively partners and analysts only.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealContact } from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { InlineDate, InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { StageBadge } from '@/components/acquisitions/badges'
import { EquityProgress } from '@/components/acquisitions/lifecycle-sections'
import { parseMoney } from '@/lib/acquisitions/data'
import { COMMITMENT_STATUSES, DEAL_CONTACT_ROLES, LIVE_STAGES, labelOf } from '@/lib/acquisitions/vocab'
import { PiggyBank } from 'lucide-react'

type Row = DealContact & {
  crm_contacts: { id: string; full_name: string; crm_organizations: { name: string } | null } | null
  deals: Pick<Deal, 'id' | 'name' | 'stage' | 'equity_target' | 'equity_required'> | null
}

const SELECT = '*, crm_contacts(id, full_name, crm_organizations(name)), deals(id, name, stage, equity_target, equity_required)'
const STATUS_OPTIONS = [{ value: '', label: 'No status' }, ...COMMITMENT_STATUSES.map(c => ({ value: c.value, label: c.label }))]
const COUNTS = ['committed', 'funded']

export default function CapitalPage() {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<Row[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showClosed, setShowClosed] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('deal_contacts').select(SELECT)
      .in('role', ['equity_partner', 'investor']).order('created_at', { ascending: false })
    if (error) {
      if (isSchemaGapError(error)) setSchemaGap(error)
      else toast('Could not load the raise', { tone: 'error' })
    }
    setRows((data ?? []) as unknown as Row[])
    setLoading(false)
  }, [supabase])
  useEffect(() => { void load() }, [load])

  async function update(r: Row, fields: Partial<DealContact>) {
    const { error } = await supabase.from('deal_contacts').update(fields).eq('id', r.id)
    if (error) { toast('Could not save', { tone: 'error' }); return }
    await load()
  }

  const visible = useMemo(() => rows.filter(r => r.deals && (showClosed || LIVE_STAGES.includes(r.deals.stage))), [rows, showClosed])

  const byDeal = useMemo(() => {
    const m = new Map<string, { deal: NonNullable<Row['deals']>; rows: Row[] }>()
    for (const r of visible) {
      if (!r.deals) continue
      const g = m.get(r.deals.id) ?? { deal: r.deals, rows: [] }
      g.rows.push(r)
      m.set(r.deals.id, g)
    }
    return Array.from(m.values())
  }, [visible])

  const followUps = useMemo(() => visible
    .filter(r => r.follow_up_date && r.commitment_status !== 'funded' && r.commitment_status !== 'declined')
    .sort((a, b) => (a.follow_up_date ?? '').localeCompare(b.follow_up_date ?? '')), [visible])

  const byInvestor = useMemo(() => {
    const m = new Map<string, { id: string; name: string; deals: number; committed: number; soft: number; funded: number }>()
    for (const r of rows) {
      if (!r.crm_contacts) continue
      const g = m.get(r.crm_contacts.id) ?? { id: r.crm_contacts.id, name: r.crm_contacts.full_name, deals: 0, committed: 0, soft: 0, funded: 0 }
      g.deals++
      if (r.commitment_status && COUNTS.includes(r.commitment_status)) g.committed += r.commitment ?? 0
      if (r.commitment_status === 'soft_circled') g.soft += r.commitment ?? 0
      if (r.commitment_status === 'funded') g.funded += r.commitment ?? 0
      m.set(g.id, g)
    }
    return Array.from(m.values()).sort((a, b) => (b.committed + b.soft) - (a.committed + a.soft))
  }, [rows])

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Capital page needs migrations 0031 and 0034. Nothing has been lost." />
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex items-end justify-between gap-3 flex-wrap">
        <div>
          <h1 className="page-title flex items-center gap-2"><PiggyBank size={20} />Capital</h1>
          <p className="text-sm text-slate-500 mt-0.5">The equity raise on every live deal. Add investors from a deal&apos;s People section.</p>
        </div>
        <label className="text-xs text-slate-500 flex items-center gap-1.5">
          <input type="checkbox" checked={showClosed} onChange={e => setShowClosed(e.target.checked)} />Include closed and passed deals
        </label>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <section className="card p-4">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">Follow-ups</h2>
          {followUps.length === 0 ? <p className="text-sm text-slate-400">No follow-ups set. Add a date on an investor to see it here and on the overview.</p> : (
            <ul className="divide-y divide-slate-50">
              {followUps.map(r => {
                const days = differenceInCalendarDays(parseISO(r.follow_up_date as string), new Date())
                return (
                  <li key={r.id} className="py-1.5 text-xs flex items-center gap-2">
                    <span className={cn('w-20 flex-shrink-0 tabular-nums', days < 0 ? 'text-red-600 font-medium' : days <= 3 ? 'text-amber-600' : 'text-slate-500')}>
                      {formatDate(r.follow_up_date as string)}
                    </span>
                    <div className="flex-1 min-w-0">
                      {r.crm_contacts ? <Link href={`/acquisitions/contacts/${r.crm_contacts.id}`} className="font-medium text-slate-800 hover:text-blue-600">{r.crm_contacts.full_name}</Link> : 'Investor'}
                      <div className="text-slate-400 truncate">{r.deals?.name}</div>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        <section className="card p-4 lg:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900 mb-2">By investor</h2>
          {byInvestor.length === 0 ? <p className="text-sm text-slate-400">No investors or equity partners on any deal yet.</p> : (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-500 border-b border-slate-100">
                <th className="py-1.5 font-medium">Investor</th><th className="py-1.5 font-medium text-right">Deals</th>
                <th className="py-1.5 font-medium text-right">Committed</th><th className="py-1.5 font-medium text-right">Soft-circled</th>
                <th className="py-1.5 font-medium text-right">Funded</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-50">
                {byInvestor.map(i => (
                  <tr key={i.id}>
                    <td className="py-1.5"><Link href={`/acquisitions/contacts/${i.id}`} className="font-medium text-slate-800 hover:text-blue-600">{i.name}</Link></td>
                    <td className="py-1.5 text-right tabular-nums">{i.deals}</td>
                    <td className="py-1.5 text-right tabular-nums">{i.committed ? formatCurrency(i.committed) : '—'}</td>
                    <td className="py-1.5 text-right tabular-nums">{i.soft ? formatCurrency(i.soft) : '—'}</td>
                    <td className="py-1.5 text-right tabular-nums">{i.funded ? formatCurrency(i.funded) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </section>
      </div>

      {byDeal.length === 0 ? (
        <div className="card p-6 text-sm text-slate-400">No equity on any {showClosed ? '' : 'live '}deal yet.</div>
      ) : byDeal.map(({ deal, rows: dr }) => {
        const target = deal.equity_target ?? deal.equity_required
        const sum = (s: string[]) => dr.filter(r => r.commitment_status && s.includes(r.commitment_status)).reduce((a, r) => a + (r.commitment ?? 0), 0)
        return (
          <section key={deal.id} className="card p-4">
            <div className="flex items-center justify-between gap-2 mb-2">
              <Link href={`/acquisitions/deals/${deal.id}`} className="text-sm font-semibold text-slate-900 hover:text-blue-600">{deal.name}</Link>
              <StageBadge stage={deal.stage} />
            </div>
            <EquityProgress target={target} committed={sum(COUNTS)} softCircled={sum(['soft_circled'])} />
            <div className="overflow-x-auto">
              <table className="w-full text-xs">
                <thead><tr className="text-left text-slate-500 border-b border-slate-100">
                  <th className="py-1.5 font-medium">Investor</th><th className="py-1.5 font-medium">Entity</th>
                  <th className="py-1.5 font-medium text-right">Amount</th><th className="py-1.5 font-medium pl-3">Status</th>
                  <th className="py-1.5 font-medium">Follow up</th><th className="py-1.5 font-medium">Funded</th>
                </tr></thead>
                <tbody className="divide-y divide-slate-50">
                  {dr.map(r => (
                    <tr key={r.id}>
                      <td className="py-1.5">
                        {r.crm_contacts ? <Link href={`/acquisitions/contacts/${r.crm_contacts.id}`} className="font-medium text-slate-800 hover:text-blue-600">{r.crm_contacts.full_name}</Link> : '—'}
                        <div className="text-slate-400">{labelOf(DEAL_CONTACT_ROLES, r.role)}{r.crm_contacts?.crm_organizations ? ` · ${r.crm_contacts.crm_organizations.name}` : ''}</div>
                      </td>
                      <td className="py-1.5"><InlineText value={r.entity_name} placeholder="Add" onSave={v => void update(r, { entity_name: v.trim() || null })} /></td>
                      <td className="py-1.5 text-right">
                        <InlineText value={r.commitment != null ? formatCurrency(r.commitment) : ''} placeholder="Amount" displayClassName="tabular-nums"
                          onSave={v => {
                            const n = parseMoney(v)
                            if (v.trim() && n == null) { toast('Use a number, like 500k', { tone: 'error' }); return }
                            void update(r, { commitment: n })
                          }} />
                      </td>
                      <td className="py-1.5 pl-3">
                        <InlineSelect value={r.commitment_status ?? ''} options={STATUS_OPTIONS}
                          onSave={v => {
                            const status = (v || null) as DealContact['commitment_status']
                            void update(r, { commitment_status: status, ...(status === 'funded' && !r.funded_on ? { funded_on: new Date().toISOString().slice(0, 10) } : {}) })
                          }} />
                      </td>
                      <td className="py-1.5"><InlineDate value={r.follow_up_date} emptyLabel="—" onSave={v => void update(r, { follow_up_date: v })} /></td>
                      <td className="py-1.5"><InlineDate value={r.funded_on} emptyLabel="—" onSave={v => void update(r, { funded_on: v })} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )
      })}
    </div>
  )
}
