'use client'

// Broker page: contact details, relationship, the deals they've brought
// us, and every email, call and note with them.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Broker, Deal, UserProfile } from '@/lib/supabase/types'
import { formatCurrency } from '@/lib/utils'
import { InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { FitBadge, RelationshipBadge, StageBadge, lastContactLabel } from '@/components/acquisitions/badges'
import { ActivityTimeline, ACTIVITY_SELECT, type ActivityRow } from '@/components/acquisitions/activity-timeline'
import { LogActivityModal } from '@/components/acquisitions/log-activity-modal'
import { DealFormModal } from '@/components/acquisitions/deal-form-modal'
import { RELATIONSHIPS } from '@/lib/acquisitions/vocab'
import { ArrowLeft, Mail, Phone, MessageSquarePlus, Plus, Trash2 } from 'lucide-react'

type DealLite = Pick<Deal, 'id' | 'name' | 'stage' | 'units' | 'asking_price' | 'city' | 'state' | 'buy_box_fit' | 'created_at'>

export default function BrokerPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [broker, setBroker] = useState<Broker | null>(null)
  const [deals, setDeals] = useState<DealLite[]>([])
  const [activity, setActivity] = useState<ActivityRow[]>([])
  const [people, setPeople] = useState<Pick<UserProfile, 'id' | 'full_name'>[]>([])
  const [markets, setMarkets] = useState<string[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [showDeal, setShowDeal] = useState(false)

  const fetchAll = useCallback(async () => {
    const [bRes, dRes, aRes, pRes, mRes, auth] = await Promise.all([
      supabase.from('brokers').select('*').eq('id', id).maybeSingle(),
      supabase.from('deals').select('id, name, stage, units, asking_price, city, state, buy_box_fit, created_at').eq('broker_id', id).order('created_at', { ascending: false }),
      supabase.from('acq_activities').select(ACTIVITY_SELECT).eq('broker_id', id).order('occurred_at', { ascending: false }).limit(200),
      supabase.from('user_profiles').select('id, full_name').order('full_name'),
      supabase.from('acq_buy_boxes').select('markets'),
      supabase.auth.getUser(),
    ])
    if (bRes.error) {
      if (isSchemaGapError(bRes.error)) setSchemaGap(bRes.error)
      else toast('Could not load broker', { tone: 'error' })
      setLoading(false)
      return
    }
    setBroker(bRes.data as Broker | null)
    setDeals((dRes.data ?? []) as DealLite[])
    setActivity((aRes.data ?? []) as unknown as ActivityRow[])
    setPeople((pRes.data ?? []) as Pick<UserProfile, 'id' | 'full_name'>[])
    setMarkets(Array.from(new Set((mRes.data ?? []).flatMap(r => (r as { markets: string[] }).markets))).sort())
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase, id])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function patch(fields: Partial<Broker>) {
    if (!broker) return
    const { data, error } = await supabase.from('brokers').update(fields).eq('id', broker.id).select('*').single()
    if (error || !data) {
      toast(error?.code === '23505' ? 'Another broker already has that email' : 'Could not save', { tone: 'error' })
      return
    }
    setBroker(data as Broker)
  }

  async function remove() {
    if (!broker) return
    const { error } = await supabase.from('brokers').delete().eq('id', broker.id)
    if (error) { toast('Could not delete broker', { tone: 'error' }); return }
    toast(`Deleted ${broker.full_name}`)
    router.push('/acquisitions/brokers')
  }

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )
  if (!broker) return (
    <div className="p-6 max-w-3xl mx-auto text-sm text-slate-500">
      This broker doesn&apos;t exist or was deleted. <Link href="/acquisitions/brokers" className="text-blue-600 hover:underline">Back to brokers</Link>
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <Link href="/acquisitions/brokers" className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-2">
          <ArrowLeft size={12} />Brokers
        </Link>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <InlineText value={broker.full_name} onSave={v => { if (v.trim()) void patch({ full_name: v.trim() }) }} displayClassName="page-title" />
            <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-500 flex-wrap">
              <InlineSelect value={broker.relationship} options={RELATIONSHIPS.map(r => ({ value: r.value, label: r.label }))}
                onSave={v => void patch({ relationship: v as Broker['relationship'] })}
                trigger={<RelationshipBadge value={broker.relationship} />} />
              <span>Last contact {lastContactLabel(broker.last_contact_at).toLowerCase()}</span>
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setShowLog(true)} className="btn-secondary"><MessageSquarePlus size={14} />Log activity</button>
            <button onClick={() => setShowDeal(true)} className="btn-secondary"><Plus size={14} />New deal</button>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <section className="card p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900">Contact</h2>
            <Row label="Firm"><InlineText value={broker.firm} onSave={v => void patch({ firm: v.trim() || null })} /></Row>
            <Row label="Title"><InlineText value={broker.title} onSave={v => void patch({ title: v.trim() || null })} /></Row>
            <Row label="Email">
              <div className="flex items-center gap-1.5 min-w-0">
                <InlineText value={broker.email} onSave={v => void patch({ email: v.trim().toLowerCase() || null })} displayClassName="truncate" />
                {broker.email && <a href={`mailto:${broker.email}`} className="text-slate-400 hover:text-blue-600" aria-label="Email"><Mail size={12} /></a>}
              </div>
            </Row>
            <Row label="Phone">
              <div className="flex items-center gap-1.5">
                <InlineText value={broker.phone} onSave={v => void patch({ phone: v.trim() || null })} />
                {broker.phone && <a href={`tel:${broker.phone.replace(/[^\d+]/g, '')}`} className="text-slate-400 hover:text-blue-600" aria-label="Call"><Phone size={12} /></a>}
              </div>
            </Row>
            <Row label="Markets">
              <InlineText value={broker.markets.join(', ')} placeholder="e.g. Casper, Cheyenne"
                onSave={v => void patch({ markets: v.split(',').map(s => s.trim()).filter(Boolean) })} />
            </Row>
            <Row label="Buyer list">
              <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                <input type="checkbox" checked={broker.on_buyer_list} onChange={e => void patch({ on_buyer_list: e.target.checked })} />
                We&apos;re on their list
              </label>
            </Row>
          </section>

          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Notes</h2>
            <InlineText value={broker.notes} multiline placeholder="What they cover, how they like to work, who they favor"
              onSave={v => void patch({ notes: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
          </section>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">Deals from {broker.full_name.split(' ')[0]}</h2>
            {deals.length === 0 ? <p className="text-sm text-slate-400">No deals linked yet.</p> : (
              <ul className="divide-y divide-slate-50">
                {deals.map(d => (
                  <li key={d.id} className="py-2 flex items-center gap-3">
                    <Link href={`/acquisitions/deals/${d.id}`} className="font-medium text-sm text-slate-900 hover:text-blue-600 flex-1 min-w-0 truncate">{d.name}</Link>
                    <span className="text-xs text-slate-500 hidden sm:inline">{[d.city, d.state].filter(Boolean).join(', ')}</span>
                    <span className="text-xs text-slate-500 tabular-nums">{d.units ? `${d.units} units` : ''}{d.asking_price ? ` · ${formatCurrency(d.asking_price, true)}` : ''}</span>
                    <FitBadge fit={d.buy_box_fit} />
                    <StageBadge stage={d.stage} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="card p-4">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
              <button onClick={() => setShowLog(true)} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Log</button>
            </div>
            <ActivityTimeline rows={activity} hideBroker empty="Nothing logged with this broker yet." />
          </section>

          <div className="flex justify-end">
            <button onClick={() => { if (window.confirm(`Delete ${broker.full_name}? Their deals and deal activity stay; notes logged only against them are deleted.`)) void remove() }}
              className="text-xs text-slate-400 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} />Delete broker</button>
          </div>
        </div>
      </div>

      {showLog && (
        <LogActivityModal deals={deals.map(d => ({ id: d.id, name: d.name }))}
          brokers={[{ id: broker.id, full_name: broker.full_name, firm: broker.firm }]} userId={userId}
          defaultBrokerId={broker.id} defaultDealId={deals.length === 1 ? deals[0].id : null}
          onClose={() => setShowLog(false)} onSaved={() => { setShowLog(false); void fetchAll() }} />
      )}
      {showDeal && (
        <DealFormModal brokers={[{ id: broker.id, full_name: broker.full_name, firm: broker.firm }]} people={people}
          userId={userId} markets={markets} defaultBrokerId={broker.id}
          onClose={() => setShowDeal(false)}
          onSaved={d => { setShowDeal(false); router.push(`/acquisitions/deals/${d.id}`) }} />
      )}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xs text-slate-500 w-20 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0 text-sm text-slate-800">{children}</div>
    </div>
  )
}
