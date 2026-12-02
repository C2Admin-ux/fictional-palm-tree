'use client'

// DashboardLanes — the daily guide's client shell, and the OWNER of
// "today". The server page runs the queries and passes RAW source rows
// through; this component computes todayISO() locally (the server's
// today is only a first-paint fallback, recomputed on mount) and
// assembles Today, Decisions (days-left labels included), and This Week
// via the pure selectors in lib/dashboard/signals.ts. Everything
// re-derives whenever client task state changes (complete / snooze /
// undo) or a c2:task-created broadcast lands — a broadcast task due
// within the horizon joins the week lane too, and a snoozed Today row
// re-buckets under its weekday (or leaves the guide with one muted
// "snoozed" mention). Only Portfolio Pulse still arrives
// server-rendered as a node.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { Task, Contact, Property, CapexProject } from '@/lib/supabase/types'
import {
  buildTodaySignals, buildStaleFlagSignals,
  capToday, capSignals, selectTodayTasks, selectWeekTasks, selectWaitingBids,
  seasonalWindows, assembleDecisions, isOverdueSignal, signalAgeDays, daysBetween,
  DECISIONS_CAP,
  type DashboardTask, type TaskSignal, type TodayLinkSignal,
  type StaleFlagSourceRow,
  type CapexSignalRow, type DecisionContractRow, type DecisionPolicyRow,
  type SeasonSettingRow, type DecisionSignal, type WeekdayGroup,
  type WaitingBidsSignal, type SeasonalWindowLine,
} from '@/lib/dashboard/signals'
import { openSubtasksOf } from '@/lib/tasks/subtasks'
import { TASK_CREATED_EVENT } from '@/lib/tasks/create'
import {
  type TaskStore, toggleDoneOptimistic, snoozeTaskOptimistic, patchTaskOptimistic,
} from '@/lib/tasks/mutations'
import { CompleteCircle, StatusPill, FollowUpChip } from '@/components/tasks/row-cells'
import { InlineSelect, InlineText, PRIORITY_OPTIONS } from '@/components/ui/inline-edit'
import { TaskFormModal } from '@/components/tasks/task-form-modal'
import type { TaskWithRelations } from '@/components/tasks/task-row'
import { toast } from '@/components/ui/toast'
import { SnoozeMenu } from '@/components/tasks/snooze-menu'
import { DueMenu } from '@/components/tasks/due-menu'
import { CollapseOnComplete, useExitingRows, type ExitPhase } from '@/components/tasks/complete-collapse'
import {
  cn, todayISO, formatDate, formatDateShort, propertyColor, propertyAbbr, PRIORITY_DOT,
} from '@/lib/utils'
import {
  Flag, ChevronRight, Sun, Moon, Pencil,
  Scale, FileSignature, Shield, HardHat, CalendarRange, CalendarClock,
  CalendarDays,
} from 'lucide-react'

// Small shared chip — property context on any row type. Full name from
// md up, 2-letter abbreviation below (one breakpoint for every lane).
export function PropertyChip({ name, abbrBelow = 'md' }: { name: string; abbrBelow?: 'md' | 'never' }) {
  const pc = propertyColor(name)
  return (
    <>
      <span
        className={cn('flex-shrink-0 max-w-[13ch] truncate text-xs font-medium px-1.5 py-0.5 rounded',
          abbrBelow === 'md' && 'hidden md:inline-block')}
        style={{ background: `${pc}18`, color: pc }}>
        {name}
      </span>
      {abbrBelow === 'md' && (
        <span className="md:hidden flex-shrink-0 text-[10px] font-semibold px-1 py-0.5 rounded"
          style={{ background: `${pc}18`, color: pc }} title={name}>
          {propertyAbbr(name)}
        </span>
      )}
    </>
  )
}

