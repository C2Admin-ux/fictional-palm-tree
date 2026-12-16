'use client'

// Underwriting on the deal page: a quick year 2 cash-on-cash calculator
// that runs from the OM numbers, a template full underwrite drafted from
// the deal room's rent roll, T12 and OM, and a place to record the result
// of a full model, an IC case or the broker's pro forma. One version is
// "current"; the database copies its year 2 CoC, cap rate, equity and max
// price to the deal, and the page re-runs the buy-box screen.
//
// A template is a draft: it can't be current and doesn't open the LOI
// until someone reviews the numbers and marks it reviewed. Every offer
// waits on a reviewed full underwrite.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { DealUnderwriting, Json } from '@/lib/supabase/types'
import { cn, formatCurrency } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { loadBuyBoxes, loadUwDefaults, hurdleFrom, parseMoney } from '@/lib/acquisitions/data'
import { FALLBACK_UW_DEFAULTS, missingInputs, runQuickUw, type UwDefaults, type UwInputs, type UwOutputs } from '@/lib/acquisitions/underwriting'
import { UW_KINDS, labelOf, type UwKind } from '@/lib/acquisitions/vocab'
import { Calculator, CheckCircle2, Download, ExternalLink, FileSpreadsheet, FileUp, Loader2, Sparkles, Star, Trash2 } from 'lucide-react'
import { downloadTemplate, readTemplateInputs, type TemplateInputs } from '@/lib/acquisitions/template-uw'
import { extractDeal } from '@/lib/acquisitions/extract'

type DealBasics = { id: string; name: string; units: number | null; asking_price: number | null }

const pct = (n: number | null | undefined, digits = 2) => (n == null ? '—' : `${n.toFixed(digits)}%`)

