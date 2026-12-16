'use client'

// Acquisitions pipeline: every deal on a board by stage (drag a card to
// move it) or in a list. Passed and lost deals leave the board but stay
// in the list, with their reason, as the record the buy-box scoring
// learns from.

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter, useSearchParams } from 'next/navigation'
import {
  DndContext, DragOverlay, MouseSensor, TouchSensor,
  useDraggable, useDroppable, useSensor, useSensors,
  type DragEndEvent, type DragStartEvent,
} from '@dnd-kit/core'
import { createClient } from '@/lib/supabase/client'
import type { Deal, UserProfile } from '@/lib/supabase/types'
import { CONTACT_LITE_SELECT, type ContactLite } from '@/lib/acquisitions/contacts'
import { cn, formatCurrency, formatDateShort, todayISO } from '@/lib/utils'
import { FilterSelect } from '@/components/ui/select'
import { EmptyState } from '@/components/ui/empty-state'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { DealFormModal } from '@/components/acquisitions/deal-form-modal'
import { LogActivityModal } from '@/components/acquisitions/log-activity-modal'
import { FitBadge, StageBadge } from '@/components/acquisitions/badges'
import {
  DEAL_STAGES, LIVE_STAGES, PASS_REASONS, STAGE_LABEL, labelOf,
  type BuyBoxFit, type DealStage,
} from '@/lib/acquisitions/vocab'
import { Plus, Kanban, List, Briefcase, MessageSquarePlus } from 'lucide-react'

// `broker` is the listing broker (deals.broker_id). Named FK because
// deals and contacts are also linked through deal_contacts.
const DEAL_ROW_SELECT = '*, broker:crm_contacts!deals_broker_id_fkey(id, full_name)'
type DealRow = Deal & { broker: { id: string; full_name: string } | null }
type View = 'board' | 'list'
type StageFilter = 'live' | 'closed' | 'passed' | 'lost' | 'all'

export default function PipelinePage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
      <PipelineInner />
    </Suspense>
  )
}