// One row shell for every lane: icon/content/badges in a 34px line with
// the shared border + spacing. Links get the hover affordance.
function SignalRow({ href, className, children }: {
  href?: string
  className?: string
  children: React.ReactNode
}) {
  const base = 'flex items-center gap-2 px-4 py-1.5 min-h-[34px] border-b border-slate-200/70 last:border-0'
  if (href != null) {
    return (
      <Link href={href} className={cn(base, 'hover:bg-slate-50 transition-colors', className)}>
        {children}
      </Link>
    )
  }
  return <div className={cn(base, className)}>{children}</div>
}

const LINK_ICONS = {
  stale_flags: Flag,
} as const

const LINK_ICON_TONES = {
  stale_flags: 'text-red-500',
} as const

export function DashboardLanes({
  initialTasks, flagRows,
  capexSignals, contracts, policies, seasonSettings, activePropertyIds,
  userId, serverToday, propertyNames, pulse,
}: {
  // ALL my open tasks (subtasks included — completing a parent must
  // sweep its children exactly like the tasks page does).
  initialTasks: DashboardTask[]
  // Raw signal source rows (null = that query failed; section omitted).
  flagRows: StaleFlagSourceRow[] | null
  capexSignals: CapexSignalRow[] | null
  contracts: DecisionContractRow[] | null
  policies: DecisionPolicyRow[] | null
  seasonSettings: SeasonSettingRow[]
  activePropertyIds: string[]
  userId: string | null
  // The server's today — first-paint fallback only; the client's local
  // calendar takes over on mount.
  serverToday: string
  // property_id → name, for enriching broadcast-inserted bare rows
  propertyNames: Record<string, string>
  pulse: React.ReactNode
}) {
  const supabase = useMemo(() => createClient(), [])
  const [tasks, setTasks] = useState<DashboardTask[]>(initialTasks)
  const tasksRef = useRef(tasks); tasksRef.current = tasks

  // The client owns "today": recompute locally on mount so a UTC server
  // rendering at local 8pm can't shift the whole guide a day forward.
  const [today, setToday] = useState(serverToday)
  useEffect(() => { setToday(todayISO()) }, [])

  // Tasks snoozed from this dashboard session — if one re-buckets into
  // the week lane it just moves; if it leaves the guide entirely, a
  // single muted line below Today says so.
  const [snoozedIds, setSnoozedIds] = useState<ReadonlySet<string>>(new Set())

  const store: TaskStore = useMemo(() => ({
    update: (id, fields) => setTasks(prev => prev.map(t => t.id === id ? { ...t, ...fields } : t)),
    // Idempotent by id — inserts arrive from the broadcast AND from
    // recurrence spawns inside the completion mutation.
    insert: task => setTasks(prev => prev.some(t => t.id === task.id)
      ? prev
      : [...prev, {
          ...task,
          properties: (task as DashboardTask).properties
            ?? (task.property_id != null && propertyNames[task.property_id]
              ? { name: propertyNames[task.property_id] }
              : null),
        }]),
    remove: id => setTasks(prev => prev.filter(t => t.id !== id)),
  }), [propertyNames])

  // Tasks captured on other surfaces broadcast themselves — insert and
  // let the selectors decide relevance (due today ranks into Today, due
  // within the horizon lands in its weekday, an undated capture simply
  // doesn't select).
  useEffect(() => {
    function onTaskCreated(e: Event) {
      const task = (e as CustomEvent<Task>).detail
      if (task?.id) store.insert(task)
    }
    window.addEventListener(TASK_CREATED_EVENT, onTaskCreated)
    return () => window.removeEventListener(TASK_CREATED_EVENT, onTaskCreated)
  }, [store])

  // Presentation-only completion exit (same RTM feel as the tasks page):
  // the mutation fires immediately; the snapshot keeps the row in place
  // while the check pops and the row collapses out of the lane.
  const { begin: beginExit, cancel: cancelExit, overlay, phaseOf } = useExitingRows<DashboardTask>()
  const renderTasks = useMemo(() => overlay(tasks), [overlay, tasks])

  const completeTask = useCallback((task: DashboardTask) => {
    if (!beginExit(task)) return
    void toggleDoneOptimistic(supabase, store, task, {
      openSubtasks: openSubtasksOf(tasksRef.current, task.id),
      onRevert: () => cancelExit(task.id),
    })
  }, [supabase, store, beginExit, cancelExit])

  const setDue = useCallback((task: DashboardTask, date: string | null) => {
    void patchTaskOptimistic(supabase, store, task, { due_date: date })
  }, [supabase, store])

  // Inline status / priority / follow-up edits — the same optimistic
  // patch the tasks page rows use, so the guide re-ranks immediately.
  const patchTask = useCallback((task: DashboardTask, fields: Partial<Task>) => {
    void patchTaskOptimistic(supabase, store, task, fields)
  }, [supabase, store])

  // Full editor, opened in place (RTM-style: everything about a task is
  // editable from wherever you see it). The row is re-read WITH its
  // contacts first — the modal re-syncs task_contacts on save, so
  // opening it from a contact-less dashboard row would wipe them. The
  // select lists load once, on first open.
  const [editing, setEditing] = useState<TaskWithRelations | null>(null)
  const [modalData, setModalData] = useState<{
    properties: Property[]; contacts: Contact[]; capexProjects: CapexProject[]
  } | null>(null)
  const openEditor = useCallback(async (task: DashboardTask) => {
    const [row, lists] = await Promise.all([
      supabase.from('tasks')
        .select('*, properties(name), task_contacts(contact_id, contacts(*))')
        .eq('id', task.id).maybeSingle(),
      modalData != null ? null : Promise.all([
        supabase.from('properties').select('*').eq('status', 'active').order('name'),
        supabase.from('contacts').select('*').order('full_name'),
        supabase.from('capex_projects').select('id, title, property_id')
          .in('status', ['planning', 'approved', 'in_progress']).order('title'),
      ]),
    ])
    if (row.error || !row.data) { toast('Could not open task', { tone: 'error' }); return }
    if (lists) {
      const [p, c, x] = lists
      setModalData({
        properties: (p.data ?? []) as Property[],
        contacts: (c.data ?? []) as Contact[],
        capexProjects: (x.data ?? []) as CapexProject[],
      })
    }
    const { task_contacts, ...rest } = row.data as unknown as DashboardTask & {
      task_contacts: { contact_id: string; contacts: Contact | null }[] | null
    }
    setEditing({
      ...rest,
      contacts: (task_contacts ?? []).map(tc => tc.contacts).filter((c): c is Contact => Boolean(c)),
    })
  }, [supabase, modalData])

  // After a modal save, re-read just that row so every lane re-derives.
  const refreshTask = useCallback(async (id: string) => {
    const { data } = await supabase.from('tasks')
      .select('*, properties(name)').eq('id', id).maybeSingle()
    if (data) store.update(id, data as unknown as DashboardTask)
    else store.remove(id)
  }, [supabase, store])

  const snoozeTask = useCallback((task: DashboardTask, date: string) => {
    snoozeTaskOptimistic(supabase, store, task, date)
    setSnoozedIds(prev => new Set(prev).add(task.id))
  }, [supabase, store])

  // ── Lane assembly — all client-side, all against local `today` ──
  const signals = useMemo(() => buildTodaySignals({
    tasks: selectTodayTasks(renderTasks, userId, today),
    staleFlags: buildStaleFlagSignals(flagRows, today),
  }, today), [renderTasks, userId, today, flagRows])

  const { shown, moreTasks } = capToday(signals)
  const overdueCount = signals.filter(s => isOverdueSignal(s, today)).length

  const decisions = useMemo(
    () => assembleDecisions({ capex: capexSignals, contracts, policies }, today),
    [capexSignals, contracts, policies, today])
  const weekGroups = useMemo(
    () => selectWeekTasks(tasks, userId, today), [tasks, userId, today])
  const waitingBids = useMemo(
    () => selectWaitingBids(capexSignals, today), [capexSignals, today])
  const seasons = useMemo(
    () => seasonalWindows(today, seasonSettings, activePropertyIds),
    [today, seasonSettings, activePropertyIds])

  // Session-snoozed tasks that no longer appear anywhere in the guide
  // (not Today, not any weekday) — surfaced as one muted line so the
  // row doesn't just vanish.
  const snoozedAway = useMemo(() => {
    if (snoozedIds.size === 0) return []
    const inGuide = new Set([
      ...signals.filter((s): s is TaskSignal => s.kind === 'task').map(s => s.id),
      ...weekGroups.flatMap(g => g.tasks.map(t => t.id)),
    ])
    return Array.from(snoozedIds)
      .map(id => tasks.find(t => t.id === id))
      .filter((t): t is DashboardTask =>
        t != null && t.status !== 'done' && !inGuide.has(t.id) &&
        t.snoozed_until != null && t.snoozed_until > today)
  }, [snoozedIds, signals, weekGroups, tasks, today])

  return (
    <div className="space-y-5">
      {/* ── 1 · TODAY ─────────────────────────────────────── */}
      <section className="card">
        <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-200">
          <Sun size={14} className="text-amber-500" />
          <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Today</h2>
          <span className="text-xs text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">{signals.length}</span>
          {overdueCount > 0 && (
            <span className="text-xs text-red-600 bg-red-50 px-1.5 py-0.5 rounded-full font-medium">
              {overdueCount} overdue
            </span>
          )}
        </div>
        {shown.length === 0 ? (
          <p className="px-4 py-5 text-sm text-slate-400">Nothing needs you today — enjoy the quiet ✓</p>
        ) : shown.map(s => s.kind === 'task'
          ? <TodayTaskRow key={s.id} signal={s} today={today}
              exitPhase={phaseOf(s.id)} onComplete={completeTask} onSnooze={snoozeTask} onDue={setDue} onPatch={patchTask} onEdit={openEditor} />
          : <TodayLinkRow key={s.id} signal={s} />)}
        {moreTasks > 0 && (
          <Link href="/tasks" className="block px-4 py-2 text-xs text-blue-600 hover:underline">
            {moreTasks} more task{moreTasks === 1 ? '' : 's'} →
          </Link>
        )}
        {snoozedAway.length > 0 && (
          <p className="flex items-center gap-1.5 px-4 py-1.5 text-xs text-slate-400 border-t border-slate-200/70">
            <Moon size={11} className="flex-shrink-0" />
            {snoozedAway.length === 1
              ? <>snoozed &ldquo;{snoozedAway[0].title}&rdquo; — wakes {formatDateShort(snoozedAway[0].snoozed_until)}</>
              : <>{snoozedAway.length} tasks snoozed out of the guide</>}
          </p>
        )}
      </section>

      {/* ── 2 · DECISIONS WAITING ─────────────────────────── */}
      <DecisionsLane signals={decisions} today={today} />

      {/* ── 3 · THIS WEEK ─────────────────────────────────── */}
      <WeekLane groups={weekGroups} waitingBids={waitingBids} seasons={seasons}
        onComplete={completeTask} onSnooze={snoozeTask} onDue={setDue} onPatch={patchTask} onEdit={openEditor} />

      {/* ── 4 · PORTFOLIO PULSE ───────────────────────────── */}
      {pulse}

      {editing && modalData && (
        <TaskFormModal
          task={editing}
          properties={modalData.properties}
          contacts={modalData.contacts}
          capexProjects={modalData.capexProjects}
          allTasks={tasks}
          onComplete={t => completeTask(t as DashboardTask)}
          onClose={() => setEditing(null)}
          onSave={() => { const id = editing.id; setEditing(null); void refreshTask(id) }}
        />
      )}
    </div>
  )
}

