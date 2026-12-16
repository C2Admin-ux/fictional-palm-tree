'use client'

// Buy box: the criteria every deal is screened against. Each box is a
// set of rules; a deal fits if it passes every rule of any active box.
// Saving here re-screens the live deals so the board stays current.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { AcqBuyBox, Deal } from '@/lib/supabase/types'
import { formatCurrency } from '@/lib/utils'
import { InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { LIVE_STAGES } from '@/lib/acquisitions/vocab'
import { loadBuyBoxes, parseIntOrNull, parseMoney, screenFields } from '@/lib/acquisitions/data'
import { Plus, RefreshCw, Trash2 } from 'lucide-react'

const list = (v: string) => v.split(',').map(s => s.trim()).filter(Boolean)

export default function BuyBoxPage() {
  const supabase = useMemo(() => createClient(), [])
  const [boxes, setBoxes] = useState<AcqBuyBox[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [rescreening, setRescreening] = useState(false)

  const fetchAll = useCallback(async () => {
    const { data, error } = await supabase.from('acq_buy_boxes').select('*').order('created_at')
    if (error) {
      if (isSchemaGapError(error)) setSchemaGap(error)
      setLoading(false)
      return
    }
    setBoxes((data ?? []) as AcqBuyBox[])
    setLoading(false)
  }, [supabase])

  useEffect(() => { fetchAll() }, [fetchAll])

  // Re-screen every live deal against the current boxes.
  const rescreen = useCallback(async (quiet = false) => {
    setRescreening(true)
    const active = await loadBuyBoxes(supabase)
    const { data } = await supabase.from('deals')
      .select('id, units, asking_price, city, state, market, town_population, buy_box_fit')
      .in('stage', LIVE_STAGES)
    const deals = (data ?? []) as Pick<Deal, 'id' | 'units' | 'asking_price' | 'city' | 'state' | 'market' | 'town_population' | 'buy_box_fit'>[]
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
          <Row label="Notes">
            <InlineText value={box.notes} multiline placeholder="Why this box exists" onSave={v => void patch(box, { notes: v.trim() || null })} />
          </Row>
        </section>
      ))}
    </div>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xs text-slate-500 w-36 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0 text-sm text-slate-800">{children}</div>
    </div>
  )
}