function PipelineInner() {
  const supabase = useMemo(() => createClient(), [])
  const router = useRouter()
  const params = useSearchParams()
  const view: View = params.get('view') === 'list' ? 'list' : 'board'

  const [deals, setDeals] = useState<DealRow[]>([])
  const [contacts, setContacts] = useState<ContactLite[]>([])
  const [people, setPeople] = useState<Pick<UserProfile, 'id' | 'full_name'>[]>([])
  const [markets, setMarkets] = useState<string[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showNew, setShowNew] = useState<DealStage | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [fMarket, setFMarket] = useState('')
  const [fFit, setFFit] = useState<'' | BuyBoxFit>('')
  const [fOwner, setFOwner] = useState('')
  const [fStage, setFStage] = useState<StageFilter>('live')

  const fetchAll = useCallback(async () => {
    const [dealRes, contactRes, peopleRes, boxRes, auth] = await Promise.all([
      supabase.from('deals').select(DEAL_ROW_SELECT).order('updated_at', { ascending: false }),
      supabase.from('crm_contacts').select(CONTACT_LITE_SELECT).order('full_name'),
      supabase.from('user_profiles').select('id, full_name').order('full_name'),
      supabase.from('acq_buy_boxes').select('markets'),
      supabase.auth.getUser(),
    ])
    if (dealRes.error) {
      if (isSchemaGapError(dealRes.error)) setSchemaGap(dealRes.error)
      else toast('Could not load deals', { tone: 'error' })
      setLoading(false)
      return
    }
    const rows = (dealRes.data ?? []) as unknown as DealRow[]
    setDeals(rows)
    setContacts((contactRes.data ?? []) as unknown as ContactLite[])
    setPeople((peopleRes.data ?? []) as Pick<UserProfile, 'id' | 'full_name'>[])
    const m = new Set<string>()
    for (const b of (boxRes.data ?? []) as { markets: string[] }[]) b.markets.forEach(x => m.add(x))
    for (const d of rows) if (d.market) m.add(d.market)
    setMarkets(Array.from(m).sort())
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  const filtered = deals.filter(d =>
    (!fMarket || d.market === fMarket) &&
    (!fFit || d.buy_box_fit === fFit) &&
    (!fOwner || d.owner_id === fOwner))
  const listRows = filtered.filter(d =>
    fStage === 'all' ? true : fStage === 'live' ? LIVE_STAGES.includes(d.stage) : d.stage === fStage)

  async function moveDeal(deal: DealRow, stage: DealStage) {
    if (deal.stage === stage) return
    const prev = deal.stage
    setDeals(ds => ds.map(d => d.id === deal.id ? { ...d, stage } : d))
    const { error } = await supabase.from('deals').update({ stage }).eq('id', deal.id)
    if (error) {
      setDeals(ds => ds.map(d => d.id === deal.id ? { ...d, stage: prev } : d))
      toast('Could not move deal', { tone: 'error' })
      return
    }
    toast(`${deal.name} moved to ${STAGE_LABEL[stage]}`, {
      action: { label: 'Undo', onClick: () => { void moveDeal({ ...deal, stage }, prev) } },
    })
  }

  function setView(v: View) {
    const q = new URLSearchParams(params.toString())
    if (v === 'board') q.delete('view'); else q.set('view', v)
    router.replace(`/acquisitions${q.toString() ? `?${q}` : ''}`)
  }

  const live = deals.filter(d => LIVE_STAGES.includes(d.stage)).length
  const dueSoon = deals.filter(d => LIVE_STAGES.includes(d.stage) && d.offers_due_date && d.offers_due_date >= todayISO()).length

  return (
    <div className="p-4 sm:p-6 max-w-[1400px] mx-auto space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="page-title">Pipeline</h1>
          <p className="text-sm text-slate-500 mt-0.5">
            {live} live deal{live === 1 ? '' : 's'}{dueSoon > 0 ? ` · ${dueSoon} with offers due ahead` : ''}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => setShowLog(true)} className="btn-secondary"><MessageSquarePlus size={14} />Log activity</button>
          <button onClick={() => setShowNew('new')} className="btn-primary"><Plus size={14} />New deal</button>
        </div>
      </div>

      {schemaGap && (
        <SchemaGapNotice error={schemaGap}
          detail="The Acquisitions module needs migration 0031 — run it in the Supabase SQL Editor. Nothing has been lost." />
      )}

      {!schemaGap && (
        <>
          <div className="flex flex-wrap gap-2 items-center">
            <div className="flex rounded-lg border border-slate-200 overflow-hidden">
              {([['board', Kanban, 'Board'], ['list', List, 'List']] as const).map(([v, Icon, label]) => (
                <button key={v} onClick={() => setView(v)}
                  className={cn('flex items-center gap-1.5 px-3 py-1.5 text-xs',
                    view === v ? 'bg-slate-100 text-slate-900 font-medium' : 'text-slate-500 hover:bg-slate-50')}>
                  <Icon size={13} />{label}
                </button>
              ))}
            </div>
            <FilterSelect value={fMarket} onChange={setFMarket} ariaLabel="Market">
              <option value="">All markets</option>
              {markets.map(m => <option key={m} value={m}>{m}</option>)}
            </FilterSelect>
            <FilterSelect value={fFit} onChange={v => setFFit(v as '' | BuyBoxFit)} ariaLabel="Buy box">
              <option value="">Any buy-box fit</option>
              <option value="fit">Fits</option>
              <option value="near">Near</option>
              <option value="unknown">Not screened</option>
              <option value="miss">Outside</option>
            </FilterSelect>
            <FilterSelect value={fOwner} onChange={setFOwner} ariaLabel="Owner">
              <option value="">All owners</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.full_name ?? 'Unnamed user'}</option>)}
            </FilterSelect>
            {view === 'list' && (
              <FilterSelect value={fStage} onChange={v => setFStage(v as StageFilter)} ariaLabel="Stage">
                <option value="live">Live deals</option>
                <option value="closed">Closed</option>
                <option value="passed">Passed</option>
                <option value="lost">Lost</option>
                <option value="all">All deals</option>
              </FilterSelect>
            )}
          </div>

          {loading ? (
            <div className="py-12 text-center text-sm text-slate-400">Loading…</div>
          ) : deals.length === 0 ? (
            <EmptyState icon={<Briefcase size={32} />} title="No deals yet"
              hint="Add the first one with New deal. Listings from the weekly digest can land here automatically once that automation is switched on." />
          ) : view === 'board' ? (
            <Board deals={filtered} onMove={moveDeal} onAdd={stage => setShowNew(stage)} />
          ) : (
            <DealList deals={listRows} />
          )}
        </>
      )}

      {showNew && (
        <DealFormModal brokers={contacts.filter(c => c.types.includes('broker'))} people={people} userId={userId} markets={markets} defaultStage={showNew}
          onClose={() => setShowNew(null)}
          onSaved={d => { setShowNew(null); router.push(`/acquisitions/deals/${d.id}`) }} />
      )}
      {showLog && (
        <LogActivityModal deals={deals.filter(d => LIVE_STAGES.includes(d.stage))} contacts={contacts} userId={userId}
          onClose={() => setShowLog(false)}
          onSaved={() => { setShowLog(false); toast('Logged'); fetchAll() }} />
      )}
    </div>
  )
}