// One interactive task row: complete circle + title + property chip +
// due accent + snooze — the tasks page affordances, dashboard-compact.
function TodayTaskRow({ signal, today, exitPhase, onComplete, onSnooze, onDue, onPatch, onEdit }: {
  signal: TaskSignal
  today: string
  exitPhase: ExitPhase | null
  onComplete: (task: DashboardTask) => void
  onSnooze: (task: DashboardTask, date: string) => void
  onDue: (task: DashboardTask, date: string | null) => void
  onPatch: (task: DashboardTask, fields: Partial<Task>) => void
  onEdit: (task: DashboardTask) => void
}) {
  const t = signal.task
  const overdue = isOverdueSignal(signal, today)
  const overdueDays = overdue ? signalAgeDays(signal, today) : 0
  const leaving = exitPhase != null
  return (
    <CollapseOnComplete phase={exitPhase}>
      <SignalRow className={cn('group hover:bg-slate-50 transition-colors',
        overdue && 'border-l-2 border-l-red-400')}>
        <PriorityDot task={t} onPatch={onPatch} />
        <CompleteCircle isDone={t.status === 'done' || leaving} onToggle={() => onComplete(t)} />
        <RowTitle task={t} done={t.status === 'done' || leaving} tone="text-slate-800" onPatch={onPatch} onEdit={onEdit} />
        {t.properties?.name && <PropertyChip name={t.properties.name} />}
        <RowStatus task={t} onComplete={onComplete} onPatch={onPatch} />
        <span className={cn('text-xs flex-shrink-0 whitespace-nowrap',
          overdue ? 'text-red-600 font-semibold' : 'text-amber-600 font-medium')}>
          {overdue ? `${overdueDays}d overdue` : 'today'}
        </span>
        {/* Same quick-set affordances as a tasks-page row, hover-revealed */}
        <DueMenu value={t.due_date} onSelect={date => onDue(t, date)}
          trigger={
            <span className="p-1 rounded text-slate-300 hover:text-blue-500 transition-all inline-flex md:opacity-0 md:group-hover:opacity-100"
              title="Set due date">
              <CalendarDays size={13} />
            </span>
          } />
        <SnoozeMenu onSnooze={date => onSnooze(t, date)}
          buttonClassName="md:opacity-0 md:group-hover:opacity-100" />
      </SignalRow>
    </CollapseOnComplete>
  )
}

