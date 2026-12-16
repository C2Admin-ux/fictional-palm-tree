'use client'

// Contacts: the CRM list. Brokers, investors, equity partners, lenders
// and everyone else, with their organization, how warm the relationship
// is and when we last talked. Tabs by type; "Gone quiet" sorts the ones
// we haven't been in touch with longest.

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { CrmContact } from '@/lib/supabase/types'
import { cn } from '@/lib/utils'
import { FilterSelect } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/empty-state'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { ContactFormModal } from '@/components/acquisitions/contact-form-modal'
import { ContactTypeBadges, RelationshipBadge, lastContactLabel } from '@/components/acquisitions/badges'
import { CONTACT_TYPES, RELATIONSHIPS, type ContactType } from '@/lib/acquisitions/vocab'
import { Plus, Users, Search, Check } from 'lucide-react'

type ContactRow = CrmContact & {
  crm_organizations: { id: string; name: string } | null
  listed: { count: number }[]
  deal_contacts: { count: number }[]
}
type SortKey = 'name' | 'last_contact' | 'quiet'

// The tabs most used day to day; the type filter covers the rest.
const TABS: { value: 'all' | ContactType; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'broker', label: 'Brokers' },
  { value: 'investor', label: 'Investors' },
  { value: 'equity_partner', label: 'Equity partners' },
  { value: 'lender', label: 'Lenders' },
]

export default function ContactsPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
      <ContactsInner />
    </Suspense>
  )
}

function ContactsInner() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const type = (params.get('type') ?? 'all') as 'all' | ContactType
  const [rows, setRows] = useState<ContactRow[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [q, setQ] = useState('')
  const [market, setMarket] = useState('all')
  const [rel, setRel] = useState('all')
  const [sort, setSort] = useState<SortKey>('name')
  const [showNew, setShowNew] = useState(false)

  const fetchAll = useCallback(async () => {
    const [cRes, auth] = await Promise.all([
      supabase.from('crm_contacts')
        .select('*, crm_organizations(id, name), listed:deals!deals_broker_id_fkey(count), deal_contacts(count)')
        .order('full_name'),
      supabase.auth.getUser(),
    ])
    if (cRes.error) {
      if (isSchemaGapError(cRes.error)) setSchemaGap(cRes.error)
      setLoading(false)
      return
    }
    setRows((cRes.data ?? []) as unknown as ContactRow[])
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  const markets = useMemo(() => Array.from(new Set(rows.flatMap(r => r.markets))).sort(), [rows])
  const orgs = useMemo(() => Array.from(new Set(rows.map(r => r.crm_organizations?.name).filter((n): n is string => !!n))).sort(), [rows])

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase()
    const list = rows.filter(r =>
      (type === 'all' || r.types.includes(type)) &&
      (!needle || [r.full_name, r.crm_organizations?.name, r.email, r.phone].some(v => v?.toLowerCase().includes(needle))) &&
      (market === 'all' || r.markets.includes(market)) &&
      (rel === 'all' || r.relationship === rel))
    const t = (s: string | null) => (s ? Date.parse(s) : 0)
    if (sort === 'last_contact') list.sort((a, b) => t(b.last_contact_at) - t(a.last_contact_at))
    if (sort === 'quiet') list.sort((a, b) => t(a.last_contact_at) - t(b.last_contact_at))
    return list
  }, [rows, type, q, market, rel, sort])

  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )

  const setType = (v: string) => router.replace(v === 'all' ? '/acquisitions/contacts' : `/acquisitions/contacts?type=${v}`)

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="page-title">Contacts</h1>
          <p className="text-sm text-slate-500 mt-0.5">{rows.length} contact{rows.length === 1 ? '' : 's'} across {orgs.length} organization{orgs.length === 1 ? '' : 's'}</p>
        </div>
        <button onClick={() => setShowNew(true)} className="btn-primary"><Plus size={14} />New contact</button>
      </div>

      <div className="flex items-center gap-1 border-b border-slate-200 overflow-x-auto">
        {TABS.map(t => (
          <button key={t.value} onClick={() => setType(t.value)}
            className={cn('px-3 py-2 text-sm whitespace-nowrap border-b-2 -mb-px',
              type === t.value ? 'border-slate-900 text-slate-900 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800')}>
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative">
          <Search size={13} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search name, organization, email" className="input-sm pl-7 w-64" />
        </div>
        <FilterSelect value={type} onChange={setType} ariaLabel="Type"
          options={[{ value: 'all', label: 'Any type' }, ...CONTACT_TYPES.map(t => ({ value: t.value, label: t.label }))]} />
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
        <EmptyState icon={<Users size={32} />} title="No contacts yet"
          hint="Add the brokers, investors, equity partners and lenders you work with. Emails, calls and deals attach to them."
          action={<button onClick={() => setShowNew(true)} className="btn-primary"><Plus size={14} />New contact</button>} />
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
                <th className="px-4 py-2 font-medium">Contact</th>
                <th className="px-4 py-2 font-medium">Type</th>
                <th className="px-4 py-2 font-medium">Markets</th>
                <th className="px-4 py-2 font-medium">Relationship</th>
                <th className="px-4 py-2 font-medium text-right">Deals</th>
                <th className="px-4 py-2 font-medium">Last contact</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {visible.map(c => (
                <tr key={c.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2">
                    <Link href={`/acquisitions/contacts/${c.id}`} className="font-medium text-slate-900 hover:text-blue-600">{c.full_name}</Link>
                    <div className="text-xs text-slate-500 flex items-center gap-1 flex-wrap">
                      {c.crm_organizations && (
                        <Link href={`/acquisitions/organizations/${c.crm_organizations.id}`} className="hover:text-blue-600">{c.crm_organizations.name}</Link>
                      )}
                      {c.crm_organizations && c.email && <span>·</span>}
                      {c.email && <span>{c.email}</span>}
                      {c.on_buyer_list && <span className="flex items-center gap-0.5 text-green-700"><Check size={11} />buyer list</span>}
                    </div>
                  </td>
                  <td className="px-4 py-2"><ContactTypeBadges types={c.types} /></td>
                  <td className="px-4 py-2 text-xs text-slate-600">{c.markets.join(', ') || '—'}</td>
                  <td className="px-4 py-2"><RelationshipBadge value={c.relationship} /></td>
                  <td className="px-4 py-2 text-right tabular-nums">{(c.listed?.[0]?.count ?? 0) + (c.deal_contacts?.[0]?.count ?? 0)}</td>
                  <td className="px-4 py-2 text-xs text-slate-600">{lastContactLabel(c.last_contact_at)}</td>
                </tr>
              ))}
              {visible.length === 0 && (
                <tr><td colSpan={6} className="px-4 py-6 text-center text-sm text-slate-400">No contacts match these filters.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {showNew && (
        <ContactFormModal organizations={orgs} markets={markets} userId={userId}
          defaultTypes={type === 'all' ? [] : [type]}
          onClose={() => setShowNew(false)}
          onSaved={c => { setShowNew(false); router.push(`/acquisitions/contacts/${c.id}`) }} />
      )}
    </div>
  )
}
