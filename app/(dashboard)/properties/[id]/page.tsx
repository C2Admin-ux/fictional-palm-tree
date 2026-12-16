import { createClient } from '@/lib/supabase/server'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import {
  formatCurrency, formatPct, formatDate,
  occupancyColor, delinquencyColor, noiVarianceColor,
  TRAFFIC_LIGHT, daysUntil, propertyColor, CAPEX_STATUS_LABELS,
} from '@/lib/utils'
import { HardHat, BarChart2, Plus, ArrowLeft, ShieldAlert, ClipboardList, Archive } from 'lucide-react'
import { isArchived, formatArchivedLine } from '@/lib/properties'
import { coverageGaps, describeGaps, trashContractGaps, TRASH_GAP_LABEL } from '@/lib/coverage'
import BuildingTab from './building-tab'
import EditProperty from './edit-property'
import InspectionsTab, { type InspectionTabRow } from './inspections-tab'
import { OpenFindingsCard, type OpenFindingRow } from './open-findings'
import { UNSETTLED_DISPOSITIONS } from '@/lib/inspections/dispositions'
import TasksTab from './tasks-tab'
import { CallsOverviewCard, CallsTab, loadPropertyCalls } from './calls-section'
import { StatusBadge } from '@/components/ui/badge'
import { AccessCodesCard } from './access-codes'

export const dynamic = 'force-dynamic'

// Lean finding select for the property-level rollups (Overview card +
// Inspections tab list): minimal inspection join, photo_paths trimmed to
// the first path before it ships to the client.
const FINDING_ROW_SELECT = 'id, inspection_id, item_label, section_name, unit_number, requires_action, action_priority, disposition, disposition_note, disposition_at, communicated_at, watch_count, capex_project_id, photo_paths, created_at, inspections!inner(property_id, inspection_date)'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function toFindingRow(r: any): OpenFindingRow {
  return {
    id: r.id,
    inspection_id: r.inspection_id,
    inspection_date: r.inspections?.inspection_date ?? '',
    item_label: r.item_label,
    section_name: r.section_name,
    unit_number: r.unit_number,
    requires_action: r.requires_action,
    action_priority: r.action_priority,
    disposition: r.disposition,
    disposition_note: r.disposition_note,
    disposition_at: r.disposition_at,
    communicated_at: r.communicated_at,
    watch_count: r.watch_count ?? 0,
    capex_project_id: r.capex_project_id,
    thumb_path: Array.isArray(r.photo_paths) && r.photo_paths.length > 0 ? r.photo_paths[0] : null,
  }
}