// Title — click to rename in place (same InlineText as the tasks page),
// plus a hover pencil that opens the full editor without leaving.
function RowTitle({ task, done, tone, onPatch, onEdit }: {
  task: DashboardTask
  done: boolean
  tone: string
  onPatch: (task: DashboardTask, fields: Partial<Task>) => void
  onEdit: (task: DashboardTask) => void
}) {
  return (
    <div className={cn('flex-1 min-w-0 flex items-center gap-1 text-sm', tone, done && 'line-through text-slate-400')}>
      <InlineText
        value={task.title}
        onSave={v => { if (v.trim()) onPatch(task, { title: v.trim() }) }}
      />
      <button type="button" onClick={() => onEdit(task)} title="Edit details"
        className="p-1 rounded flex-shrink-0 text-slate-300 hover:text-blue-500 transition-all md:opacity-0 md:group-hover:opacity-100">
        <Pencil size={12} />
      </button>
    </div>
  )
}

// Priority dot — click to change priority without leaving the guide.
function PriorityDot({ task, onPatch }: {
  task: DashboardTask
  onPatch: (task: DashboardTask, fields: Partial<Task>) => void
}) {
  return (
    <InlineSelect
      value={task.priority}
      options={PRIORITY_OPTIONS}
      onSave={v => onPatch(task, { priority: v as Task['priority'] })}
      trigger={
        <span className="block w-1.5 h-1.5 rounded-full flex-shrink-0" title="Change priority"
          style={{ background: PRIORITY_DOT[task.priority] ?? '#94a3b8' }} />
      }
    />
  )
}