export function UnderwritingSection({ deal, userId, onCurrentChanged }: {
  deal: DealBasics
  userId: string | null
  /** Called with the new current year 2 CoC (or null) so the page can re-screen. */
  onCurrentChanged: (year2Coc: number | null) => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<DealUnderwriting[]>([])
  const [hurdle, setHurdle] = useState(6)
  const [defaults, setDefaults] = useState<UwDefaults>(FALLBACK_UW_DEFAULTS)
  const [open, setOpen] = useState<null | 'quick' | 'model' | 'template'>(null)
  const [reviewing, setReviewing] = useState<DealUnderwriting | null>(null)
  const [missing, setMissing] = useState(false)

  const load = useCallback(async () => {
    const [uRes, boxes, d] = await Promise.all([
      supabase.from('deal_underwritings').select('*').eq('deal_id', deal.id).order('created_at', { ascending: false }),
      loadBuyBoxes(supabase),
      loadUwDefaults(supabase),
    ])
    if (uRes.error) { setMissing(true); return }
    setRows((uRes.data ?? []) as DealUnderwriting[])
    setHurdle(hurdleFrom(boxes))
    setDefaults(d)
  }, [supabase, deal.id])

  useEffect(() => { void load() }, [load])

  const current = rows.find(r => r.is_current) ?? null

  async function makeCurrent(r: DealUnderwriting) {
    if (r.status === 'draft') { setReviewing(r); return }
    const { error } = await supabase.from('deal_underwritings').update({ is_current: true }).eq('id', r.id)
    if (error) { toast('Could not update', { tone: 'error' }); return }
    await load()
    await onCurrentChanged(r.year2_coc)
  }
  async function remove(r: DealUnderwriting) {
    const { error } = await supabase.from('deal_underwritings').delete().eq('id', r.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await load()
    if (r.is_current) await onCurrentChanged(null)
  }

  if (missing) return null

  return (
    <section id="underwriting" className="card p-4 scroll-mt-4">
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-slate-900">Underwriting</h2>
        <div className="flex items-center gap-3">
          <button onClick={() => setOpen('quick')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Calculator size={12} />Quick underwrite</button>
          <button onClick={() => setOpen('template')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Sparkles size={12} />Template from documents</button>
          <button onClick={() => setOpen('model')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><FileSpreadsheet size={12} />Record a model</button>
        </div>
      </div>

      <FullUwBanner rows={rows} onReview={setReviewing} />

      {current ? (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-3">
          <Stat label="Year 2 cash-on-cash" value={pct(current.year2_coc)}
            tone={current.year2_coc == null ? undefined : current.year2_coc >= hurdle ? 'good' : current.year2_coc >= hurdle - 1 ? 'near' : 'bad'}
            sub={`Hurdle ${hurdle}%`} />
          <Stat label="Going-in cap" value={pct(current.going_in_cap)} />
          <Stat label="Year 2 DSCR" value={current.dscr != null ? current.dscr.toFixed(2) : '—'} />
          <Stat label="Equity needed" value={current.equity_required != null ? formatCurrency(current.equity_required, true) : '—'} />
        </div>
      ) : (
        <p className="text-sm text-slate-400 mb-2">
          Not underwritten yet. A quick underwrite needs price, units and average in-place rent, and takes a couple of minutes.
        </p>
      )}

      {rows.length > 0 && (
        <ul className="divide-y divide-slate-50">
          {rows.map(r => (
            <li key={r.id} className="py-1.5 flex items-center gap-2 text-xs flex-wrap">
              <button onClick={() => { if (!r.is_current) void makeCurrent(r) }}
                className={cn(r.is_current ? 'text-amber-500' : 'text-slate-300 hover:text-amber-500')}
                aria-label={r.is_current ? 'Current version' : 'Make this the current version'}
                title={r.is_current ? 'Current version' : 'Make current'}>
                <Star size={12} fill={r.is_current ? 'currentColor' : 'none'} />
              </button>
              <span className="font-medium text-slate-700">{r.label || labelOf(UW_KINDS, r.kind)}</span>
              {(r.kind === 'full' || r.kind === 'ic') && (r.status === 'draft'
                ? <button onClick={() => setReviewing(r)} className="rounded px-1.5 py-0.5 text-[10px] font-medium border border-amber-300 text-amber-700 hover:bg-amber-50">Draft · review</button>
                : <span className="rounded px-1.5 py-0.5 text-[10px] font-medium border border-green-300 text-green-700">Reviewed{r.reviewed_at ? ` ${format(parseISO(r.reviewed_at), 'MMM d')}` : ''}</span>)}
              <span className="text-slate-500">{format(parseISO(r.created_at), 'MMM d')}</span>
              <span className="text-slate-600 tabular-nums">
                {r.purchase_price != null && <>{formatCurrency(r.purchase_price, true)} · </>}
                Y2 CoC {pct(r.year2_coc)} · cap {pct(r.going_in_cap)}
                {r.irr != null && <> · IRR {pct(r.irr, 1)}</>}
                {r.equity_multiple != null && <> · {r.equity_multiple.toFixed(2)}x</>}
              </span>
              {r.model_url && /^https?:\/\//.test(r.model_url) && (
                <a href={r.model_url} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-blue-600" aria-label="Open model"><ExternalLink size={11} /></a>
              )}
              {r.notes && <span className="text-slate-400 truncate max-w-[14rem]">{r.notes}</span>}
              <button onClick={() => { if (window.confirm('Delete this underwriting version?')) void remove(r) }}
                className="ml-auto text-slate-300 hover:text-red-600" aria-label="Delete version"><Trash2 size={11} /></button>
            </li>
          ))}
        </ul>
      )}

      {open === 'quick' && (
        <QuickUwModal deal={deal} defaults={defaults} hurdle={hurdle} userId={userId}
          previous={rows.find(r => r.kind === 'quick') ?? null}
          onClose={() => setOpen(null)}
          onSaved={async coc => { setOpen(null); await load(); await onCurrentChanged(coc) }} />
      )}
      {open === 'template' && (
        <TemplateModal deal={deal} onClose={() => setOpen(null)}
          onDrafted={async id => {
            setOpen(null)
            await load()
            const { data } = await supabase.from('deal_underwritings').select('*').eq('id', id).maybeSingle()
            if (data) setReviewing(data as DealUnderwriting)
          }} />
      )}
      {reviewing && (
        <ReviewModal deal={deal} row={reviewing} defaults={defaults} hurdle={hurdle} userId={userId}
          onClose={() => setReviewing(null)}
          onSaved={async (coc, reviewed) => { setReviewing(null); await load(); if (reviewed) await onCurrentChanged(coc) }} />
      )}
      {open === 'model' && (
        <ModelResultModal deal={deal} userId={userId}
          onClose={() => setOpen(null)}
          onSaved={async (coc, isCurrent) => { setOpen(null); await load(); if (isCurrent) await onCurrentChanged(coc) }} />
      )}
    </section>
  )
}

function Stat({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: 'good' | 'near' | 'bad' }) {
  return (
    <div className="rounded-lg bg-slate-50 px-3 py-2">
      <div className="text-[11px] text-slate-500">{label}</div>
      <div className={cn('text-base font-semibold tabular-nums',
        tone === 'good' ? 'text-green-700' : tone === 'near' ? 'text-amber-600' : tone === 'bad' ? 'text-red-600' : 'text-slate-900')}>{value}</div>
      {sub && <div className="text-[11px] text-slate-400">{sub}</div>}
    </div>
  )
}

// ── Quick calculator ─────────────────────────────────────────

type FormState = Record<keyof UwInputs, string>

const ASSUMPTIONS: { key: keyof UwDefaults; label: string; suffix?: string }[] = [
  { key: 'vacancy_pct', label: 'Vacancy and credit loss', suffix: '%' },
  { key: 'other_income_per_unit', label: 'Other income per unit per month', suffix: '$' },
  { key: 'opex_ratio_pct', label: 'Expense ratio (if no T12)', suffix: '%' },
  { key: 'capex_reserve_per_unit', label: 'Reserves per unit per year', suffix: '$' },
  { key: 'closing_cost_pct', label: 'Closing costs', suffix: '%' },
  { key: 'ltv_pct', label: 'Loan to value', suffix: '%' },
  { key: 'rate_pct', label: 'Interest rate', suffix: '%' },
  { key: 'amort_years', label: 'Amortization years' },
  { key: 'io_years', label: 'Interest-only years' },
  { key: 'rent_growth_pct', label: 'Rent growth, year 1 to 2', suffix: '%' },
  { key: 'expense_growth_pct', label: 'Expense growth, year 1 to 2', suffix: '%' },
]

function toForm(d: UwDefaults, deal: DealBasics, prev: Partial<UwInputs> | null): FormState {
  const s = (n: number | null | undefined) => (n == null ? '' : String(n))
  const base: UwInputs = {
    ...d,
    purchase_price: deal.asking_price,
    units: deal.units,
    avg_rent: null,
    opex_annual: null,
    upfront_capex: 0,
    ...(prev ?? {}),
  }
  const out = {} as FormState
  for (const k of Object.keys(base) as (keyof UwInputs)[]) out[k] = s(base[k] as number | null)
  return out
}

function fromForm(f: FormState): UwInputs | null {
  const num = (v: string) => { const n = parseMoney(v) ?? (v.trim() ? Number(v) : NaN); return Number.isFinite(n) ? n : null }
  const dec = (v: string, fallback: number) => { const n = Number(v.replace(/[%,$\s]/g, '')); return v.trim() && Number.isFinite(n) ? n : fallback }
  return {
    purchase_price: num(f.purchase_price),
    units: num(f.units),
    avg_rent: num(f.avg_rent),
    opex_annual: num(f.opex_annual),
    upfront_capex: num(f.upfront_capex) ?? 0,
    other_income_per_unit: dec(f.other_income_per_unit, 0),
    vacancy_pct: dec(f.vacancy_pct, FALLBACK_UW_DEFAULTS.vacancy_pct),
    opex_ratio_pct: dec(f.opex_ratio_pct, FALLBACK_UW_DEFAULTS.opex_ratio_pct),
    capex_reserve_per_unit: dec(f.capex_reserve_per_unit, FALLBACK_UW_DEFAULTS.capex_reserve_per_unit),
    closing_cost_pct: dec(f.closing_cost_pct, FALLBACK_UW_DEFAULTS.closing_cost_pct),
    ltv_pct: dec(f.ltv_pct, FALLBACK_UW_DEFAULTS.ltv_pct),
    rate_pct: dec(f.rate_pct, FALLBACK_UW_DEFAULTS.rate_pct),
    amort_years: dec(f.amort_years, FALLBACK_UW_DEFAULTS.amort_years),
    io_years: dec(f.io_years, 0),
    rent_growth_pct: dec(f.rent_growth_pct, FALLBACK_UW_DEFAULTS.rent_growth_pct),
    expense_growth_pct: dec(f.expense_growth_pct, FALLBACK_UW_DEFAULTS.expense_growth_pct),
  }
}

export function QuickUwModal({ deal, defaults, hurdle, userId, previous, onClose, onSaved }: {
  deal: DealBasics
  defaults: UwDefaults
  hurdle: number
  userId: string | null
  previous: DealUnderwriting | null
  onClose: () => void
  onSaved: (year2Coc: number) => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  // Start from the last quick underwrite on this deal, so a re-run only changes what moved.
  const prevInputs = previous && previous.inputs && typeof previous.inputs === 'object' && !Array.isArray(previous.inputs)
    ? previous.inputs as Partial<UwInputs> : null
  const [form, setForm] = useState<FormState>(() => toForm(defaults, deal, prevInputs))
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [showAssumptions, setShowAssumptions] = useState(false)
  const [saving, setSaving] = useState(false)
  const [reading, setReading] = useState(false)
  const [readNote, setReadNote] = useState('')

  // Fill price, units, rent and expenses from an OM, rent roll summary or T12.
  async function fillFrom(file: File) {
    setReading(true)
    const res = await extractDeal({ file })
    setReading(false)
    if (res.error || !res.facts) { toast(res.error ?? 'Could not read that', { tone: 'error' }); return }
    const f = res.facts
    const units = f.units ?? (form.units ? Number(form.units) : null)
    setForm(prev => ({
      ...prev,
      purchase_price: prev.purchase_price || (f.asking_price != null ? String(f.asking_price) : ''),
      units: prev.units || (f.units != null ? String(f.units) : ''),
      avg_rent: f.avg_rent != null ? String(Math.round(f.avg_rent)) : prev.avg_rent,
      opex_annual: f.opex_annual != null ? String(Math.round(f.opex_annual)) : prev.opex_annual,
      other_income_per_unit: f.other_income_annual != null && units ? String(Math.round(f.other_income_annual / units / 12)) : prev.other_income_per_unit,
    }))
    const bits = [
      f.avg_rent != null && 'in-place rent', f.opex_annual != null && 'T12 expenses', f.other_income_annual != null && 'other income',
    ].filter(Boolean)
    setReadNote(bits.length ? `Filled ${bits.join(', ')} from ${file.name}. Check them against the document.` : `Nothing usable in ${file.name}; enter the numbers by hand.`)
    if (!notes) setNotes(`From ${file.name}`)
  }

  const inputs = fromForm(form)
  const out: UwOutputs | null = inputs ? runQuickUw(inputs, hurdle) : null
  const need = inputs ? missingInputs(inputs) : []
  const set = (k: keyof UwInputs) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  async function save() {
    if (!inputs || !out) return
    setSaving(true)
    const { error } = await supabase.from('deal_underwritings').insert({
      deal_id: deal.id, kind: 'quick', label: label.trim() || null,
      inputs: inputs as unknown as Json, outputs: out as unknown as Json,
      purchase_price: inputs.purchase_price, noi_y1: Math.round(out.noi_y1), noi_y2: Math.round(out.noi_y2),
      year2_coc: out.year2_coc, going_in_cap: out.going_in_cap, dscr: out.dscr_y2,
      equity_required: Math.round(out.equity_required),
      is_current: true, notes: notes.trim() || null, created_by: userId,
    })
    setSaving(false)
    if (error) { toast('Could not save the underwriting', { tone: 'error' }); return }
    toast(`Saved. Year 2 cash-on-cash ${out.year2_coc.toFixed(2)}%`)
    await onSaved(out.year2_coc)
  }

  const tone = out ? (out.year2_coc >= hurdle ? 'text-green-700' : out.year2_coc >= hurdle - 1 ? 'text-amber-600' : 'text-red-600') : 'text-slate-400'

  return (
    <Modal title={`Quick underwrite: ${deal.name}`} onClose={onClose} maxWidth="3xl">
      <div className="p-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <label className="btn-secondary w-fit cursor-pointer">
            {reading ? <Loader2 size={14} className="animate-spin" /> : <FileUp size={14} />}
            {reading ? 'Reading…' : 'Fill from OM or T12 (PDF)'}
            <input type="file" accept="application/pdf" className="hidden" disabled={reading}
              onChange={e => { const f = e.target.files?.[0]; if (f) void fillFrom(f); e.target.value = '' }} />
          </label>
          {readNote && <p className="text-xs text-slate-500">{readNote}</p>}
          <Field label="Purchase price" value={form.purchase_price} onChange={set('purchase_price')} placeholder="e.g. 3.6M" />
          <Field label="Units" value={form.units} onChange={set('units')} inputMode="numeric" />
          <Field label="Average in-place rent per unit per month" value={form.avg_rent} onChange={set('avg_rent')} placeholder="e.g. 1,100" />
          <Field label="Operating expenses per year (T12)" value={form.opex_annual} onChange={set('opex_annual')}
            placeholder={`Blank uses ${form.opex_ratio_pct || defaults.opex_ratio_pct}% of income`} />
          <Field label="Upfront capex, paid with equity" value={form.upfront_capex} onChange={set('upfront_capex')} placeholder="0" />
          <button type="button" onClick={() => setShowAssumptions(s => !s)} className="text-xs text-blue-600 hover:underline">
            {showAssumptions ? 'Hide assumptions' : 'Show assumptions (vacancy, loan, growth)'}
          </button>
          {showAssumptions && (
            <div className="grid grid-cols-2 gap-2">
              {ASSUMPTIONS.map(a => (
                <Field key={a.key} small label={a.label + (a.suffix ? ` (${a.suffix})` : '')} value={form[a.key]} onChange={set(a.key)} />
              ))}
            </div>
          )}
        </div>

        <div className="space-y-3">
          {!out ? (
            <p className="text-sm text-slate-500">Add {need.join(', ')} to see the numbers.</p>
          ) : (
            <>
              <div className="rounded-xl bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Year 2 cash-on-cash</div>
                <div className={cn('text-3xl font-semibold tabular-nums', tone)}>{out.year2_coc.toFixed(2)}%</div>
                <div className="text-xs text-slate-500 mt-1">
                  Hurdle {hurdle}%.{' '}
                  {out.max_price_at_hurdle != null
                    ? <>Highest price that meets it: <span className="font-medium text-slate-800">{formatCurrency(out.max_price_at_hurdle)}</span>
                        {inputs?.units ? <> ({formatCurrency(Math.round(out.max_price_at_hurdle / inputs.units))}/door)</> : null}</>
                    : 'No price meets it at these assumptions.'}
                </div>
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-50">
                  <Line k="Gross potential rent, year 1" v={formatCurrency(Math.round(out.gpr_y1))} />
                  <Line k="Effective income, year 1" v={formatCurrency(Math.round(out.egi_y1))} />
                  <Line k="Expenses, year 1" v={formatCurrency(Math.round(out.opex_y1))} />
                  <Line k="NOI year 1 / year 2" v={`${formatCurrency(Math.round(out.noi_y1))} / ${formatCurrency(Math.round(out.noi_y2))}`} />
                  <Line k="Going-in cap rate" v={pct(out.going_in_cap)} />
                  <Line k="Loan" v={formatCurrency(Math.round(out.loan_amount))} />
                  <Line k="Debt service, year 2" v={formatCurrency(Math.round(out.debt_service_y2))} />
                  <Line k="Reserves" v={formatCurrency(Math.round(out.reserves))} />
                  <Line k="Cash flow, year 2" v={formatCurrency(Math.round(out.cash_flow_y2))} />
                  <Line k="Equity needed" v={formatCurrency(Math.round(out.equity_required))} />
                  <Line k="DSCR, year 2" v={out.dscr_y2 != null ? out.dscr_y2.toFixed(2) : '—'} />
                  <Line k="Breakeven occupancy" v={pct(out.breakeven_occupancy, 1)} />
                </tbody>
              </table>
            </>
          )}
          <Field label="Label (optional)" value={label} onChange={e => setLabel(e.target.value)} placeholder="e.g. At asking, OM rents" />
          <Field label="Note (optional)" value={notes} onChange={e => setNotes(e.target.value)} placeholder="Where the numbers came from" />
        </div>
      </div>
      <div className="px-6 pb-6 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-slate-500">Saving makes this the current underwriting and re-runs the buy-box screen.</p>
        <div className="flex gap-2">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={() => void save()} disabled={!out || saving} className="btn-primary">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Modal>
  )
}

function Field({ label, value, onChange, placeholder, inputMode, small }: {
  label: string
  value: string
  onChange: (e: React.ChangeEvent<HTMLInputElement>) => void
  placeholder?: string
  inputMode?: 'numeric' | 'decimal'
  small?: boolean
}) {
  return (
    <div>
      <label className={cn('label', small && '!text-[11px]')}>{label}</label>
      <input value={value} onChange={onChange} placeholder={placeholder} inputMode={inputMode ?? 'decimal'} className={small ? 'input-sm' : 'input'} />
    </div>
  )
}

function Line({ k, v }: { k: string; v: string }) {
  return <tr><td className="py-1 text-slate-500">{k}</td><td className="py-1 text-right tabular-nums text-slate-800">{v}</td></tr>
}

// ── Result of a full model, IC case or broker pro forma ──────

function ModelResultModal({ deal, userId, onClose, onSaved }: {
  deal: DealBasics
  userId: string | null
  onClose: () => void
  onSaved: (year2Coc: number | null, isCurrent: boolean) => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [f, setF] = useState({
    kind: 'full' as UwKind, label: '', price: deal.asking_price != null ? String(deal.asking_price) : '',
    noi_y1: '', coc: '', cap: '', dscr: '', equity: '', irr: '', em: '', max: '', url: '', notes: '', current: true,
  })
  const num = (v: string) => { const n = Number(v.replace(/[%x,$\s]/gi, '')); return v.trim() && Number.isFinite(n) ? n : null }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const coc = num(f.coc)
    const { error } = await supabase.from('deal_underwritings').insert({
      deal_id: deal.id, kind: f.kind, label: f.label.trim() || null,
      purchase_price: parseMoney(f.price), noi_y1: parseMoney(f.noi_y1),
      year2_coc: coc, going_in_cap: num(f.cap), dscr: num(f.dscr), equity_required: parseMoney(f.equity),
      irr: num(f.irr), equity_multiple: num(f.em),
      model_url: f.url.trim() || null, notes: f.notes.trim() || null,
      outputs: (parseMoney(f.max) != null ? { max_price_at_hurdle: parseMoney(f.max) } : {}) as Json,
      // A model you built and recorded yourself counts as reviewed.
      status: 'reviewed', source: 'manual', reviewed_by: userId, reviewed_at: new Date().toISOString(),
      is_current: f.current, created_by: userId,
    })
    if (error) { toast('Could not save', { tone: 'error' }); return }
    await onSaved(coc, f.current)
  }
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(s => ({ ...s, [k]: e.target.value }))

  return (
    <Modal title="Record a model result" onClose={onClose} maxWidth="xl">
      <form onSubmit={save} className="p-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Kind</label>
            <select value={f.kind} onChange={set('kind')} className="input">
              {UW_KINDS.filter(k => k.value !== 'quick').map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </div>
          <div><label className="label">Label</label><input value={f.label} onChange={set('label')} className="input" placeholder="e.g. v3 after rent roll" /></div>
          <div><label className="label">Purchase price</label><input value={f.price} onChange={set('price')} className="input" /></div>
          <div><label className="label">NOI, year 1</label><input value={f.noi_y1} onChange={set('noi_y1')} className="input" /></div>
          <div><label className="label">Year 2 cash-on-cash (%)</label><input value={f.coc} onChange={set('coc')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Going-in cap (%)</label><input value={f.cap} onChange={set('cap')} className="input" inputMode="decimal" /></div>
          <div><label className="label">DSCR</label><input value={f.dscr} onChange={set('dscr')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Equity needed</label><input value={f.equity} onChange={set('equity')} className="input" /></div>
          <div><label className="label">IRR (%)</label><input value={f.irr} onChange={set('irr')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Equity multiple</label><input value={f.em} onChange={set('em')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Max price at our hurdle</label><input value={f.max} onChange={set('max')} className="input" placeholder="Sets the LOI price" /></div>
        </div>
        <div><label className="label">Link to the model</label><input value={f.url} onChange={set('url')} className="input" placeholder="https://…" /></div>
        <div><label className="label">Note</label><input value={f.notes} onChange={set('notes')} className="input" /></div>
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" checked={f.current} onChange={e => setF(s => ({ ...s, current: e.target.checked }))} />
          Make this the current underwriting
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ── Full underwrite status ───────────────────────────────────

function FullUwBanner({ rows, onReview }: { rows: DealUnderwriting[]; onReview: (r: DealUnderwriting) => void }) {
  const full = rows.filter(r => r.kind === 'full' || r.kind === 'ic')
  const reviewed = full.find(r => r.status === 'reviewed')
  const draft = full.find(r => r.status === 'draft')
  if (reviewed) {
    return (
      <div className="mb-3 flex items-center gap-2 rounded-lg border border-green-200 px-3 py-2 text-xs text-green-800">
        <CheckCircle2 size={13} />Full underwrite reviewed. The LOI can be drafted from it.
      </div>
    )
  }
  return (
    <div className="mb-3 flex items-center gap-2 rounded-lg border border-amber-200 px-3 py-2 text-xs text-amber-800 flex-wrap">
      {draft ? (
        <>A template underwrite is drafted and waits on review before an LOI.
          <button onClick={() => onReview(draft)} className="font-medium underline">Review it</button></>
      ) : (
        <>No full underwrite yet. Add the rent roll, T12 and OM in the deal room, then use Template from documents, or record your own model.</>
      )}
    </div>
  )
}

// ── Template from documents ──────────────────────────────────

type DocPick = { id: string; title: string; doc_type: string; file_path: string | null; created_at: string }
const PRESELECT = ['rent_roll', 't12', 'om', 'financials']

function TemplateModal({ deal, onClose, onDrafted }: {
  deal: DealBasics
  onClose: () => void
  onDrafted: (id: string) => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [docs, setDocs] = useState<DocPick[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    void (async () => {
      const { data } = await supabase.from('deal_documents').select('id, title, doc_type, file_path, created_at')
        .eq('deal_id', deal.id).not('file_path', 'is', null).order('created_at', { ascending: false })
      const list = (data ?? []) as DocPick[]
      setDocs(list)
      // The newest of each kind that a template reads.
      const pre = new Set<string>()
      for (const t of PRESELECT) { const d = list.find(x => x.doc_type === t); if (d) pre.add(d.id) }
      setPicked(pre)
    })()
  }, [supabase, deal.id])

  async function run() {
    setBusy(true)
    const res = await fetch('/api/acquisitions/template-uw', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ deal_id: deal.id, document_ids: Array.from(picked) }),
    })
    const body = await res.json().catch(() => ({}))
    setBusy(false)
    if (!res.ok || !body.id) { toast(body.error ?? 'Could not build the template', { tone: 'error' }); return }
    toast('Template drafted. Review the numbers before it counts.')
    await onDrafted(String(body.id))
  }

  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n })

  return (
    <Modal title={`Template underwrite: ${deal.name}`} onClose={onClose} maxWidth="xl">
      <div className="p-6 space-y-3">
        <p className="text-sm text-slate-600">
          Pick the rent roll, T12 and OM to read. You get a draft full underwrite and an Excel template with live formulas to refine.
          It counts only after you review it and mark it reviewed.
        </p>
        {docs == null ? <div className="text-sm text-slate-400">Loading…</div>
          : docs.length === 0 ? <div className="text-sm text-slate-500">No files in the deal room yet. Add the rent roll, T12 and OM there first.</div>
          : (
            <ul className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
              {docs.map(d => (
                <li key={d.id} className="px-3 py-2 flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={picked.has(d.id)} onChange={() => toggle(d.id)} disabled={!picked.has(d.id) && picked.size >= 6} />
                  <span className="text-slate-800">{d.title}</span>
                  <span className="text-xs text-slate-400">{d.doc_type.replace('_', ' ')} · {format(parseISO(d.created_at), 'MMM d')}</span>
                </li>
              ))}
            </ul>
          )}
        <p className="text-xs text-slate-500">PDF, Excel and CSV files work. Up to six at once. Reading takes a minute or two.</p>
        <div className="flex justify-end gap-2">
          <button onClick={onClose} className="btn-secondary">Cancel</button>
          <button onClick={() => void run()} disabled={busy || picked.size === 0} className="btn-primary">
            {busy ? <><Loader2 size={14} className="animate-spin" />Reading…</> : <><Sparkles size={14} />Draft the template</>}
          </button>
        </div>
      </div>
    </Modal>
  )
}

// ── Review a draft full underwrite ───────────────────────────

function ReviewModal({ deal, row, defaults, hurdle, userId, onClose, onSaved }: {
  deal: DealBasics
  row: DealUnderwriting
  defaults: UwDefaults
  hurdle: number
  userId: string | null
  onClose: () => void
  onSaved: (year2Coc: number | null, reviewed: boolean) => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const tpl = readTemplateInputs(row.inputs)
  const prev = row.inputs && typeof row.inputs === 'object' && !Array.isArray(row.inputs) ? row.inputs as Partial<UwInputs> : null
  const [form, setForm] = useState<FormState>(() => toForm(defaults, deal, prev))
  const [modelUrl, setModelUrl] = useState(row.model_url ?? '')
  const [notes, setNotes] = useState(row.notes ?? '')
  const [saving, setSaving] = useState(false)
  const set = (k: keyof UwInputs) => (e: React.ChangeEvent<HTMLInputElement>) => setForm(f => ({ ...f, [k]: e.target.value }))

  const inputs = fromForm(form)
  const out = inputs ? runQuickUw(inputs, hurdle) : null
  const need = inputs ? missingInputs(inputs) : ['price', 'units', 'average rent']
  const merged: TemplateInputs | null = inputs && tpl ? { ...inputs, rentable_sf: tpl.rentable_sf, commercial_sf: tpl.commercial_sf, template: tpl.template } : null

  async function save(markReviewed: boolean) {
    if (!inputs || !out) { toast(`Add ${need.join(', ')} first`, { tone: 'error' }); return }
    const url = modelUrl.trim()
    if (url && !/^https?:\/\//.test(url)) { toast('Links start with https://', { tone: 'error' }); return }
    if (markReviewed && !window.confirm('Mark this full underwrite reviewed? It becomes the current underwriting and the LOI can be drafted from it.')) return
    setSaving(true)
    const { error } = await supabase.from('deal_underwritings').update({
      inputs: (merged ?? { ...(prev ?? {}), ...inputs }) as unknown as Json, outputs: out as unknown as Json,
      purchase_price: inputs.purchase_price, noi_y1: Math.round(out.noi_y1), noi_y2: Math.round(out.noi_y2),
      year2_coc: out.year2_coc, going_in_cap: out.going_in_cap, dscr: out.dscr_y2, equity_required: Math.round(out.equity_required),
      model_url: url || null, notes: notes.trim() || null,
      ...(markReviewed ? { status: 'reviewed' as const, is_current: true, reviewed_by: userId } : {}),
    }).eq('id', row.id)
    setSaving(false)
    if (error) { toast('Could not save', { tone: 'error' }); return }
    toast(markReviewed ? 'Reviewed. This is now the current underwriting.' : 'Saved as a draft')
    await onSaved(out.year2_coc, markReviewed)
  }

  const tone = out ? (out.year2_coc >= hurdle ? 'text-green-700' : out.year2_coc >= hurdle - 1 ? 'text-amber-600' : 'text-red-600') : 'text-slate-400'
  const flags = tpl?.template.flags ?? []

  return (
    <Modal title={`Review the full underwrite: ${deal.name}`} onClose={onClose} maxWidth="3xl">
      <div className="p-6 grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          {flags.length > 0 && (
            <div className="rounded-lg border border-amber-200 px-3 py-2">
              <div className="text-xs font-medium text-amber-800 mb-1">Check before marking reviewed</div>
              <ul className="text-xs text-slate-700 space-y-0.5 list-disc pl-4">{flags.map((f, i) => <li key={i}>{f}</li>)}</ul>
            </div>
          )}
          {tpl && (
            <p className="text-xs text-slate-500">
              Read from {tpl.template.sources.join(', ') || 'the documents'}.
              {tpl.template.occupancy_pct != null && <> Occupancy {tpl.template.occupancy_pct}%.</>}
              {tpl.template.avg_market_rent != null && <> Market rent {formatCurrency(Math.round(tpl.template.avg_market_rent))}.</>}
            </p>
          )}
          <Field label="Purchase price" value={form.purchase_price} onChange={set('purchase_price')} />
          <Field label="Units" value={form.units} onChange={set('units')} inputMode="numeric" />
          <Field label="Average in-place rent per unit per month" value={form.avg_rent} onChange={set('avg_rent')} />
          <Field label="Operating expenses per year, adjusted for us" value={form.opex_annual} onChange={set('opex_annual')} />
          <Field label="Upfront capex, paid with equity" value={form.upfront_capex} onChange={set('upfront_capex')} />
          <div className="grid grid-cols-2 gap-2">
            {ASSUMPTIONS.map(a => (
              <Field key={a.key} small label={a.label + (a.suffix ? ` (${a.suffix})` : '')} value={form[a.key]} onChange={set(a.key)} />
            ))}
          </div>
        </div>

        <div className="space-y-3">
          {!out ? <p className="text-sm text-slate-500">Add {need.join(', ')} to see the numbers.</p> : (
            <>
              <div className="rounded-xl bg-slate-50 p-4">
                <div className="text-xs text-slate-500">Year 2 cash-on-cash</div>
                <div className={cn('text-3xl font-semibold tabular-nums', tone)}>{out.year2_coc.toFixed(2)}%</div>
                <div className="text-xs text-slate-500 mt-1">
                  Hurdle {hurdle}%.{' '}
                  {out.max_price_at_hurdle != null
                    ? <>Max price at the hurdle: <span className="font-medium text-slate-800">{formatCurrency(out.max_price_at_hurdle)}</span></>
                    : 'No price meets it at these assumptions.'}
                </div>
              </div>
              <table className="w-full text-xs">
                <tbody className="divide-y divide-slate-50">
                  <Line k="Effective income, year 1" v={formatCurrency(Math.round(out.egi_y1))} />
                  <Line k="Expenses, year 1" v={formatCurrency(Math.round(out.opex_y1))} />
                  <Line k="NOI year 1 / year 2" v={`${formatCurrency(Math.round(out.noi_y1))} / ${formatCurrency(Math.round(out.noi_y2))}`} />
                  <Line k="Going-in cap rate" v={pct(out.going_in_cap)} />
                  <Line k="Debt service, year 2" v={formatCurrency(Math.round(out.debt_service_y2))} />
                  <Line k="Equity needed" v={formatCurrency(Math.round(out.equity_required))} />
                  <Line k="DSCR, year 2" v={out.dscr_y2 != null ? out.dscr_y2.toFixed(2) : '—'} />
                </tbody>
              </table>
            </>
          )}
          {merged && (
            <button type="button" onClick={() => downloadTemplate(deal.name, merged, hurdle)} className="btn-secondary">
              <Download size={14} />Download the Excel template
            </button>
          )}
          <div>
            <label className="label">Link to the refined model (optional)</label>
            <input value={modelUrl} onChange={e => setModelUrl(e.target.value)} className="input" placeholder="https://…" />
          </div>
          <div>
            <label className="label">Review note</label>
            <input value={notes} onChange={e => setNotes(e.target.value)} className="input" placeholder="What you changed and why" />
          </div>
        </div>
      </div>
      <div className="px-6 pb-6 flex items-center justify-between gap-3 flex-wrap">
        <p className="text-xs text-slate-500">Refine in Excel if you like, then carry the final numbers back here. Marking it reviewed opens the LOI.</p>
        <div className="flex gap-2">
          <button onClick={onClose} className="btn-secondary">Close</button>
          <button onClick={() => void save(false)} disabled={saving} className="btn-secondary">Save draft</button>
          <button onClick={() => void save(true)} disabled={saving || !out} className="btn-primary"><CheckCircle2 size={14} />Mark reviewed</button>
        </div>
      </div>
    </Modal>
  )
}