export default async function PropertyPage({
  params,
  searchParams,
}: {
  params: { id: string }
  searchParams: { tab?: string }
}) {
  const supabase = await createClient()
  const tab = searchParams.tab ?? 'overview'

  const { data: property } = await supabase
    .from('properties').select('*, pmcs(*)').eq('id', params.id).single()

  if (!property) notFound()
  const prop = property as any
  const propertyCalls = await loadPropertyCalls(params.id)
  // Access codes are partner-only (0032). The card is rendered only for
  // partners; the database returns nothing to anyone else regardless.
  const { data: viewerRole } = tab === 'overview'
    ? await supabase.rpc('current_user_role')
    : { data: null }
  const isPartner = viewerRole === 'partner'

  const [
    taskCountRes,
    { data: tasks },
    { data: capexProjects },
    { data: metrics },
    { data: documents },
    { data: policies },
    { data: permits },
    inspectionCountRes,
    { data: inspections },
    { data: trashContracts },
    openFindingsRes,
    { data: tabFindingRows },
  ] = await Promise.all([
    // Count feeds the Overview card only. The Tasks tab label carries
    // no number: the interactive tab mutates its list client-side, so a
    // server-snapshot count next to it would drift out of date.
    tab === 'overview'
      // Subtasks stay inside their parent's drill-down — the Overview
      // count and preview track top-level tasks only.
      ? supabase.from('tasks').select('id', { count: 'exact', head: true }).eq('property_id', params.id).neq('status', 'done').is('parent_task_id', null)
      : Promise.resolve({ count: null }),
    // The Overview renders the live TasksTab (client-fetched), so no
    // server-side preview rows are needed any more.
    Promise.resolve({ data: null }),
    supabase.from('capex_projects').select('*').eq('property_id', params.id).order('created_at', { ascending: false }),
    supabase.from('pm_metrics').select('*').eq('property_id', params.id).order('period_month', { ascending: false }).limit(12),
    supabase.from('documents').select('*').eq('property_id', params.id).order('created_at', { ascending: false }),
    // Only policies AFFIRMATIVELY covering this property: linked via
    // property_id or listed in covered_property_ids (cs = array contains).
    // Unassigned rows (property_id null, no covered ids) cover nothing.
    supabase.from('insurance_policies').select('*').or(`property_id.eq.${params.id},covered_property_ids.cs.{${params.id}}`).eq('status', 'active'),
    supabase.from('property_permits').select('*').eq('property_id', params.id).order('issued_date', { ascending: false, nullsFirst: false }),
    // The tab label only needs a count — the items-embedded rows are
    // fetched only when the inspections tab is actually active.
    supabase.from('inspections').select('id', { count: 'exact', head: true }).eq('property_id', params.id),
    tab === 'inspections'
      ? supabase.from('inspections')
          .select('id, inspection_type, inspection_date, status, report_file_path, inspection_items(requires_action, action_priority, disposition)')
          .eq('property_id', params.id).order('inspection_date', { ascending: false })
      : Promise.resolve({ data: null }),
    // Trash-contract coverage check — only contracts affirmatively covering
    // this property (property_id link or covered_property_ids contains it).
    supabase.from('contracts').select('property_id, covered_property_ids, contract_type, status, expiration_date').eq('contract_type', 'trash').eq('status', 'active').or(`property_id.eq.${params.id},covered_property_ids.cs.{${params.id}}`),
    // Open findings rollup (Overview card): the canonical open-finding
    // rule (lib/inspections/dispositions.isOpenFinding) pushed into the
    // query — unsettled dispositions, minus untriaged pure observations.
    // ONE query serves both the header count (exact, over the full
    // filtered set) and the lean 8-row preview (first photo only ships
    // to the client).
    tab === 'overview'
      ? supabase.from('inspection_items')
          .select(FINDING_ROW_SELECT, { count: 'exact' })
          .eq('inspections.property_id', params.id)
          .in('disposition', [...UNSETTLED_DISPOSITIONS])
          .or('requires_action.eq.true,disposition.neq.open')
          .order('created_at', { ascending: false })
          .limit(8)
      : Promise.resolve({ data: null, count: null }),
    // The Inspections tab's full findings list carries EVERY disposition —
    // the client filter chips narrow it, never the fetch.
    tab === 'inspections'
      ? supabase.from('inspection_items')
          .select(FINDING_ROW_SELECT)
          .eq('inspections.property_id', params.id)
          .order('created_at', { ascending: false })
      : Promise.resolve({ data: null }),
  ])

  const openTaskCount = taskCountRes.count ?? 0
  const propCapex = (capexProjects ?? []) as any[]
  const propMetrics = (metrics ?? []) as any[]
  const propDocs = (documents ?? []) as any[]
  const allActivePolicies = (policies ?? []) as any[]
  // Every fetched row affirmatively covers this property (see query above),
  // so portfolio/multi-property policies belong on the Insurance card too.
  const propPolicies = allActivePolicies
  // Soft data-hygiene flags: shown for every property status — even a
  // watchlist/disposition property should have its coverage recorded.
  // An in-process acquisition (auto_tasks_exempt) is the one exception:
  // it has no policies or contracts yet by definition, so the flags are
  // suppressed until the purchase closes.
  const exemptFromFlags = (property as any).auto_tasks_exempt === true
  const insuranceGapLabel = exemptFromFlags
    ? null
    : describeGaps(coverageGaps([{ id: params.id }], allActivePolicies)[params.id])
  const missingTrash = exemptFromFlags
    ? false
    : trashContractGaps([{ id: params.id }], (trashContracts ?? []) as any[])[params.id]
  const gapLinks = [
    ...(insuranceGapLabel ? [{ label: insuranceGapLabel, href: `/insurance/policies?property=${params.id}`, cta: 'Go to Insurance' }] : []),
    ...(missingTrash ? [{ label: TRASH_GAP_LABEL, href: `/documents?property=${params.id}`, cta: 'Go to Contracts' }] : []),
  ]
  const propPermits = permits ?? []
  const inspectionCount = inspectionCountRes.count ?? 0
  const propInspections = (inspections ?? []) as unknown as InspectionTabRow[]
  const openFindingCount = openFindingsRes.count ?? 0
  const openFindings = ((openFindingsRes.data ?? []) as any[]).map(toFindingRow)
  const tabFindings = ((tabFindingRows ?? []) as any[]).map(toFindingRow)
  const latestMetric = propMetrics[0]
  const p = property as any
  const pmc = p.pmcs

  const pc = propertyColor(p.name as string)
  const abbr = (p.name as string).split(' ').map((w: string) => w[0]).join('').slice(0, 2).toUpperCase()

  const TABS = [
    { id: 'overview',  label: 'Overview' },
    { id: 'tasks',     label: 'Tasks' },
    { id: 'capex',     label: `CapEx (${propCapex.length})` },
    { id: 'metrics',   label: 'Metrics' },
    { id: 'inspections', label: `Inspections (${inspectionCount})` },
    { id: 'calls',     label: `Calls (${propertyCalls.calls.length})` },
    { id: 'building',  label: 'Building' },
    { id: 'permits',   label: `Permits (${propPermits.length})` },
    { id: 'documents', label: `Documents (${propDocs.length})` },
  ]

  return (
    <div className="flex flex-col h-full">
      {/* Hero header */}
      <div className="bg-white border-b border-slate-200 px-6 pt-4 pb-0 flex-shrink-0">
        <Link href="/dashboard"
          className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-blue-600 mb-3">
          <ArrowLeft size={12} />Back to dashboard
        </Link>

        {isArchived(p) && (
          <div className="mb-3 flex items-center gap-2 rounded-lg border border-slate-300 border-dashed bg-white px-3 py-2 text-xs text-slate-600">
            <Archive size={13} className="text-slate-400 flex-shrink-0" />
            <span className="font-medium text-slate-700">Archived property.</span>
            <span className="truncate">{formatArchivedLine(p)}</span>
            <span className="ml-auto text-slate-400 flex-shrink-0">Hidden from the sidebar and pickers · restore via Edit property</span>
          </div>
        )}
        <div className="flex items-start gap-3 mb-4">
          <div className="w-10 h-10 rounded-lg flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
            style={{ background: pc }}>
            {abbr}
          </div>
          <div className="flex-1 min-w-0">
            <h1 className="text-xl font-semibold text-slate-900 leading-tight">{p.name}</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              {p.city}, {p.state}
              {p.units_total ? ` · ${p.units_total} units` : ''}
              {pmc ? ` · ${pmc.name}` : ''}
              {p.parcel_number ? ` · Parcel ${p.parcel_number}` : ''}
            </p>
          </div>
          {latestMetric && (
            <div className="flex items-center gap-2 flex-shrink-0">
              {[
                { label: 'Occ', value: formatPct(latestMetric.occupancy_pct), color: occupancyColor(latestMetric.occupancy_pct) },
                { label: 'Del', value: formatPct(latestMetric.delinquency_pct), color: delinquencyColor(latestMetric.delinquency_pct) },
                { label: 'NOI', value: latestMetric.noi_actual && latestMetric.noi_budget
                    ? `${Math.round((latestMetric.noi_actual - latestMetric.noi_budget) / Math.abs(latestMetric.noi_budget) * 100)}%`
                    : '—',
                  color: noiVarianceColor(latestMetric.noi_actual, latestMetric.noi_budget) },
              ].map(({ label, value, color }) => (
                <div key={label}
                  className={`px-2 py-1 rounded-lg border text-center min-w-[52px] ${TRAFFIC_LIGHT[color as keyof typeof TRAFFIC_LIGHT] ?? 'text-slate-500 bg-slate-50 border-slate-200'}`}>
                  <div className="text-xs font-semibold">{value}</div>
                  <div className="text-xs opacity-70">{label}</div>
                </div>
              ))}
            </div>
          )}
          <EditProperty
            propertyId={params.id}
            initial={{
              name: p.name,
              status: p.status,
              address: p.address ?? null,
              city: p.city ?? null,
              state: p.state ?? null,
              zip: p.zip ?? null,
              units_total: p.units_total ?? null,
              pms_platform: p.pms_platform ?? null,
              pmc_id: p.pmc_id ?? null,
              auto_tasks_exempt: p.auto_tasks_exempt === true,
              archived_at: p.archived_at ?? null,
              archive_reason: p.archive_reason ?? null,
            }}
          />
          <Link href={`/properties/${params.id}/site-visit`} className="btn-secondary text-xs py-1.5 flex-shrink-0">
            <ClipboardList size={12} />Site visit
          </Link>
          <Link href={`/properties/${params.id}?tab=tasks`} className="btn-primary text-xs py-1.5 flex-shrink-0">
            <Plus size={12} />Add task
          </Link>
        </div>

        {/* Tab bar */}
        <div className="flex -mb-px">
          {TABS.map(t => (
            <Link key={t.id} href={`/properties/${params.id}?tab=${t.id}`}
              className={`px-4 py-2.5 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
                tab === t.id
                  ? 'border-blue-600 text-blue-600'
                  : 'border-transparent text-slate-500 hover:text-slate-700'
              }`}>
              {t.label}
            </Link>
          ))}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-6">
        {tab === 'overview' && (
          <div className="max-w-6xl space-y-6">
            {/* Compact building stat strip — quiet reference facts */}
            {(prop.gross_sf || prop.year_built || prop.parking_total || prop.units_total) && (
              <div className="flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-sm">
                {prop.units_total != null && <StatChip label="Units" value={prop.units_total} />}
                {prop.year_built != null && <StatChip label="Built" value={prop.year_built} />}
                {prop.gross_sf != null && <StatChip label="Gross SF" value={prop.gross_sf.toLocaleString()} />}
                {prop.parking_total != null && <StatChip label="Parking" value={prop.parking_total} />}
                <Link href={`/properties/${params.id}?tab=building`}
                  className="ml-auto text-xs text-blue-600 hover:underline whitespace-nowrap">Building details →</Link>
              </div>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <div className="lg:col-span-2 space-y-4">
              {/* Tasks — the live list, not a preview: quick-add, status,
                  due/snooze, subtasks and the edit modal all work here
                  (Nick, 2026-10-18: the property page is a portal). Later
                  and no-date groups collapse so the card stays short. */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <h3 className="text-sm font-semibold text-slate-700">Open Tasks ({openTaskCount})</h3>
                  <Link href={`/properties/${params.id}?tab=tasks`} className="text-xs text-blue-600 hover:underline">Full list →</Link>
                </div>
                <TasksTab propertyId={params.id} focusDue />
              </div>

              {/* Recent calls — running summary from the last four calls */}
              <CallsOverviewCard data={propertyCalls} propertyId={params.id} />

              {/* Open findings — unresolved across all inspections */}
              <OpenFindingsCard
                propertyId={params.id}
                count={openFindingCount}
                rows={openFindings}
              />

              {/* CapEx */}
              <div className="card p-4">
                <div className="flex items-center justify-between mb-3">
                  <h3 className="text-sm font-semibold text-slate-700">CapEx Projects ({propCapex.length})</h3>
                  <Link href={`/properties/${params.id}?tab=capex`} className="text-xs text-blue-600 hover:underline">View all →</Link>
                </div>
                {propCapex.length === 0
                  ? <p className="text-xs text-slate-400 italic">No CapEx projects</p>
                  : propCapex.slice(0, 4).map((cx: any) => {
                    const pct = cx.budget > 0 ? Math.min(Math.round((cx.actual_spend ?? 0) / cx.budget * 100), 100) : 0
                    const over = (cx.actual_spend ?? 0) > (cx.budget ?? Infinity)
                    return (
                      <div key={cx.id} className="mb-3 last:mb-0">
                        <div className="flex items-center justify-between text-xs mb-1">
                          <Link href={`/capex/${cx.id}`} className="font-medium text-slate-700 hover:text-blue-600 truncate max-w-[200px]">{cx.title}</Link>
                          <StatusBadge value={cx.status} kind="capex" label={CAPEX_STATUS_LABELS[cx.status]} />
                        </div>
                        <div className="flex items-center gap-2">
                          <div className="flex-1 bg-slate-100 rounded-full h-1.5">
                            <div className={`h-1.5 rounded-full ${over ? 'bg-red-400' : 'bg-orange-400'}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs text-slate-400">{formatCurrency(cx.actual_spend, true)} / {formatCurrency(cx.budget, true)}</span>
                        </div>
                      </div>
                    )
                  })
                }
              </div>
            </div>

            {/* Right column */}
            <div className="space-y-4">
              <div className="card p-4">
                <h3 className="text-sm font-semibold text-slate-700 mb-3">Property Details</h3>
                <div className="space-y-2 text-sm">
                  {[
                    ['Location', `${p.city}, ${p.state}`],
                    ['Units', p.units_total?.toString() ?? '—'],
                    ['PMC', pmc?.name ?? '—'],
                    ['Platform', p.pms_platform ?? '—'],
                    ['Acquired', formatDate(p.acquisition_date)],
                  ].map(([label, value]) => (
                    <div key={label as string} className="flex justify-between">
                      <span className="text-slate-400">{label}</span>
                      <span className="text-slate-800 font-medium text-right">{value as string}</span>
                    </div>
                  ))}
                </div>
                {pmc?.primary_contact_name && (
                  <div className="mt-3 pt-3 border-t border-slate-100 text-xs text-slate-500 space-y-0.5">
                    <div className="font-medium text-slate-700">{pmc.primary_contact_name}</div>
                    {pmc.primary_contact_email && <div>{pmc.primary_contact_email}</div>}
                    {pmc.primary_contact_phone && <div>{pmc.primary_contact_phone}</div>}
                  </div>
                )}
              </div>

              {isPartner && <AccessCodesCard propertyId={params.id} />}

              {latestMetric && (
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-slate-700 mb-3">Latest Metrics</h3>
                  <div className="space-y-2 text-sm">
                    {[
                      ['Occupancy', formatPct(latestMetric.occupancy_pct)],
                      ['Leased', formatPct(latestMetric.leased_pct)],
                      ['Delinquency', formatPct(latestMetric.delinquency_pct)],
                      ['NOI Actual', formatCurrency(latestMetric.noi_actual)],
                      ['NOI Budget', formatCurrency(latestMetric.noi_budget)],
                    ].map(([label, value]) => (
                      <div key={label as string} className="flex justify-between">
                        <span className="text-slate-400">{label}</span>
                        <span className="text-slate-800 font-medium">{value as string}</span>
                      </div>
                    ))}
                  </div>
                  <Link href={`/properties/${params.id}?tab=metrics`} className="text-xs text-blue-600 hover:underline mt-2 block">Full trend →</Link>
                </div>
              )}

              {gapLinks.length > 0 && (
                <div className="p-4 border border-amber-200 bg-amber-50 rounded-xl">
                  <div className="flex items-center gap-2 mb-1.5">
                    <ShieldAlert size={14} className="text-amber-600 flex-shrink-0" />
                    <h3 className="text-sm font-semibold text-amber-800">Coverage gaps</h3>
                  </div>
                  <div className="space-y-1">
                    {gapLinks.map(g => (
                      <div key={g.href} className="flex items-center justify-between gap-2 text-xs text-amber-700">
                        <span>{g.label} on file</span>
                        <Link href={g.href}
                          className="font-medium text-amber-800 hover:text-amber-900 hover:underline whitespace-nowrap flex-shrink-0">
                          {g.cta} →
                        </Link>
                      </div>
                    ))}
                  </div>
                  <p className="text-xs text-amber-600 mt-2">
                    If coverage exists, it likely just hasn&apos;t been added yet.
                  </p>
                </div>
              )}

              {propPolicies.length > 0 && (
                <div className="card p-4">
                  <h3 className="text-sm font-semibold text-slate-700 mb-3">Insurance</h3>
                  {propPolicies.map((p: any) => {
                    const days = daysUntil(p.expiry_date)
                    return (
                      <div key={p.id} className="flex justify-between text-xs py-1.5 border-b border-slate-200/70 last:border-0">
                        <span className="text-slate-600 font-medium">{p.policy_type.toUpperCase()} — {p.carrier}</span>
                        <span className={`font-medium ${(days ?? 999) <= 30 ? 'text-red-600' : (days ?? 999) <= 90 ? 'text-amber-600' : 'text-slate-400'}`}>
                          {(days ?? 0) <= 0 ? 'EXPIRED' : `${days}d`}
                        </span>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          </div>
          </div>
        )}

        {tab === 'tasks' && <TasksTab propertyId={params.id} />}

        {tab === 'capex' && (
          <div className="max-w-3xl">
            <div className="flex justify-between items-center mb-4">
              <span className="text-sm text-slate-600">
                Budget: <strong>{formatCurrency(propCapex.reduce((s: number, c: any) => s + (c.budget ?? 0), 0), true)}</strong>
                {' · '}Spent: <strong>{formatCurrency(propCapex.reduce((s: number, c: any) => s + (c.actual_spend ?? 0), 0), true)}</strong>
              </span>
              <Link href="/capex" className="btn-secondary text-xs py-1.5"><Plus size={12} />New project</Link>
            </div>
            {propCapex.length === 0
              ? <p className="text-sm text-slate-400 italic">No CapEx projects.</p>
              : (
                <div className="space-y-3">
                  {propCapex.map((cx: any) => {
                    const pct = cx.budget > 0 ? Math.min(Math.round((cx.actual_spend ?? 0) / cx.budget * 100), 100) : 0
                    const over = (cx.actual_spend ?? 0) > (cx.budget ?? Infinity)
                    return (
                      <Link key={cx.id} href={`/capex/${cx.id}`} className="card-hover p-4 block">
                        <div className="flex items-start justify-between gap-3 mb-2">
                          <div>
                            <div className="font-medium text-slate-900 text-sm">{cx.title}</div>
                            <div className="text-xs text-slate-400 mt-0.5">{cx.vendor_name ?? 'Vendor TBD'}</div>
                          </div>
                          <StatusBadge value={cx.status} kind="capex" label={CAPEX_STATUS_LABELS[cx.status]} className="flex-shrink-0" />
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="flex-1 bg-slate-100 rounded-full h-1.5">
                            <div className={`h-1.5 rounded-full ${over ? 'bg-red-400' : 'bg-orange-400'}`} style={{ width: `${pct}%` }} />
                          </div>
                          <span className="text-xs text-slate-400">{formatCurrency(cx.actual_spend, true)} / {formatCurrency(cx.budget, true)}</span>
                        </div>
                      </Link>
                    )
                  })}
                </div>
              )
            }
          </div>
        )}

        {tab === 'metrics' && (
          <div className="max-w-4xl">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-sm font-semibold text-slate-700">{propMetrics.length} periods recorded</h2>
              <Link href="/performance" className="btn-secondary text-xs py-1.5"><Plus size={12} />Enter metrics</Link>
            </div>
            {propMetrics.length === 0
              ? <p className="text-sm text-slate-400 italic">No metrics yet. Go to PM Performance to add monthly data.</p>
              : (
                <div className="card overflow-auto">
                  <table className="w-full text-sm min-w-[640px]">
                    <thead>
                      <tr className="border-b border-slate-200/70 bg-slate-50">
                        {['Month', 'Occupancy', 'Delinquency', 'NOI Actual', 'NOI Budget', 'Move Ins', 'Move Outs', 'WO Close'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs font-medium text-slate-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {propMetrics.map((m: any) => {
                        const woRate = m.work_orders_opened > 0 ? Math.round((m.work_orders_closed ?? 0) / m.work_orders_opened * 100) : null
                        return (
                          <tr key={m.id} className="hover:bg-slate-50">
                            <td className="px-4 py-2.5 font-medium text-slate-700">
                              {new Date(m.period_month + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', year: 'numeric' })}
                            </td>
                            <td className="px-4 py-2.5">{formatPct(m.occupancy_pct)}</td>
                            <td className="px-4 py-2.5">{formatPct(m.delinquency_pct)}</td>
                            <td className="px-4 py-2.5">{formatCurrency(m.noi_actual, true)}</td>
                            <td className="px-4 py-2.5">{formatCurrency(m.noi_budget, true)}</td>
                            <td className="px-4 py-2.5">{m.move_ins ?? '—'}</td>
                            <td className="px-4 py-2.5">{m.move_outs ?? '—'}</td>
                            <td className="px-4 py-2.5">{woRate != null ? `${woRate}%` : '—'}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            }
          </div>
        )}

        {tab === 'calls' && <CallsTab data={propertyCalls} />}
        {tab === 'inspections' && <InspectionsTab inspections={propInspections} findings={tabFindings} propertyId={params.id} />}

        {tab === 'building' && (
          <BuildingTab
            propertyId={params.id}
            propertyName={prop.name}
            initialFacts={{
              year_built: prop.year_built,
              year_renovated: prop.year_renovated,
              gross_sf: prop.gross_sf,
              net_rentable_sf: prop.net_rentable_sf,
              land_acres: prop.land_acres,
              num_buildings: prop.num_buildings,
              num_stories: prop.num_stories,
              parking_total: prop.parking_total,
              parking_covered: prop.parking_covered,
              parking_uncovered: prop.parking_uncovered,
              construction_type: prop.construction_type,
              roof_type: prop.roof_type,
              unit_mix: prop.unit_mix,
              pca_report_date: prop.pca_report_date,
              pca_assessor: prop.pca_assessor,
              pca_file_path: prop.pca_file_path,
              pca_file_name: prop.pca_file_name,
              parcel_number: prop.parcel_number,
            }}
          />
        )}

        {tab === 'permits' && (
          <div className="max-w-5xl">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-sm font-semibold text-slate-700">
                {propPermits.length} municipal permits
                {p.parcel_number ? <span className="font-normal text-slate-400"> · parcel {p.parcel_number}</span> : ''}
              </h2>
            </div>
            {propPermits.length === 0
              ? <p className="text-sm text-slate-400 italic">
                  No permit records yet. Permits are pulled from the city&apos;s permit portal during onboarding.
                </p>
              : (
                <div className="card overflow-auto">
                  <table className="w-full text-sm min-w-[760px]">
                    <thead>
                      <tr className="border-b border-slate-200/70 bg-slate-50">
                        {['Permit No', 'Type', 'Description', 'Address', 'Status', 'Issued'].map(h => (
                          <th key={h} className="text-left px-4 py-2 text-xs font-medium text-slate-500">{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200/70">
                      {propPermits.map(pr => {
                        const status = (pr.status ?? '').toUpperCase()
                        const statusCls = status.startsWith('EXPIRED')
                          ? 'text-red-700 bg-red-50 border-red-200'
                          : status === 'ISSUED' || status === 'APPROVED'
                            ? 'text-blue-700 bg-blue-50 border-blue-200'
                            : 'text-slate-500 bg-slate-50 border-slate-200'
                        return (
                          <tr key={pr.id} className="hover:bg-slate-50 align-top">
                            <td className="px-4 py-2.5 font-medium text-slate-700 whitespace-nowrap">{pr.permit_no}</td>
                            <td className="px-4 py-2.5 whitespace-nowrap">
                              {pr.permit_type ?? '—'}
                              {pr.subtype ? <span className="block text-xs text-slate-400">{pr.subtype}</span> : null}
                            </td>
                            <td className="px-4 py-2.5 text-slate-600">
                              {pr.description ?? '—'}
                              {pr.notes ? <span className="block text-xs text-slate-400">{pr.notes}</span> : null}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">{pr.address ?? '—'}</td>
                            <td className="px-4 py-2.5">
                              {pr.status ? <span className={`badge ${statusCls}`}>{pr.status}</span> : '—'}
                            </td>
                            <td className="px-4 py-2.5 whitespace-nowrap text-slate-500">
                              {pr.issued_date ? formatDate(pr.issued_date) : '—'}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )
            }
            {propPermits[0]?.source && (
              <p className="text-xs text-slate-400 mt-3">Source: {propPermits[0].source}</p>
            )}
          </div>
        )}

        {tab === 'documents' && (
          <div className="max-w-3xl">
            <div className="flex justify-between items-center mb-4">
              <h2 className="text-sm font-semibold text-slate-700">{propDocs.length} documents</h2>
              <Link href="/documents" className="btn-secondary text-xs py-1.5"><Plus size={12} />Upload</Link>
            </div>
            {propDocs.length === 0
              ? <p className="text-sm text-slate-400 italic">No documents uploaded yet.</p>
              : (
                <div className="card overflow-hidden">
                  {propDocs.map((d: any, i: number) => {
                    const days = daysUntil(d.expiration_date)
                    return (
                      <div key={d.id} className={`flex items-center gap-3 px-4 py-3 ${i < propDocs.length - 1 ? 'border-b border-slate-200/70' : ''}`}>
                        <div className="w-8 h-8 rounded bg-slate-100 flex items-center justify-center text-xs font-bold text-slate-500 flex-shrink-0">
                          {d.category.slice(0, 3).toUpperCase()}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="text-sm font-medium text-slate-700 truncate">{d.title}</div>
                          <div className="text-xs text-slate-400">{d.file_name}</div>
                        </div>
                        {d.expiration_date && (
                          <span className={`text-xs font-medium flex-shrink-0 ${(days ?? 999) <= 30 ? 'text-red-600' : (days ?? 999) <= 60 ? 'text-amber-600' : 'text-slate-400'}`}>
                            {(days ?? 0) <= 0 ? 'EXPIRED' : `Exp ${formatDate(d.expiration_date)}`}
                          </span>
                        )}
                      </div>
                    )
                  })}
                </div>
              )
            }
          </div>
        )}
      </div>
    </div>
  )
}

function StatChip({ label, value }: { label: string; value: string | number }) {
  return (
    <span className="flex items-baseline gap-1.5">
      <span className="text-xs text-slate-400 uppercase tracking-wide">{label}</span>
      <span className="text-sm font-semibold text-slate-800">{value}</span>
    </span>
  )
}