// Status pill (+ follow-up date once a task is Waiting) — the tasks
// page's inline controls, so re-statusing never needs a page jump.
// Hidden below sm to keep the title readable on a phone.
function RowStatus({ task, onComplete, onPatch }: {
  task: DashboardTask
  onComplete: (task: DashboardTask) => void
  onPatch: (task: DashboardTask, fields: Partial<Task>) => void
}) {
  return (
    <span className="hidden sm:flex items-center gap-1.5 flex-shrink-0">
      {task.status === 'waiting' && (
        <FollowUpChip followUpOn={task.follow_up_on} onSave={v => onPatch(task, { follow_up_on: v })} />
      )}
      <StatusPill task={task} onDone={() => onComplete(task)} onPatch={fields => onPatch(task, fields)} />
    </span>
  )
}

// Non-task signals deep-link to where the work happens.
function TodayLinkRow({ signal }: { signal: TodayLinkSignal }) {
  const Icon = LINK_ICONS[signal.kind]
  const propertyName = signal.propertyName
  const ageLabel = `oldest ${signal.oldestDays}d`
  return (
    <SignalRow href={signal.href}>
      <Icon size={14} className={cn('flex-shrink-0', LINK_ICON_TONES[signal.kind])} />
      <span className="flex-1 min-w-0 truncate text-sm text-slate-800">{signal.title}</span>
      {propertyName && <PropertyChip name={propertyName} />}
      <span className="text-xs text-slate-400 flex-shrink-0 whitespace-nowrap">{ageLabel}</span>
      <ChevronRight size={14} className="text-slate-300 flex-shrink-0" />
    </SignalRow>
  )
}