// ── Board ────────────────────────────────────────────────────

function Board({ deals, onMove, onAdd }: {
  deals: DealRow[]
  onMove: (d: DealRow, stage: DealStage) => void
  onAdd: (stage: DealStage) => void
}) {
  const [activeId, setActiveId] = useState<string | null>(null)
  const suppressClick = useRef(false)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 4 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )
  function onDragStart(e: DragStartEvent) { setActiveId(String(e.active.id)) }
  function onDragEnd(e: DragEndEvent) {
    setActiveId(null)
    suppressClick.current = true
    setTimeout(() => { suppressClick.current = false }, 400)
    if (!e.over) return
    const deal = deals.find(d => d.id === e.active.id)
    if (deal) onMove(deal, e.over.id as DealStage)
  }
  const active = activeId ? deals.find(d => d.id === activeId) : null

  return (
    <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => setActiveId(null)}>
      <div className="flex gap-3 overflow-x-auto pb-2 2xl:grid 2xl:grid-cols-6 2xl:overflow-visible">
        {DEAL_STAGES.map(col => {
          const items = deals.filter(d => d.stage === col.key)
            .sort((a, b) => (a.next_step_date ?? '9999').localeCompare(b.next_step_date ?? '9999'))
          return (
            <Column key={col.key} stage={col.key} label={col.label} hint={col.hint} count={items.length}
              onAdd={() => onAdd(col.key)}>
              {items.map(d => <DraggableCard key={d.id} deal={d} suppressClick={suppressClick} />)}
            </Column>
          )
        })}
      </div>
      <DragOverlay dropAnimation={{ duration: 180, easing: 'ease' }}>
        {active ? <Card deal={active} className="shadow-lg rotate-1" /> : null}
      </DragOverlay>
    </DndContext>
  )
}

function Column({ stage, label, hint, count, onAdd, children }: {
  stage: DealStage; label: string; hint: string; count: number; onAdd: () => void; children: React.ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage })
  return (
    <div ref={setNodeRef}
      className={cn('w-64 flex-shrink-0 2xl:w-auto rounded-xl border p-2 flex flex-col gap-2 min-h-[160px] transition-colors',
        isOver ? 'border-blue-300 bg-blue-50/60' : 'border-slate-200 bg-white')}>
      <div className="flex items-center gap-1.5 px-1.5 pt-1">
        <span className="text-xs font-semibold text-slate-700">{label}</span>
        <span className="text-xs text-slate-400">{count}</span>
        <button onClick={onAdd} className="ml-auto text-slate-400 hover:text-slate-700" aria-label={`Add deal to ${label}`}>
          <Plus size={13} />
        </button>
      </div>
      <p className="text-[11px] text-slate-400 px-1.5 -mt-1">{hint}</p>
      {children}
    </div>
  )
}

