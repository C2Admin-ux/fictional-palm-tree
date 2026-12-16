'use client'

// Brokers: the CRM list. Who we know, at which firm, in which markets,
// how warm the relationship is, whether we're on their buyer list, and
// when we last talked. Sorted so the brokers we've gone quiet on show.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Broker } from '@/lib/supabase/types'
import { FilterSelect } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/empty-state'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { BrokerFormModal } from '@/components/acquisitions/broker-form-modal'
import { RELATIONSHIPS } from '@/lib/acquisitions/vocab'
import { RelationshipBadge, lastContactLabel } from '@/components/acquisitions/badges'
import { Plus, Users, Search, Check } from 'lucide-react'

type BrokerRow = Broker & { deals: { count: number }[] }
type SortKey = 'name' | 'last_contact' | 'quiet'

export default function BrokersPage() {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<BrokerRow[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [market, setMarket] = useState('all')
  const [rel, setRel] = useState('all')
  const [sort, setSort] = useState<SortKey>('name')
  const [showNew, setShowNew] = useState(false)

  const fetchAll = useCallback(async () => {
    const [bRes, auth] = await Promise.all([
      supabase.from('brokers').select('*, deals(count)').order('full_name'),
      supabase.auth.getUser(),
    ])
    if (bRes.error) {
      if (isSchemaGapError(bRes.error)) setSchemaGap(bRes.error)
      setLoading(false)
      return
    }
    setRows((bRes.data ?? []) as unknown as BrokerRow[])
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  const markets = useMemo(() => Array.from(new Set(rows.flatMap(r => r.markets))).sort(), [rows])
  const firms = useMemo(() => Array.from(new Set(rows.map(r => r.firm).filter((f): f is string => !!f))).sort(), [rows])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = rows.filter(r =>
      (!needle || [r.full_name, r.firm, r.email, r.phone].some(v => v?.toLowerCase().includes(needle))) &&
      (market === 'all' || r.markets.includes(market)) &&
      (rel === 'all' || r.relationship === rel))
    const t = (s: string | null) => (s ? Date.parse(s) : 0)
    if (sort === 'last_contact') list.sort((a, b) => t(b.last_contact_at) - t(a.last_contact_at))
    if (sort === 'quiet') list.sort((a, b) => t(a.last_contact_at) - t(b.last_contact_at))
    return list
  }, [rows, q, market, rel, sort])

  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="page-title">Brokers</h1>
          <p className="text-sm text-slate-500 mt-0.5">{rows.length} broker{rows.length === 1 ? '' : 's'}</p>
        </div>
        <button onClick={() => setShowNew(true)} className="btn-primary"><Plus size={14} />New broker</button>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, firm, email" className="input-sm pl-7 w-56" />
        </div>
        <FilterSelect value={market} onChange={setMarket} ariaLabel="Market"
          options={[{ value: 'all', label: 'All markets' }, ...markets.map(m => ({ value: m, label: m }))]} />
        <FilterSelect value={rel} onChange={setRel} ariaLabel="Relationship"
          options={[{ value: 'all', label: 'Any relationship' }, ...RELATIONSHIPS.map(r => ({ value: r.value, label: r.label }))]} />
        <FilterSelect value={sort} onChange={v => setSort(v as SortKey)} ariaLabel="Sort"
          options={[{ value: 'name', label: 'By name' }, { value: 'last_contact', label: 'Recently in touch' }, { value: 'quiet', label: 'Gone quiet' }]} />
      </div>

      {loading ? (
        <div className="text-sm text-slate-400">Loading…</div>
      ) : rows.length === 0 ? (
        <EmptyState icon={<Users size={32} />} title="No brokers yet"
          hint="Add the brokers you work with. Emails and calls you log, and listings that come in by email, attach to them."
          action={<button onClick={() => setShowNew(true)} className="btn-primary"><Plus size={14} />New broker</button>} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                <th className="px-4 py-2 font-medium">Broker</th>
                <th className="px-4 py-2 font-medium">Markets</th>
                <th className="px-4 py-2 font-medium">Relationship</th>
                <th className="px-4 py-2 font-medium">Buyer list</th>
                <th className="px-4 py-2 font-medium text-right">Deals</th>
                <th className="px-4 py-2 font-medium">Last contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {visible.map(b => (
                <tr key={b.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/acquisitions/brokers/${b.id}`} className="font-medium text-slate-900 hover:text-blue-600">{b.full_name}</Link>
                    <div className="text-xs text-slate-500">{[b.firm, b.email].filter(Boolean).join(' · ')}</div>
                  </td>
                  <td className="px-4 py-2 text-xs text-slate-600">{b.markets.join(', ') || '—'}</td>
                  <td className="px-4 py-2"><RelationshipBadge value={b.relationship} /></td>
                  <td className="px-4 py-2">{b.on_buyer_list && <Check size={14} className="text-green-600" aria-label="On buyer list" />}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{b.deals?.[0]?.count ?? 0}</td>
                  <td className="px-4 py-2 text-xs text-slate-600">{lastContactLabel(b.last_contact_at)}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-slate-400">No brokers match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {showNew && (
        <BrokerFormModal broker={null} firms={firms} markets={markets} userId={userId}
          onClose={() => setShowNew(false)}
          onSaved={() => { setShowNew(false); void fetchAll() }} />
      )}
    </div>
  )
}