// ── 2 · DECISIONS WAITING ────────────────────────────────────

function DecisionsLane({ signals, today }: { signals: DecisionSignal[]; today: string }) {
  const { shown, more } = capSignals(signals, DECISIONS_CAP)
  return (
    <section className="card">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-200">
        <Scale size={14} className="text-blue-500" />
        <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">Decisions waiting</h2>
        <span className="text-xs text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">{signals.length}</span>
      </div>
      {signals.length === 0 ? (
        <p className="px-4 py-4 text-sm text-emerald-600">No decisions waiting ✓</p>
      ) : shown.map(s => <DecisionRow key={s.id} signal={s} today={today} />)}
      {more > 0 && (
        <p className="px-4 py-2 text-xs text-slate-400">+{more} more decision{more === 1 ? '' : 's'}</p>
      )}
    </section>
  )
}

function DecisionRow({ signal, today }: { signal: DecisionSignal; today: string }) {
  const inner = signal.kind === 'bids_ready' ? (
    <>
      <HardHat size={14} className="text-emerald-500 flex-shrink-0" />
      <span className="flex-1 min-w-0 truncate text-sm text-slate-800">
        <span className="font-medium">{signal.project}</span>
        {': '}{signal.received} bid{signal.received === 1 ? '' : 's'} in — <span className="text-emerald-700 font-medium">decide</span>
      </span>
      {signal.propertyName && <PropertyChip name={signal.propertyName} />}
    </>
  ) : signal.kind === 'cancel_window' ? (
    <>
      <FileSignature size={14} className="text-amber-500 flex-shrink-0" />
      <span className="flex-1 min-w-0 truncate text-sm text-slate-800">
        Cancel window closes <span className="font-medium">{formatDate(signal.deadline)}</span>
        {': '}{signal.vendor} — {signal.title}
      </span>
      <DaysBadge date={signal.deadline} today={today} />
    </>
  ) : signal.kind === 'policy_renewal' ? (
    <>
      <Shield size={14} className="text-amber-500 flex-shrink-0" />
      <span className="flex-1 min-w-0 truncate text-sm text-slate-800">
        Policy renewal: <span className="font-medium">{signal.carrier}</span> · {signal.policyType.toUpperCase()}
        {' — '}expires {formatDate(signal.expiry)}
      </span>
      <DaysBadge date={signal.expiry} today={today} />
    </>
  ) : (
    <>
      <Shield size={14} className="text-slate-400 flex-shrink-0" />
      <span className="flex-1 min-w-0 truncate text-sm text-slate-600">
        {signal.count} active {signal.count === 1 ? 'policy shows an expired date' : 'policies show expired dates'} — review
      </span>
    </>
  )
  return <SignalRow href={signal.href}>{inner}</SignalRow>
}

