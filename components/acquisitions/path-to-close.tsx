'use client'

// Path to close: the acquisition workflow (SOP) embedded in the deal page.
// Started once the LOI is countersigned. Tasks, seller requests, open
// questions, deposits and pursuit costs, and the transaction team, all
// on one deal. First pass from Brix, Bank Lofts and common practice;
// the lists live in lib/acquisitions/sop.ts.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type {
  Deal, DealChecklistItem, DealContact, DealDeposit, DealOffer, DealPursuitCost, DealQuestion, DealRequest, CrmContact, UserProfile,
} from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate, todayISO } from '@/lib/utils'
import { InlineDate, InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { toast } from '@/components/ui/toast'
import { parseMoney } from '@/lib/acquisitions/data'
import { SOP_COSTS, SOP_REQUESTS, SOP_TASKS, SOP_TASK_BY_KEY, sopDueDate } from '@/lib/acquisitions/sop'
import {
  COST_CATEGORIES, DEAL_CONTACT_ROLES, IMPACTS, QUESTION_KINDS, QUESTION_STATUSES, REQUEST_GROUPS, REQUEST_STATUSES,
  SOP_PHASES, TASK_STATUSES, labelOf,
} from '@/lib/acquisitions/vocab'
import { Flag, Plus, Route, Trash2, Users } from 'lucide-react'

type PersonOnDeal = DealContact & {
  crm_contacts: (Pick<CrmContact, 'id' | 'full_name' | 'types'> & { crm_organizations: { name: string } | null }) | null
}

/** A state setter that takes an updater. */
type Setter<T> = (fn: (cur: T) => T) => void

type Tab = 'tasks' | 'requests' | 'questions' | 'money' | 'team'

/** Roles a closing needs; the Team tab flags the ones not yet on the deal. */
const TEAM_ROLES = [
  'listing_broker', 'seller_attorney', 'buyer_attorney', 'title', 'escrow', 'lender', 'lender_attorney',
  'insurance', 'property_manager', 'inspector', 'appraiser', 'surveyor', 'environmental', 'tax',
] as const

function relDays(iso: string | null): { text: string; tone: 'late' | 'soon' | 'ok' } | null {
  if (!iso) return null
  const d = differenceInCalendarDays(parseISO(iso), new Date())
  if (d < 0) return { text: `${-d}d late`, tone: 'late' }
  if (d === 0) return { text: 'today', tone: 'soon' }
  return { text: `in ${d}d`, tone: d <= 7 ? 'soon' : 'ok' }
}

const isClosed = (s: string) => s === 'done' || s === 'na'

export function PathToCloseSection({ deal, people, onDeal, offers, userId, onAddPerson }: {
  deal: Deal
  people: Pick<UserProfile, 'id' | 'full_name'>[]
  onDeal: PersonOnDeal[]
  offers: DealOffer[]
  userId: string | null
  onAddPerson: () => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [tab, setTab] = useState<Tab>('tasks')
  const [tasks, setTasks] = useState<DealChecklistItem[] | null>(null)
  const [requests, setRequests] = useState<DealRequest[]>([])
  const [questions, setQuestions] = useState<DealQuestion[]>([])
  const [deposits, setDeposits] = useState<DealDeposit[]>([])
  const [costs, setCosts] = useState<DealPursuitCost[]>([])
  const [busy, setBusy] = useState(false)
  const [hideDone, setHideDone] = useState(true)

  const load = useCallback(async () => {
    const [t, r, q, d, c] = await Promise.all([
      supabase.from('deal_checklist_items').select('*').eq('deal_id', deal.id).order('sort_order').order('created_at'),
      supabase.from('deal_requests').select('*').eq('deal_id', deal.id).order('sort_order').order('created_at'),
      supabase.from('deal_questions').select('*').eq('deal_id', deal.id).order('created_at'),
      supabase.from('deal_deposits').select('*').eq('deal_id', deal.id).order('due_date', { nullsFirst: false }),
      supabase.from('deal_pursuit_costs').select('*').eq('deal_id', deal.id).order('created_at'),
    ])
    setTasks(t.error ? null : (t.data ?? []) as DealChecklistItem[])
    setRequests((r.data ?? []) as DealRequest[])
    setQuestions((q.data ?? []) as DealQuestion[])
    setDeposits((d.data ?? []) as DealDeposit[])
    setCosts((c.data ?? []) as DealPursuitCost[])
  }, [supabase, deal.id])
  useEffect(() => { void load() }, [load])

  const dates = { psa_date: deal.psa_date, dd_end_date: deal.dd_end_date, hard_date: deal.hard_date, financing_deadline: deal.financing_deadline, closing_date: deal.closing_date }
  const startItem = tasks?.find(t => t.template_key === 'sop.start') ?? null
  const startedOn = startItem ? startItem.created_at.slice(0, 10) : null

  // Contact on the deal for each role, first one wins.
  const byRole = new Map<string, PersonOnDeal>()
  for (const p of onDeal) if (!byRole.has(p.role)) byRole.set(p.role, p)

  async function startWorkflow() {
    if (!tasks) return
    if (!startedOn && !window.confirm('Start the acquisition workflow on this deal? It adds the closing tasks, the seller request list and the pursuit budget. Nothing is sent to anyone.')) return
    setBusy(true)
    const on = startedOn ?? todayISO()
    const haveT = new Set(tasks.map(t => t.template_key).filter(Boolean))
    const taskRows = SOP_TASKS.map((t, i) => ({ t, i })).filter(({ t }) => !haveT.has(t.key)).map(({ t, i }) => ({
      deal_id: deal.id, phase: t.phase, section: t.section, category: t.category, title: t.title, template_key: t.key,
      due_date: sopDueDate(t.due, dates, on), contact_id: t.role ? byRole.get(t.role)?.contact_id ?? null : null,
      needs_vendor: !!t.vendor, sort_order: (i + 1) * 10, created_by: userId,
    }))
    // 'sop.start' goes in first so the workflow-started event fires once.
    taskRows.sort((a, b) => (a.template_key === 'sop.start' ? -1 : b.template_key === 'sop.start' ? 1 : 0))
    const haveR = new Set(requests.map(r => r.template_key).filter(Boolean))
    const reqRows = SOP_REQUESTS.map((r, i) => ({ r, i })).filter(({ r }) => !haveR.has(r.key)).map(({ r, i }) => ({
      deal_id: deal.id, grp: r.grp, item: r.item, template_key: r.key, sort_order: (i + 1) * 10, created_by: userId,
    }))
    const haveC = new Set(costs.map(c => c.item))
    const costRows = SOP_COSTS.filter(c => !haveC.has(c.item)).map(c => ({
      deal_id: deal.id, category: c.category, item: c.item, budget: c.budget, created_by: userId,
    }))
    const offer = offers.find(o => o.status === 'accepted') ?? offers.find(o => o.status === 'sent') ?? null
    const depRows = deposits.length === 0 && offer?.earnest_money
      ? [{ deal_id: deal.id, label: 'Earnest money', amount: offer.earnest_money, holder: 'Title / escrow', created_by: userId }]
      : []
    const errs: string[] = []
    if (taskRows.length) {
      const [first, ...rest] = taskRows
      const a = await supabase.from('deal_checklist_items').insert(first)
      if (a.error) errs.push('tasks')
      else if (rest.length) { const b = await supabase.from('deal_checklist_items').insert(rest); if (b.error) errs.push('tasks') }
    }
    if (reqRows.length) { const { error } = await supabase.from('deal_requests').insert(reqRows); if (error) errs.push('requests') }
    if (costRows.length) { const { error } = await supabase.from('deal_pursuit_costs').insert(costRows); if (error) errs.push('budget') }
    if (depRows.length) { const { error } = await supabase.from('deal_deposits').insert(depRows); if (error) errs.push('deposit') }
    setBusy(false)
    if (errs.length) toast(`Could not add the ${errs.join(', ')}`, { tone: 'error' })
    else toast(startedOn ? `Added ${taskRows.length + reqRows.length} missing items` : 'Acquisition workflow started')
    await load()
  }

  // Key dates move (extensions, amendments). Re-date open SOP tasks.
  async function redate() {
    if (!tasks || !startedOn) return
    setBusy(true)
    let changed = 0
    for (const it of tasks) {
      if (isClosed(it.status) || !it.template_key) continue
      const t = SOP_TASK_BY_KEY[it.template_key]
      if (!t) continue
      const due = sopDueDate(t.due, dates, startedOn)
      if (due && due !== it.due_date) {
        const { error } = await supabase.from('deal_checklist_items').update({ due_date: due }).eq('id', it.id)
        if (!error) changed++
      }
    }
    setBusy(false)
    toast(changed ? `Moved ${changed} due date${changed === 1 ? '' : 's'}` : 'Due dates already match the key dates')
    await load()
  }

  if (tasks === null) return null

  const sopTasks = tasks.filter(t => t.template_key?.startsWith('sop.') || t.phase)
  const started = !!startedOn || sopTasks.length > 0
  const relevant = deal.stage === 'offer' || deal.stage === 'under_contract' || deal.stage === 'closed'
  const openTasks = tasks.filter(t => !isClosed(t.status))
  const overdue = openTasks.filter(t => t.due_date && differenceInCalendarDays(parseISO(t.due_date), new Date()) < 0).length
  const doneCount = tasks.length - openTasks.length
  const reqOpen = requests.filter(r => r.status !== 'received' && r.status !== 'na').length
  const qOpen = questions.filter(q => q.status === 'open' || q.status === 'asked').length
  const missingRoles = TEAM_ROLES.filter(r => !byRole.has(r))

  const TABS: { key: Tab; label: string; badge?: number }[] = [
    { key: 'tasks', label: 'Tasks', badge: openTasks.length },
    { key: 'requests', label: 'Seller requests', badge: reqOpen },
    { key: 'questions', label: 'Questions', badge: qOpen },
    { key: 'money', label: 'Deposits and costs' },
    { key: 'team', label: 'Team', badge: started ? missingRoles.length : undefined },
  ]

  return (
    <section id="path-to-close" className={cn('card p-4', relevant && started && 'ring-1 ring-blue-100')}>
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><Route size={14} />Path to close</h2>
        <div className="flex items-center gap-3 text-xs">
          {tasks.length > 0 && (
            <span className="text-slate-500">{doneCount} of {tasks.length} tasks done{overdue > 0 && <span className="text-red-500"> · {overdue} late</span>}</span>
          )}
          {started && <button onClick={() => void redate()} disabled={busy} className="text-slate-500 hover:text-slate-800">Re-date from key dates</button>}
          <button onClick={() => void startWorkflow()} disabled={busy} className={started ? 'text-slate-500 hover:text-slate-800' : 'btn-primary !py-1 !px-3 text-xs'}>
            {started ? 'Add missing items' : 'Start acquisition workflow'}
          </button>
        </div>
      </div>

      {!started && (
        <p className="text-sm text-slate-500">
          {relevant
            ? `Start it once the LOI is countersigned. It adds ${SOP_TASKS.length} tasks across five phases, the ${SOP_REQUESTS.length}-item seller request list and a pursuit budget, dated from the key dates and assigned to the deal's contacts by role.`
            : 'The workflow is for deals with an accepted LOI. You can start it any time.'}
          {tasks.length > 0 && ' Items already on this deal stay as they are.'}
        </p>
      )}

      {started && <PhaseBar tasks={tasks} />}

      {(started || tasks.length > 0) && (
        <>
          <div className="flex gap-1 border-b border-slate-100 mt-3 mb-3 overflow-x-auto">
            {TABS.map(t => (
              <button key={t.key} onClick={() => setTab(t.key)}
                className={cn('px-2.5 py-1.5 text-xs whitespace-nowrap border-b-2 -mb-px',
                  tab === t.key ? 'border-blue-600 text-blue-700 font-medium' : 'border-transparent text-slate-500 hover:text-slate-800')}>
                {t.label}{t.badge ? <span className="ml-1 text-slate-400">{t.badge}</span> : null}
              </button>
            ))}
          </div>
          {tab === 'tasks' && (
            <TasksTab dealId={deal.id} tasks={tasks} setTasks={setTasks} onDeal={onDeal} people={people}
              userId={userId} hideDone={hideDone} setHideDone={setHideDone} reload={load} />
          )}
          {tab === 'requests' && <RequestsTab dealId={deal.id} rows={requests} setRows={setRequests} userId={userId} reload={load} />}
          {tab === 'questions' && <QuestionsTab dealId={deal.id} rows={questions} setRows={setQuestions} onDeal={onDeal} userId={userId} reload={load} />}
          {tab === 'money' && <MoneyTab dealId={deal.id} deposits={deposits} costs={costs} setDeposits={setDeposits} setCosts={setCosts} userId={userId} reload={load} />}
          {tab === 'team' && <TeamTab byRole={byRole} onDeal={onDeal} missing={missingRoles} onAdd={onAddPerson} />}
        </>
      )}
    </section>
  )
}

// ── Phase progress ────────────────────────────────────────────

function PhaseBar({ tasks }: { tasks: DealChecklistItem[] }) {
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {SOP_PHASES.map(p => {
        const list = tasks.filter(t => t.phase === p.value)
        const done = list.filter(t => isClosed(t.status)).length
        const pct = list.length ? Math.round((done / list.length) * 100) : 0
        const late = list.some(t => !isClosed(t.status) && t.due_date && differenceInCalendarDays(parseISO(t.due_date), new Date()) < 0)
        return (
          <div key={p.value} title={p.hint}>
            <div className="text-[11px] text-slate-500 truncate">{p.label}</div>
            <div className="h-1.5 rounded bg-slate-100 overflow-hidden mt-0.5">
              <div className={cn('h-full', late ? 'bg-amber-500' : 'bg-blue-500')} style={{ width: `${pct}%` }} />
            </div>
            <div className="text-[10px] text-slate-400 mt-0.5">{done}/{list.length}</div>
          </div>
        )
      })}
    </div>
  )
}

// ── Tasks ─────────────────────────────────────────────────────

function TasksTab({ dealId, tasks, setTasks, onDeal, people, userId, hideDone, setHideDone, reload }: {
  dealId: string
  tasks: DealChecklistItem[]
  setTasks: Setter<DealChecklistItem[] | null>
  onDeal: PersonOnDeal[]
  people: Pick<UserProfile, 'id' | 'full_name'>[]
  userId: string | null
  hideDone: boolean
  setHideDone: (v: boolean) => void
  reload: () => Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [adding, setAdding] = useState<string | null>(null)
  const [title, setTitle] = useState('')

  async function update(it: DealChecklistItem, fields: Partial<DealChecklistItem>) {
    setTasks(cur => cur?.map(x => (x.id === it.id ? { ...x, ...fields } : x)) ?? cur)
    const { error } = await supabase.from('deal_checklist_items').update(fields).eq('id', it.id)
    if (error) { toast('Could not save', { tone: 'error' }); await reload() }
  }
  async function remove(it: DealChecklistItem) {
    const { error } = await supabase.from('deal_checklist_items').delete().eq('id', it.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await reload()
  }
  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!adding || !title.trim()) return
    const phase = adding === 'other' ? null : adding as DealChecklistItem['phase']
    const maxSort = Math.max(0, ...tasks.filter(t => t.phase === phase).map(t => t.sort_order))
    const { error } = await supabase.from('deal_checklist_items').insert({
      deal_id: dealId, phase, section: phase ? 'Added' : null, category: 'other', title: title.trim(),
      sort_order: maxSort + 5, created_by: userId,
    })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    setTitle(''); setAdding(null)
    await reload()
  }

  const contactOptions = [{ value: '', label: 'No contact' }, ...onDeal.filter(p => p.crm_contacts).map(p => ({
    value: p.contact_id, label: `${p.crm_contacts!.full_name} · ${labelOf(DEAL_CONTACT_ROLES, p.role)}`,
  }))]
  const ownerOptions = [{ value: '', label: 'No owner' }, ...people.map(p => ({ value: p.id, label: p.full_name ?? 'Unnamed user' }))]
  const statusOptions = TASK_STATUSES.map(s => ({ value: s.value, label: s.label }))
  const groups: { key: string; label: string; hint?: string }[] = [
    ...SOP_PHASES.map(p => ({ key: p.value as string, label: p.label, hint: p.hint })),
    { key: 'other', label: 'Other items' },
  ]

  return (
    <div>
      <div className="flex justify-end mb-1">
        <button onClick={() => setHideDone(!hideDone)} className="text-xs text-slate-500 hover:text-slate-800">{hideDone ? 'Show done' : 'Hide done'}</button>
      </div>
      <div className="space-y-4">
        {groups.map(g => {
          const all = tasks.filter(t => (g.key === 'other' ? !t.phase : t.phase === g.key))
          if (all.length === 0 && adding !== g.key) return null
          const list = all.filter(t => !(hideDone && isClosed(t.status)))
          const sections = Array.from(new Set(list.map(t => t.section ?? '')))
          return (
            <div key={g.key}>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium text-slate-600 uppercase tracking-wide" title={g.hint}>{g.label}
                  <span className="normal-case tracking-normal text-slate-400"> · {all.filter(t => isClosed(t.status)).length}/{all.length}</span></h3>
                <button onClick={() => { setAdding(g.key); setTitle('') }} className="text-slate-400 hover:text-blue-600" aria-label={`Add to ${g.label}`}><Plus size={12} /></button>
              </div>
              {sections.map(sec => (
                <div key={sec || 'none'} className="mt-1">
                  {sec && <div className="text-[11px] text-slate-400 mt-1">{sec}</div>}
                  <ul className="divide-y divide-slate-50">
                    {list.filter(t => (t.section ?? '') === sec).map(it => {
                      const rel = isClosed(it.status) ? null : relDays(it.due_date)
                      return (
                        <li key={it.id} className="py-1.5 flex items-center gap-2 flex-wrap text-sm">
                          <InlineSelect value={it.status} options={statusOptions} onSave={v => void update(it, { status: v as DealChecklistItem['status'] })}
                            trigger={<span className={cn('text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap',
                              it.status === 'done' ? 'border-green-200 text-green-700' : it.status === 'blocked' ? 'border-red-200 text-red-600'
                                : it.status === 'in_progress' ? 'border-blue-200 text-blue-700' : it.status === 'na' ? 'border-slate-200 text-slate-400' : 'border-slate-200 text-slate-500')}>
                              {labelOf(TASK_STATUSES, it.status)}</span>} />
                          <div className={cn('flex-1 min-w-[12rem]', isClosed(it.status) ? 'text-slate-400 line-through' : 'text-slate-800')}>
                            <InlineText value={it.title} onSave={v => { if (v.trim()) void update(it, { title: v.trim() }) }} />
                          </div>
                          {it.needs_vendor && (
                            <span className="text-[11px] text-slate-500 flex items-center gap-1">
                              <Flag size={10} className={it.vendor ? 'text-slate-300' : 'text-amber-500'} />
                              <InlineText value={it.vendor} placeholder="Vendor" onSave={v => void update(it, { vendor: v.trim() || null })} />
                            </span>
                          )}
                          {it.needs_vendor && (
                            <span className="text-[11px] text-slate-500 w-20">
                              <InlineText value={it.cost == null ? '' : formatCurrency(it.cost)} placeholder="Cost"
                                onSave={v => void update(it, { cost: parseMoney(v) })} />
                            </span>
                          )}
                          <InlineSelect value={it.contact_id ?? ''} options={contactOptions} onSave={v => void update(it, { contact_id: v || null })}
                            trigger={<span className="text-[11px] text-slate-500 max-w-[9rem] truncate inline-block align-middle">
                              {onDeal.find(p => p.contact_id === it.contact_id)?.crm_contacts?.full_name ?? 'Contact'}</span>} />
                          <InlineSelect value={it.owner_id ?? ''} options={ownerOptions} onSave={v => void update(it, { owner_id: v || null })}
                            trigger={<span className="text-[11px] text-slate-500">{people.find(p => p.id === it.owner_id)?.full_name ?? 'Owner'}</span>} />
                          <InlineDate value={it.due_date} emptyLabel="No date" onSave={d => void update(it, { due_date: d })} />
                          {rel && rel.tone !== 'ok' && <span className={cn('text-[11px]', rel.tone === 'late' ? 'text-red-500' : 'text-amber-600')}>{rel.text}</span>}
                          <button onClick={() => { if (window.confirm(`Remove "${it.title}"?`)) void remove(it) }} className="text-slate-300 hover:text-red-600" aria-label="Remove task"><Trash2 size={11} /></button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
              {adding === g.key && (
                <form onSubmit={add} className="flex gap-2 mt-1">
                  <input value={title} onChange={e => setTitle(e.target.value)} autoFocus className="input-sm" placeholder="New task" />
                  <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Add</button>
                  <button type="button" onClick={() => setAdding(null)} className="btn-ghost text-xs">Cancel</button>
                </form>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

// ── Seller requests ───────────────────────────────────────────

function RequestsTab({ dealId, rows, setRows, userId, reload }: {
  dealId: string; rows: DealRequest[]; setRows: Setter<DealRequest[]>; userId: string | null; reload: () => Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [newItem, setNewItem] = useState('')
  const [grp, setGrp] = useState<DealRequest['grp']>('general')

  async function update(r: DealRequest, fields: Partial<DealRequest>) {
    const today = todayISO()
    if (fields.status === 'requested' && !r.requested_at) fields.requested_at = today
    if (fields.status === 'received' && !r.received_at) fields.received_at = today
    setRows(cur => cur.map(x => (x.id === r.id ? { ...x, ...fields } : x)))
    const { error } = await supabase.from('deal_requests').update(fields).eq('id', r.id)
    if (error) { toast('Could not save', { tone: 'error' }); await reload() }
  }
  async function markAllRequested() {
    const open = rows.filter(r => r.status === 'open')
    if (!open.length) return
    const { error } = await supabase.from('deal_requests').update({ status: 'requested', requested_at: todayISO() }).in('id', open.map(r => r.id))
    if (error) { toast('Could not save', { tone: 'error' }); return }
    toast(`Marked ${open.length} as requested`)
    await reload()
  }
  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!newItem.trim()) return
    const { error } = await supabase.from('deal_requests').insert({ deal_id: dealId, grp, item: newItem.trim(), sort_order: 9999, created_by: userId })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    setNewItem('')
    await reload()
  }

  const received = rows.filter(r => r.status === 'received' || r.status === 'na').length
  const statusOptions = REQUEST_STATUSES.map(s => ({ value: s.value, label: s.label }))
  return (
    <div>
      <div className="flex items-center justify-between mb-2 text-xs">
        <span className="text-slate-500">{received} of {rows.length} received or not applicable. The list matches Exhibit A of the LOI; send it to the broker yourself.</span>
        {rows.some(r => r.status === 'open') && <button onClick={() => void markAllRequested()} className="text-blue-600 hover:underline whitespace-nowrap">Mark all as requested</button>}
      </div>
      <div className="space-y-3">
        {REQUEST_GROUPS.map(g => {
          const list = rows.filter(r => r.grp === g.value)
          if (!list.length) return null
          return (
            <div key={g.value}>
              <h3 className="text-xs font-medium text-slate-600 uppercase tracking-wide">{g.label}</h3>
              <ul className="divide-y divide-slate-50">
                {list.map(r => {
                  const chase = r.status === 'requested' || r.status === 'partial' ? relDays(r.follow_up_at) : null
                  return (
                    <li key={r.id} className="py-1.5 flex items-center gap-2 flex-wrap text-sm">
                      <InlineSelect value={r.status} options={statusOptions} onSave={v => void update(r, { status: v as DealRequest['status'] })}
                        trigger={<span className={cn('text-[11px] px-1.5 py-0.5 rounded border whitespace-nowrap',
                          r.status === 'received' ? 'border-green-200 text-green-700' : r.status === 'partial' ? 'border-amber-200 text-amber-700'
                            : r.status === 'requested' ? 'border-blue-200 text-blue-700' : 'border-slate-200 text-slate-500')}>{labelOf(REQUEST_STATUSES, r.status)}</span>} />
                      <div className={cn('flex-1 min-w-[12rem]', r.status === 'received' || r.status === 'na' ? 'text-slate-400' : 'text-slate-800')}>
                        <InlineText value={r.item} onSave={v => { if (v.trim()) void update(r, { item: v.trim() }) }} />
                      </div>
                      {r.requested_at && <span className="text-[11px] text-slate-400">asked {formatDate(r.requested_at)}</span>}
                      {(r.status === 'requested' || r.status === 'partial') && (
                        <span className="text-[11px] text-slate-500 flex items-center gap-1">chase
                          <InlineDate value={r.follow_up_at} emptyLabel="set date" onSave={d => void update(r, { follow_up_at: d })} />
                          {chase && chase.tone !== 'ok' && <span className={chase.tone === 'late' ? 'text-red-500' : 'text-amber-600'}>{chase.text}</span>}
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500 w-40 truncate"><InlineText value={r.notes} placeholder="Note" onSave={v => void update(r, { notes: v.trim() || null })} /></span>
                    </li>
                  )
                })}
              </ul>
            </div>
          )
        })}
      </div>
      <form onSubmit={add} className="flex gap-2 mt-3">
        <select value={grp} onChange={e => setGrp(e.target.value as DealRequest['grp'])} className="input-sm !w-auto">
          {REQUEST_GROUPS.map(g => <option key={g.value} value={g.value}>{g.label}</option>)}
        </select>
        <input value={newItem} onChange={e => setNewItem(e.target.value)} className="input-sm" placeholder="Add a request" />
        <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Add</button>
      </form>
    </div>
  )
}

// ── Questions for the broker, seller, lender or the site walk ──

function QuestionsTab({ dealId, rows, setRows, onDeal, userId, reload }: {
  dealId: string; rows: DealQuestion[]; setRows: Setter<DealQuestion[]>
  onDeal: PersonOnDeal[]; userId: string | null; reload: () => Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [q, setQ] = useState('')
  const [kind, setKind] = useState<DealQuestion['kind']>('broker')
  const [impact, setImpact] = useState<DealQuestion['impact']>('medium')
  const [showClosed, setShowClosed] = useState(false)

  async function update(r: DealQuestion, fields: Partial<DealQuestion>) {
    const now = todayISO()
    if (fields.status === 'asked' && !r.asked_at) fields.asked_at = now
    if (fields.answer && !r.answered_at) { fields.answered_at = now; if (r.status === 'open' || r.status === 'asked') fields.status = 'answered' }
    setRows(cur => cur.map(x => (x.id === r.id ? { ...x, ...fields } : x)))
    const { error } = await supabase.from('deal_questions').update(fields).eq('id', r.id)
    if (error) { toast('Could not save', { tone: 'error' }); await reload() }
  }
  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!q.trim()) return
    const asked_of = kind === 'broker' ? onDeal.find(p => p.role === 'listing_broker')?.contact_id ?? null : null
    const { error } = await supabase.from('deal_questions').insert({ deal_id: dealId, kind, impact, question: q.trim(), asked_of, created_by: userId })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    setQ('')
    await reload()
  }

  const open = (s: string) => s === 'open' || s === 'asked'
  const list = rows
    .filter(r => showClosed || open(r.status))
    .sort((a, b) => IMPACTS.findIndex(i => i.value === a.impact) - IMPACTS.findIndex(i => i.value === b.impact))
  return (
    <div>
      <div className="flex items-center justify-between mb-2 text-xs">
        <span className="text-slate-500">Things to ask or confirm before the study period ends. High-impact first.</span>
        <button onClick={() => setShowClosed(s => !s)} className="text-slate-500 hover:text-slate-800">{showClosed ? 'Hide answered' : 'Show answered'}</button>
      </div>
      {list.length === 0 && <p className="text-sm text-slate-400">No open questions.</p>}
      <ul className="divide-y divide-slate-50">
        {list.map(r => (
          <li key={r.id} className="py-2 text-sm">
            <div className="flex items-center gap-2 flex-wrap">
              <InlineSelect value={r.impact} options={IMPACTS.map(i => ({ value: i.value, label: i.label }))} onSave={v => void update(r, { impact: v as DealQuestion['impact'] })}
                trigger={<span className={cn('text-[11px] px-1.5 py-0.5 rounded border', r.impact === 'high' ? 'border-red-200 text-red-600' : r.impact === 'medium' ? 'border-amber-200 text-amber-700' : 'border-slate-200 text-slate-500')}>{labelOf(IMPACTS, r.impact)}</span>} />
              <span className="text-[11px] text-slate-400">{labelOf(QUESTION_KINDS, r.kind)}</span>
              <div className="flex-1 min-w-[12rem] text-slate-800"><InlineText value={r.question} onSave={v => { if (v.trim()) void update(r, { question: v.trim() }) }} /></div>
              <InlineSelect value={r.status} options={QUESTION_STATUSES.map(s => ({ value: s.value, label: s.label }))} onSave={v => void update(r, { status: v as DealQuestion['status'] })} />
            </div>
            <div className="text-xs text-slate-600 mt-0.5 pl-1">
              <InlineText value={r.answer} placeholder="Answer" multiline onSave={v => void update(r, { answer: v.trim() || null })} />
            </div>
          </li>
        ))}
      </ul>
      <form onSubmit={add} className="flex gap-2 mt-3 flex-wrap">
        <select value={kind} onChange={e => setKind(e.target.value as DealQuestion['kind'])} className="input-sm !w-auto">
          {QUESTION_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
        </select>
        <select value={impact} onChange={e => setImpact(e.target.value as DealQuestion['impact'])} className="input-sm !w-auto">
          {IMPACTS.map(k => <option key={k.value} value={k.value}>{k.label} impact</option>)}
        </select>
        <input value={q} onChange={e => setQ(e.target.value)} className="input-sm flex-1 min-w-[12rem]" placeholder="Add a question" />
        <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Add</button>
      </form>
    </div>
  )
}

// ── Deposits and pursuit costs ────────────────────────────────

function MoneyTab({ dealId, deposits, costs, setDeposits, setCosts, userId, reload }: {
  dealId: string; deposits: DealDeposit[]; costs: DealPursuitCost[]
  setDeposits: Setter<DealDeposit[]>
  setCosts: Setter<DealPursuitCost[]>
  userId: string | null; reload: () => Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])

  async function updDep(d: DealDeposit, fields: Partial<DealDeposit>) {
    setDeposits(cur => cur.map(x => (x.id === d.id ? { ...x, ...fields } : x)))
    const { error } = await supabase.from('deal_deposits').update(fields).eq('id', d.id)
    if (error) { toast('Could not save', { tone: 'error' }); await reload() }
  }
  async function updCost(c: DealPursuitCost, fields: Partial<DealPursuitCost>) {
    setCosts(cur => cur.map(x => (x.id === c.id ? { ...x, ...fields } : x)))
    const { error } = await supabase.from('deal_pursuit_costs').update(fields).eq('id', c.id)
    if (error) { toast('Could not save', { tone: 'error' }); await reload() }
  }
  async function addDeposit() {
    const { error } = await supabase.from('deal_deposits').insert({ deal_id: dealId, label: deposits.length ? 'Additional deposit' : 'Earnest money', created_by: userId })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    await reload()
  }
  async function addCost() {
    const { error } = await supabase.from('deal_pursuit_costs').insert({ deal_id: dealId, item: 'New cost', category: 'other', created_by: userId })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    await reload()
  }
  async function removeCost(c: DealPursuitCost) {
    const { error } = await supabase.from('deal_pursuit_costs').delete().eq('id', c.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await reload()
  }

  const atRisk = deposits.filter(d => d.paid_at).reduce((s, d) => s + (d.amount ?? 0), 0)
  const budget = costs.reduce((s, c) => s + (c.budget ?? 0), 0)
  const incurred = costs.reduce((s, c) => s + (c.incurred ?? 0), 0)
  const money = (v: number | null) => (v == null ? '' : formatCurrency(v))

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-slate-600 uppercase tracking-wide">Deposits <span className="normal-case tracking-normal text-slate-400">· {formatCurrency(atRisk)} paid</span></h3>
          <button onClick={() => void addDeposit()} className="text-slate-400 hover:text-blue-600" aria-label="Add deposit"><Plus size={12} /></button>
        </div>
        {deposits.length === 0 && <p className="text-sm text-slate-400">No deposits yet. Starting the workflow adds the earnest money from the accepted offer.</p>}
        <table className="w-full text-sm mt-1">
          <thead><tr className="text-[11px] text-slate-400 text-left"><th className="font-normal">Deposit</th><th className="font-normal">Amount</th><th className="font-normal">Due</th><th className="font-normal">Paid</th><th className="font-normal">Refundable until</th><th className="font-normal">Held by</th></tr></thead>
          <tbody>
            {deposits.map(d => {
              const hard = !d.paid_at ? null : d.refundable_until ? relDays(d.refundable_until) : null
              return (
                <tr key={d.id} className="border-t border-slate-50">
                  <td className="py-1"><InlineText value={d.label} onSave={v => { if (v.trim()) void updDep(d, { label: v.trim() }) }} /></td>
                  <td><InlineText value={money(d.amount)} placeholder="$" onSave={v => void updDep(d, { amount: parseMoney(v) })} /></td>
                  <td><InlineDate value={d.due_date} emptyLabel="—" onSave={v => void updDep(d, { due_date: v })} /></td>
                  <td><InlineDate value={d.paid_at} emptyLabel="Not paid" onSave={v => void updDep(d, { paid_at: v })} /></td>
                  <td className="whitespace-nowrap"><InlineDate value={d.refundable_until} emptyLabel="—" onSave={v => void updDep(d, { refundable_until: v })} />
                    {hard && hard.tone !== 'ok' && <span className={cn('ml-1 text-[11px]', hard.tone === 'late' ? 'text-red-500' : 'text-amber-600')}>{hard.tone === 'late' ? 'hard' : `goes hard ${hard.text}`}</span>}</td>
                  <td><InlineText value={d.holder} placeholder="—" onSave={v => void updDep(d, { holder: v.trim() || null })} /></td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div>
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-medium text-slate-600 uppercase tracking-wide">Pursuit costs <span className="normal-case tracking-normal text-slate-400">· {formatCurrency(incurred)} of {formatCurrency(budget)} budget</span></h3>
          <button onClick={() => void addCost()} className="text-slate-400 hover:text-blue-600" aria-label="Add cost"><Plus size={12} /></button>
        </div>
        <table className="w-full text-sm mt-1">
          <thead><tr className="text-[11px] text-slate-400 text-left"><th className="font-normal">Item</th><th className="font-normal">Type</th><th className="font-normal">Vendor</th><th className="font-normal">Budget</th><th className="font-normal">Incurred</th><th className="font-normal">Ordered</th><th className="font-normal">Received</th><th /></tr></thead>
          <tbody>
            {costs.map(c => (
              <tr key={c.id} className="border-t border-slate-50">
                <td className="py-1"><InlineText value={c.item} onSave={v => { if (v.trim()) void updCost(c, { item: v.trim() }) }} /></td>
                <td><InlineSelect value={c.category} options={COST_CATEGORIES.map(x => ({ value: x.value, label: x.label }))} onSave={v => void updCost(c, { category: v as DealPursuitCost['category'] })}
                  trigger={<span className="text-[11px] text-slate-500">{labelOf(COST_CATEGORIES, c.category)}</span>} /></td>
                <td><InlineText value={c.vendor} placeholder="—" onSave={v => void updCost(c, { vendor: v.trim() || null })} /></td>
                <td><InlineText value={money(c.budget)} placeholder="$" onSave={v => void updCost(c, { budget: parseMoney(v) })} /></td>
                <td className={cn(c.incurred != null && c.budget != null && c.incurred > c.budget && 'text-red-600')}>
                  <InlineText value={money(c.incurred)} placeholder="$" onSave={v => void updCost(c, { incurred: parseMoney(v) })} /></td>
                <td><InlineDate value={c.ordered_at} emptyLabel="—" onSave={v => void updCost(c, { ordered_at: v })} /></td>
                <td><InlineDate value={c.received_at} emptyLabel="—" onSave={v => void updCost(c, { received_at: v })} /></td>
                <td><button onClick={() => { if (window.confirm(`Remove "${c.item}"?`)) void removeCost(c) }} className="text-slate-300 hover:text-red-600" aria-label="Remove cost"><Trash2 size={11} /></button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

// ── Transaction team ─────────────────────────────────────────

function TeamTab({ byRole, onDeal, missing, onAdd }: {
  byRole: Map<string, PersonOnDeal>; onDeal: PersonOnDeal[]; missing: readonly string[]; onAdd: () => void
}) {
  const others = onDeal.filter(p => !(TEAM_ROLES as readonly string[]).includes(p.role))
  return (
    <div>
      <div className="flex items-center justify-between mb-2 text-xs">
        <span className="text-slate-500">{missing.length ? `${missing.length} roles not filled yet. Tasks pick up the contact for their role when the workflow starts.` : 'Every transaction role is filled.'}</span>
        <button onClick={onAdd} className="text-blue-600 hover:underline flex items-center gap-1"><Users size={12} />Add a contact</button>
      </div>
      <ul className="grid sm:grid-cols-2 gap-x-6">
        {TEAM_ROLES.map(r => {
          const p = byRole.get(r)
          return (
            <li key={r} className="py-1 flex items-center justify-between text-sm border-b border-slate-50">
              <span className="text-slate-500">{labelOf(DEAL_CONTACT_ROLES, r)}</span>
              {p?.crm_contacts
                ? <span className="text-slate-800 truncate ml-2">{p.crm_contacts.full_name}{p.crm_contacts.crm_organizations?.name ? <span className="text-slate-400"> · {p.crm_contacts.crm_organizations.name}</span> : null}</span>
                : <span className="text-amber-600 text-xs">Not set</span>}
            </li>
          )
        })}
      </ul>
      {others.length > 0 && (
        <p className="text-xs text-slate-400 mt-2">Also on the deal: {others.map(p => `${p.crm_contacts?.full_name ?? 'Unknown'} (${labelOf(DEAL_CONTACT_ROLES, p.role)})`).join(', ')}</p>
      )}
    </div>
  )
}