function DraggableCard({ deal, suppressClick }: { deal: DealRow; suppressClick: React.MutableRefObject<boolean> }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: deal.id })
  return (
    <div ref={setNodeRef} {...attributes} {...listeners} className={cn(isDragging && 'opacity-30')}>
      <Link href={`/acquisitions/deals/${deal.id}`} draggable={false}
        onClick={e => { if (suppressClick.current) e.preventDefault() }}>
        <Card deal={deal} />
      </Link>
    </div>
  )
}

function Card({ deal, className }: { deal: DealRow; className?: string }) {
  const late = deal.next_step_date != null && deal.next_step_date < todayISO()
  return (
    <div className={cn('rounded-lg border border-slate-200 bg-white px-2.5 py-2 hover:border-slate-300 transition-colors', className)}>
      <div className="text-sm font-medium text-slate-900 truncate">{deal.name}</div>
      <div className="text-xs text-slate-500 mt-0.5 truncate">
        {[deal.city, deal.state].filter(Boolean).join(', ') || 'No location'}
        {deal.units ? ` · ${deal.units} units` : ''}
      </div>
      <div className="text-xs text-slate-500 truncate">
        {deal.price_per_unit ? `${formatCurrency(deal.price_per_unit)}/door` : deal.asking_price ? formatCurrency(deal.asking_price, true) : 'Unpriced'}
        {deal.broker ? ` · ${deal.broker.full_name}` : ''}
      </div>
      <div className="flex items-center gap-1.5 mt-1.5 flex-wrap">
        {deal.buy_box_fit !== 'unknown' && <FitBadge fit={deal.buy_box_fit} className="text-[10px]" />}
        {deal.next_step_date && (
          <span className={cn('text-[11px]', late ? 'text-red-600 font-medium' : 'text-slate-500')}>
            {deal.next_step ? `${deal.next_step} · ` : 'Next step '}{formatDateShort(deal.next_step_date)}
          </span>
        )}
        {deal.offers_due_date && (
          <span className="text-[11px] text-amber-700">Offers due {formatDateShort(deal.offers_due_date)}</span>
        )}
      </div>
    </div>
  )
}

// ── List ─────────────────────────────────────────────────────

function DealList({ deals }: { deals: DealRow[] }) {
  if (deals.length === 0) return <EmptyState title="No deals match your filters" />
  return (
    <div className="card overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-left text-xs text-slate-500 border-b border-slate-200">
            <th className="px-4 py-2 font-medium">Deal</th>
            <th className="px-3 py-2 font-medium">Stage</th>
            <th className="px-3 py-2 font-medium text-right">Units</th>
            <th className="px-3 py-2 font-medium text-right">$/door</th>
            <th className="px-3 py-2 font-medium">Buy box</th>
            <th className="px-3 py-2 font-medium">Broker</th>
            <th className="px-3 py-2 font-medium">Next step</th>
            <th className="px-3 py-2 font-medium">Pass reason</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {deals.map(d => (
            <tr key={d.id} className="hover:bg-slate-50">
              <td className="px-4 py-2">
                <Link href={`/acquisitions/deals/${d.id}`} className="font-medium text-slate-900 hover:text-blue-600">{d.name}</Link>
                <div className="text-xs text-slate-500">{[d.city, d.state].filter(Boolean).join(', ')}</div>
              </td>
              <td className="px-3 py-2"><StageBadge stage={d.stage} /></td>
              <td className="px-3 py-2 text-right tabular-nums">{d.units ?? '—'}</td>
              <td className="px-3 py-2 text-right tabular-nums">{d.price_per_unit ? formatCurrency(d.price_per_unit) : '—'}</td>
              <td className="px-3 py-2"><FitBadge fit={d.buy_box_fit} /></td>
              <td className="px-3 py-2 text-xs text-slate-600">{d.broker?.full_name ?? '—'}</td>
              <td className="px-3 py-2 text-xs text-slate-600">
                {d.next_step ?? '—'}{d.next_step_date ? ` · ${formatDateShort(d.next_step_date)}` : ''}
              </td>
              <td className="px-3 py-2 text-xs text-slate-600">{d.pass_reason ? labelOf(PASS_REASONS, d.pass_reason) : ''}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