function DaysBadge({ date, today }: { date: string; today: string }) {
  const days = daysBetween(today, date)
  return (
    <span className={cn('badge flex-shrink-0',
      days < 0 ? 'text-red-700 bg-red-50 border-red-200'
      : days <= 30 ? 'text-amber-700 bg-amber-50 border-amber-200'
      : 'text-slate-500 bg-slate-50 border-slate-200')}>
      {days < 0 ? 'EXPIRED' : `${days}d left`}
    </span>
  )
}

// ── 3 · THIS WEEK ────────────────────────────────────────────

function WeekLane({ groups, waitingBids, seasons, onComplete, onSnooze, onDue, onPatch, onEdit }: {
  groups: WeekdayGroup[]
  waitingBids: WaitingBidsSignal[]
  seasons: SeasonalWindowLine[]
  onComplete: (task: DashboardTask) => void
  onSnooze: (task: DashboardTask, date: string) => void
  onDue: (task: DashboardTask, date: string | null) => void
  onPatch: (task: DashboardTask, fields: Partial<Task>) => void
  onEdit: (task: DashboardTask) => void
}) {
  const taskCount = groups.reduce((s, g) => s + g.tasks.length, 0)
  const empty = taskCount === 0 && waitingBids.length === 0 && seasons.length === 0
  return (
    <section className="card">
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-slate-200">
        <CalendarRange size={14} className="text-blue-500" />
        <h2 className="text-xs font-semibold text-slate-700 uppercase tracking-wide">This week</h2>
        <span className="text-xs text-slate-400 bg-slate-100 px-1.5 py-0.5 rounded-full">{taskCount}</span>
        <Link href="/tasks?view=review" className="ml-auto text-xs text-blue-600 hover:underline">
          Plan my week →
        </Link>
      </div>

      {empty && <p className="px-4 py-4 text-sm text-slate-400">Nothing scheduled for the next 7 days.</p>}

      {groups.map(g => (
        <div key={g.date}>
          <div className="px-4 py-1 bg-slate-50 border-b border-slate-200/70 text-xs font-semibold text-slate-500 uppercase tracking-wide">
            {g.label}
          </div>
          {/* Interactive since Sprint 16 — these rows were the one task
              list in the app you couldn't act on at all. */}
          {g.tasks.map(t => (
            <SignalRow key={t.id} className="group hover:bg-slate-50 transition-colors">
              <PriorityDot task={t} onPatch={onPatch} />
              <CompleteCircle isDone={t.status === 'done'} onToggle={() => onComplete(t)} />
              <RowTitle task={t} done={t.status === 'done'} tone="text-slate-700" onPatch={onPatch} onEdit={onEdit} />
              {t.properties?.name && <PropertyChip name={t.properties.name} />}
              <RowStatus task={t} onComplete={onComplete} onPatch={onPatch} />
              <DueMenu value={t.due_date} onSelect={date => onDue(t, date)}
                trigger={
                  <span className="p-1 rounded text-slate-300 hover:text-blue-500 transition-all inline-flex md:opacity-0 md:group-hover:opacity-100"
                    title="Set due date">
                    <CalendarDays size={13} />
                  </span>
                } />
              <SnoozeMenu onSnooze={date => onSnooze(t, date)}
                buttonClassName="md:opacity-0 md:group-hover:opacity-100" />
            </SignalRow>
          ))}
        </div>
      ))}

      {waitingBids.map(w => (
        <SignalRow key={w.id} href={w.href}>
          <HardHat size={14} className="text-amber-500 flex-shrink-0" />
          <span className="flex-1 min-w-0 truncate text-sm text-slate-700">
            <span className="font-medium">{w.project}</span>: waiting on {w.vendors.join(', ')}
            {w.oldestRequestDays != null && <span className="text-slate-400"> · {w.oldestRequestDays}d</span>}
          </span>
          {w.propertyName && <PropertyChip name={w.propertyName} />}
        </SignalRow>
      ))}

      {seasons.map(s => (
        <SignalRow key={s.key} className="text-sm text-slate-600">
          <CalendarClock size={14} className="text-sky-500 flex-shrink-0" />
          {s.label}
        </SignalRow>
      ))}
    </section>
  )
}
