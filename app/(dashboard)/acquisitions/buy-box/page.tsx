'use client'

// Buy box: the criteria every deal is screened against. Each box is a
// set of rules; a deal fits if it passes every rule of any active box.
// Saving here re-screens the live deals so the board stays current.
// Below the boxes: the default assumptions the quick-underwriting
// calculator starts from (vacancy, expenses, loan terms), and the
// standard LOI terms every new offer starts from.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { AcqBuyBox, Deal } from '@/lib/supabase/types'
import { formatCurrency } from '@/lib/utils'
import { InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { CADENCE_TYPES, CONTACT_TYPES, LIVE_STAGES } from '@/lib/acquisitions/vocab'
import { loadCadenceDefaults, type CadenceDefaults } from '@/lib/acquisitions/cadence'
import { loadBuyBoxes, loadUwDefaults, parseIntOrNull, parseMoney, screenFields } from '@/lib/acquisitions/data'
import type { UwDefaults } from '@/lib/acquisitions/underwriting'
import { loadLoiDefaults, type LoiDefaults } from '@/lib/acquisitions/loi'
import type { Json } from '@/lib/supabase/types'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'

const list = (v: string) => v.split(',').map(s => s.trim()).filter(Boolean)

export default function BuyBoxPage() {
  const supabase = useMemo(() => createClient(), [])
  const [boxes, setBoxes] = useState<AcqBuyBox[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [rescreening, setRescreening] = useState(false)
  const [uw, setUw] = useState<UwDefaults | null>(null)
  const [loi, setLoi] = useState<LoiDefaults | null>(null)
  const [cadence, setCadence] = useState<CadenceDefaults | null>(null)

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase.from('acq_buy_boxes').select('*').order('created_at')
    if (error) {
      if (isSchemaGapError(error)) setSchemaGap(error)
      setLoading(false)
      return
    }
    setBoxes((data ?? []) as AcqBuyBox[])
    setUw(await loadUwDefaults(supabase))
    setLoi(await loadLoiDefaults(supabase))
    setCadence(await loadCadenceDefaults(supabase))
    setLoading(false)
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Re-screen every live deal against the current boxes.
  const rescreen = useCallback(async (quiet = false) => {
    setRescreening(true)
    const active = await loadBuyBoxes(supabase)
    const { data } = await supabase.from('deals')
      .select('id, units, asking_price, city, state, market, town_population, year2_coc, buy_box_fit')
      .in('stage', LIVE_STAGES)
    const deals = (data ?? []) as Pick<Deal, 'id' | 'units' | 'asking_price' | 'city' | 'state' | 'market' | 'town_population' | 'year2_coc' | 'buy_box_fit'>[]
    let changed = 0
    for (const d of deals) {
      const fields = screenFields(d, active)
      const { error } = await supabase.from('deals').update(fields).eq('id', d.id)
      if (!error && fields.buy_box_fit !== d.buy_box_fit) changed++
    }
    setRescreening(false)
    if (!quiet || changed) toast(`Re-screened ${deals.length} live deal${deals.length === 1 ? '' : 's'}${changed ? `, ${changed} changed fit` : ''}`)
  }, [supabase])

  async function patch(box: AcqBuyBox, fields: Partial<AcqBuyBox>) {
    const { data, error } = await supabase.from('acq_buy_boxes').update(fields).eq('id', box.id).select('*').single()
    if (error || !data) { toast('Could not save', { tone: 'error' }); return }
    setBoxes(bs => bs.map(b => (b.id === box.id ? (data as AcqBuyBox) : b)))
    void rescreen(true)
  }

  async function saveUw(key: keyof UwDefaults, raw: string) {
    if (!uw) return
    const n = Number(raw.replace(/[$,%\s]/g, ''))
    if (!raw.trim() || !Number.isFinite(n)) { toast('Use a number', { tone: 'error' }); return }
    const next = { ...uw, [key]: n }
    const { error } = await supabase.from('acq_settings').upsert({ key: 'uw_defaults', value: next as unknown as Json })
    if (error) { toast('Could not save', { tone: 'error' }); return }
    setUw(next)
  }

  async function saveCadence(type: string, raw: string) {
    if (!cadence) return
    const n = Number(raw.replace(/[^\d.]/g, ''))
    if (!raw.trim() || !Number.isFinite(n) || n < 1 || n > 730) { toast('Use a number of days from 1 to 730', { tone: 'error' }); return }
    const next = { ...cadence, [type]: Math.round(n) }
    const { error } = await supabase.from('acq_settings').upsert({ key: 'cadence_defaults', value: next as unknown as Json })
    if (error) { toast('Could not save', { tone: 'error' }); return }
    setCadence(next)
  }

  async function saveLoi(key: keyof LoiDefaults, raw: string) {
    if (!loi) return
    let v: string | number = raw.trim()
    if (typeof loi[key] === 'number') {
      const n = Number(raw.replace(/[$,%\s]/g, ''))
      if (!raw.trim() || !Number.isFinite(n) || n < 0) { toast('Use a number', { tone: 'error' }); return }
      v = n
    }
    const next = { ...loi, [key]: v }
    const { error } = await supabase.from('acq_settings').upsert({ key: 'loi_defaults', value: next as unknown as Json })
    if (error) { toast('Could not save', { tone: 'error' }); return }
    setLoi(next)
  }

  async function add() {
    const { data, error } = await supabase.from('acq_buy_boxes').insert({ name: 'New buy box', active: false }).select('*').single()
    if (error || !data) { toast('Could not add', { tone: 'error' }); return }
    setBoxes(bs => [...bs, data as AcqBuyBox])
  }

  async function remove(box: AcqBuyBox) {
    if (!window.confirm(`Delete the ${box.name} buy box?`)) return
    const { error } = await supabase.from('acq_buy_boxes').delete().eq('id', box.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    setBoxes(bs => bs.filter(b => b.id !== box.id))
    void rescreen(true)
  }

  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h1 className="page-title">Buy box</h1>
          <p className="text-sm text-slate-500 mt-0.5">A deal fits when it passes every rule of any active box. Blank rules are ignored.</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => void rescreen()} disabled={rescreening} className="btn-secondary">
            <RefreshCw size={14} className={rescreening ? 'animate-spin' : ''} />Re-screen deals
          </button>
          <button onClick={add} className="btn-primary"><Plus size={14} />Add box</button>
        </div>
      </div>

      {loading ? <div className="text-sm text-slate-400">Loading…</div> : boxes.map(box => (
        <section key={box.id} className="card p-4 space-y-2.5">
          <div className="flex items-center justify-between gap-3">
            <InlineText value={box.name} onSave={v => { if (v.trim()) void patch(box, { name: v.trim() }) }}
              displayClassName="text-sm font-semibold text-slate-900" />
            <div className="flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-600 cursor-pointer">
                <input type="checkbox" checked={box.active} onChange={e => void patch(box, { active: e.target.checked })} />Active
              </label>
              <button onClick={() => void remove(box)} className="text-slate-400 hover:text-red-600" aria-label="Delete box"><Trash2 size={13} /></button>
            </div>
          </div>
          <Row label="Markets">
            <InlineText value={box.markets.join(', ')} placeholder="Any market" onSave={v => void patch(box, { markets: list(v) })} />
          </Row>
          <Row label="States">
            <InlineText value={box.states.join(', ')} placeholder="Any state"
              onSave={v => void patch(box, { states: list(v).map(s => s.toUpperCase()) })} />
          </Row>
          <Row label="Minimum units">
            <InlineText value={box.min_units?.toString()} placeholder="No minimum" onSave={v => void patch(box, { min_units: parseIntOrNull(v) })} />
          </Row>
          <Row label="Max price per door">
            <InlineText value={box.max_price_per_unit != null ? formatCurrency(box.max_price_per_unit) : ''} placeholder="No cap"
              onSave={v => {
                const n = parseMoney(v)
                if (v.trim() && n == null) { toast('Use a number, like 65k or 65,000', { tone: 'error' }); return }
                void patch(box, { max_price_per_unit: n })
              }} />
          </Row>
          <Row label="Min town population">
            <InlineText value={box.min_town_population?.toLocaleString()} placeholder="No minimum"
              onSave={v => void patch(box, { min_town_population: parseIntOrNull(v) })} />
          </Row>
          <Row label="Min year 2 cash-on-cash">
            <InlineText value={box.min_year2_coc != null ? `${box.min_year2_coc}%` : ''} placeholder="No hurdle"
              onSave={v => {
                const t = v.replace(/[%\s]/g, '')
                const n = t ? Number(t) : null
                if (t && !Number.isFinite(n)) { toast('Use a percent, like 6', { tone: 'error' }); return }
                void patch(box, { min_year2_coc: n })
              }} />
          </Row>
          <Row label="Notes">
            <InlineText value={box.notes} multiline placeholder="Why this box exists" onSave={v => void patch(box, { notes: v.trim() || null })} />
          </Row>
        </section>
      ))}

      {uw && (
        <section className="card p-4 space-y-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Quick underwriting defaults</h2>
            <p className="text-xs text-slate-500 mt-0.5">Where the year 2 cash-on-cash calculator starts on each deal. You can change any of these on a deal.</p>
          </div>
          {UW_FIELDS.map(f => (
            <Row key={f.key} label={f.label}>
              <InlineText value={`${f.prefix ?? ''}${uw[f.key].toLocaleString()}${f.suffix ?? ''}`} onSave={v => void saveUw(f.key, v)} />
            </Row>
          ))}
        </section>
      )}

      {cadence && (
        <section className="card p-4 space-y-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Reach-out cadence</h2>
            <p className="text-xs text-slate-500 mt-0.5">How often we want to talk with each kind of contact. Set a different pace on any contact&apos;s page. Calls due shows who is past theirs.</p>
          </div>
          {CADENCE_TYPES.map(t => (
            <Row key={t} label={CONTACT_TYPES.find(c => c.value === t)?.label ?? t}>
              <InlineText value={`Every ${cadence[t]} days`} onSave={v => void saveCadence(t, v)} />
            </Row>
          ))}
        </section>
      )}

      {loi && (
        <section className="card p-4 space-y-2.5">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">LOI defaults</h2>
            <p className="text-xs text-slate-500 mt-0.5">The Word LOI follows the standard C2 LOI and starts from these. The price starts at the reviewed underwrite&apos;s max price at the hurdle, never above the ask.</p>
          </div>
          {LOI_FIELDS.map(f => (
            <Row key={f.key} label={f.label}>
              <InlineText value={typeof loi[f.key] === 'number' ? `${f.prefix ?? ''}${(loi[f.key] as number).toLocaleString()}${f.suffix ?? ''}` : (loi[f.key] as string)}
                placeholder={f.placeholder} multiline={f.key === 'extra_terms'} onSave={v => void saveLoi(f.key, v)} />
            </Row>
          ))}
        </section>
      )}
    </div>
  )
}

const LOI_FIELDS: { key: keyof LoiDefaults; label: string; prefix?: string; suffix?: string; placeholder?: string }[] = [
  { key: 'buyer_entity', label: 'Buyer' },
  { key: 'signer_name', label: 'Signer', placeholder: 'Who signs' },
  { key: 'signer_title', label: 'Signer title' },
  { key: 'co_buyer_entity', label: 'Co-buyer', placeholder: 'None' },
  { key: 'co_signer_name', label: 'Co-buyer signer', placeholder: 'None' },
  { key: 'co_signer_title', label: 'Co-buyer signer title', placeholder: 'None' },
  { key: 'earnest_money_pct', label: 'Earnest money', suffix: '% of price' },
  { key: 'em_days', label: 'Earnest money due', suffix: ' business days after PSA' },
  { key: 'psa_days', label: 'Seller delivers PSA', suffix: ' business days' },
  { key: 'seller_docs_days', label: 'Seller delivers Exhibit A', suffix: ' business days after PSA' },
  { key: 'dd_days', label: 'Study period', suffix: ' days' },
  { key: 'close_days', label: 'Close', suffix: ' days after study period' },
  { key: 'extension_days', label: 'Closing extension', suffix: ' days (0 for none)' },
  { key: 'extension_deposit', label: 'Extension deposit', prefix: '$', suffix: ' (0 = same as earnest money)' },
  { key: 'exclusivity', label: 'Exclusivity' },
  { key: 'response_days', label: 'Seller countersigns within', suffix: ' days, by 5:00 PM MT' },
  { key: 'financing_days', label: 'Financing key date', suffix: ' days (internal only)' },
  { key: 'price_round_to', label: 'Round price down to', prefix: '$' },
  { key: 'extra_terms', label: 'Added sections', placeholder: 'Title: text, one per paragraph' },
]

const UW_FIELDS: { key: keyof UwDefaults; label: string; prefix?: string; suffix?: string }[] = [
  { key: 'vacancy_pct', label: 'Vacancy and credit loss', suffix: '%' },
  { key: 'other_income_per_unit', label: 'Other income per unit', prefix: '$', suffix: '/mo' },
  { key: 'opex_ratio_pct', label: 'Expense ratio (no T12)', suffix: '% of EGI' },
  { key: 'capex_reserve_per_unit', label: 'Capex reserve per unit', prefix: '$', suffix: '/yr' },
  { key: 'closing_cost_pct', label: 'Closing costs', suffix: '% of price' },
  { key: 'ltv_pct', label: 'Loan to value', suffix: '%' },
  { key: 'rate_pct', label: 'Interest rate', suffix: '%' },
  { key: 'amort_years', label: 'Amortization', suffix: ' years' },
  { key: 'io_years', label: 'Interest-only period', suffix: ' years' },
  { key: 'rent_growth_pct', label: 'Rent growth, year 1 to 2', suffix: '%' },
  { key: 'expense_growth_pct', label: 'Expense growth, year 1 to 2', suffix: '%' },
]

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xs text-slate-500 w-36 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0 text-sm text-slate-800">{children}</div>
    </div>
  )
}
