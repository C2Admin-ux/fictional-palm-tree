'use client'

// Add a deal to the inbox from whatever the broker sent. Paste the email
// or drop the OM or flyer, and the facts fill in for you to check. If we
// already have the property, it is added as another source on that deal
// instead of a second copy. When the document gives in-place rent, a
// first underwrite runs on save, so the inbox shows our max price at
// once.

import { useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Json } from '@/lib/supabase/types'
import { contactLabel, ensureOrganization, type ContactLite } from '@/lib/acquisitions/contacts'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { DEAL_SOURCES, STAGE_LABEL, type DealSource, type DealStage } from '@/lib/acquisitions/vocab'
import { hurdleFrom, loadBuyBoxes, loadUwDefaults, parseIntOrNull, parseMoney, screenFields } from '@/lib/acquisitions/data'
import { runQuickUw } from '@/lib/acquisitions/underwriting'
import { extractDeal, type ExtractedDeal } from '@/lib/acquisitions/extract'
import { formatCurrency } from '@/lib/utils'
import { FileUp, Sparkles, Loader2, Link2 } from 'lucide-react'

type Match = { id: string; name: string; stage: string; city: string | null; units: number | null; asking_price: number | null; matched_on: 'address' | 'name' }

const EMPTY = {
  name: '', address: '', city: '', state: '', market: '',
  units: '', asking_price: '', offers_due_date: '', year_built: '',
  source: 'broker_listing' as DealSource, listing_url: '', broker_id: '',
  new_broker_name: '', new_broker_email: '', new_broker_firm: '', notes: '',
}

export function AddDealModal({ contacts, userId, markets, onClose, onSaved }: {
  contacts: ContactLite[]
  userId: string | null
  markets: string[]
  onClose: () => void
  /** Called with the deal's id, and whether it was merged into an existing deal. */
  onSaved: (dealId: string, merged: boolean) => void
}) {
  const supabase = useMemo(() => createClient(), [])
  const [paste, setPaste] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [reading, setReading] = useState(false)
  const [read, setRead] = useState<ExtractedDeal | null>(null)
  const [form, setForm] = useState(EMPTY)
  const [matches, setMatches] = useState<Match[]>([])
  const [saving, setSaving] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const brokers = contacts.filter(c => c.types.includes('broker'))

  const set = (k: keyof typeof EMPTY) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }))

  // Look for the same property as the facts change.
  useEffect(() => {
    const name = form.name.trim(), address = form.address.trim(), city = form.city.trim()
    if (!address && !name) { setMatches([]); return }
    const t = setTimeout(async () => {
      const { data } = await supabase.rpc('acq_find_deals', { p_address: address || null, p_city: city || null, p_name: name || null })
      setMatches((data ?? []) as Match[])
    }, 350)
    return () => clearTimeout(t)
  }, [form.name, form.address, form.city, supabase])

  async function readIt() {
    if (!paste.trim() && !file) { toast('Paste the email or add the OM first', { tone: 'error' }); return }
    setReading(true)
    const res = await extractDeal({ text: paste, file })
    setReading(false)
    if (res.error || !res.facts) { toast(res.error ?? 'Could not read that', { tone: 'error' }); return }
    const f = res.facts
    setRead(f)
    let known: { id: string } | null = null
    if (f.broker_email) {
      const like = f.broker_email.replace(/[\\%_]/g, m => `\\${m}`)
      const { data } = await supabase.from('crm_contacts').select('id').ilike('email', like).maybeSingle()
      known = data ?? null
    }
    setForm(prev => ({
      ...prev,
      name: f.name ?? prev.name,
      address: f.address ?? prev.address,
      city: f.city ?? prev.city,
      state: f.state ?? prev.state,
      units: f.units != null ? String(f.units) : prev.units,
      asking_price: f.asking_price != null ? formatCurrency(f.asking_price) : prev.asking_price,
      offers_due_date: f.offers_due_date ?? prev.offers_due_date,
      year_built: f.year_built != null ? String(f.year_built) : prev.year_built,
      broker_id: known?.id ?? prev.broker_id,
      new_broker_name: known ? '' : f.broker_name ?? '',
      new_broker_email: known ? '' : f.broker_email ?? '',
      new_broker_firm: known ? '' : f.broker_firm ?? '',
      notes: [prev.notes, f.highlights].filter(Boolean).join('\n'),
    }))
  }

  async function brokerId(): Promise<string | null> {
    if (form.broker_id) return form.broker_id
    const name = form.new_broker_name.trim(), email = form.new_broker_email.trim().toLowerCase()
    if (!name && !email) return null
    if (email) {
      const like = email.replace(/[\\%_]/g, m => `\\${m}`)
      const { data } = await supabase.from('crm_contacts').select('id, types').ilike('email', like).maybeSingle()
      if (data) {
        if (!data.types.includes('broker')) await supabase.from('crm_contacts').update({ types: [...data.types, 'broker'] }).eq('id', data.id)
        return data.id
      }
    }
    const orgId = await ensureOrganization(supabase, form.new_broker_firm, 'brokerage').catch(() => null)
    const { data, error } = await supabase.from('crm_contacts').insert({
      full_name: name || email.split('@')[0], email: email || null, types: ['broker'],
      organization_id: orgId, relationship: 'new', markets: form.city.trim() ? [form.city.trim()] : [], created_by: userId,
    }).select('id').single()
    if (error) { toast('Could not add the broker; the deal will save without one', { tone: 'error' }); return null }
    return data.id
  }

  const price = parseMoney(form.asking_price)
  const priceBad = form.asking_price.trim() !== '' && price == null

  async function addAsSource(m: Match) {
    setSaving(true)
    const broker = await brokerId()
    const { error } = await supabase.from('deal_sources').insert({
      deal_id: m.id, source: form.source, broker_id: broker, asking_price: price,
      listing_url: /^https?:\/\//i.test(form.listing_url.trim()) ? form.listing_url.trim() : null,
      notes: form.notes.trim() || null, created_by: userId,
    })
    if (error) { setSaving(false); toast('Could not add it to that deal', { tone: 'error' }); return }
    // Fill blanks on the deal from what this source told us.
    const { data: d } = await supabase.from('deals').select('*').eq('id', m.id).single()
    if (d) {
      const fill: Record<string, unknown> = {}
      if (d.units == null && parseIntOrNull(form.units) != null) fill.units = parseIntOrNull(form.units)
      if (d.asking_price == null && price != null) fill.asking_price = price
      if (d.broker_id == null && broker) fill.broker_id = broker
      if (d.offers_due_date == null && form.offers_due_date) fill.offers_due_date = form.offers_due_date
      if (Object.keys(fill).length) {
        if ('units' in fill || 'asking_price' in fill) Object.assign(fill, screenFields({ ...d, ...fill }, await loadBuyBoxes(supabase)))
        await supabase.from('deals').update(fill).eq('id', m.id)
      }
    }
    setSaving(false)
    toast(`Added as another source on ${m.name}`)
    onSaved(m.id, true)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) return
    if (priceBad) { toast('Asking price should be a number, like 3.6M or 3,600,000', { tone: 'error' }); return }
    setSaving(true)
    const broker = await brokerId()
    const facts = {
      units: parseIntOrNull(form.units), asking_price: price,
      city: form.city.trim() || null, state: form.state.trim().toUpperCase() || null,
      market: form.market.trim() || form.city.trim() || null, town_population: null,
    }
    const boxes = await loadBuyBoxes(supabase)
    const url = /^https?:\/\//i.test(form.listing_url.trim()) ? form.listing_url.trim() : null
    const { data, error } = await supabase.from('deals').insert({
      name: form.name.trim(), address: form.address.trim() || null, ...facts,
      year_built: parseIntOrNull(form.year_built), offers_due_date: form.offers_due_date || null,
      source: form.source, listing_url: url, broker_id: broker, owner_id: userId, stage: 'new',
      notes: form.notes.trim() || null, created_by: userId, first_seen_at: new Date().toISOString(),
      ...screenFields(facts, boxes),
    }).select('id').single()
    if (error || !data) { setSaving(false); toast(`Could not save the deal${error ? `: ${error.message}` : ''}`, { tone: 'error' }); return }
    await supabase.from('deal_sources').insert({
      deal_id: data.id, source: form.source, broker_id: broker, asking_price: price, listing_url: url, created_by: userId,
    })

    // First underwrite from the document, when it gave in-place rent.
    if (read?.avg_rent && facts.units && price) {
      const defaults = await loadUwDefaults(supabase)
      const inputs = {
        ...defaults, purchase_price: price, units: facts.units, avg_rent: read.avg_rent,
        opex_annual: read.opex_annual, upfront_capex: 0,
        other_income_per_unit: read.other_income_annual ? Math.round(read.other_income_annual / facts.units / 12) : defaults.other_income_per_unit,
      }
      const out = runQuickUw(inputs, hurdleFrom(boxes))
      if (out) {
        await supabase.from('deal_underwritings').insert({
          deal_id: data.id, kind: 'quick', label: 'First look from the broker’s numbers',
          inputs: inputs as unknown as Json, outputs: out as unknown as Json,
          purchase_price: price, noi_y1: Math.round(out.noi_y1), noi_y2: Math.round(out.noi_y2),
          year2_coc: out.year2_coc, going_in_cap: out.going_in_cap, dscr: out.dscr_y2,
          equity_required: Math.round(out.equity_required), is_current: true, created_by: userId,
          notes: read.opex_annual ? 'In-place rent and T12 expenses from the document; check both.' : 'In-place rent from the document; expenses at the default ratio.',
        })
        // Re-screen with the year 2 number now on the deal.
        await supabase.from('deals').update(screenFields({ ...facts, year2_coc: out.year2_coc }, boxes)).eq('id', data.id)
      }
    }
    setSaving(false)
    onSaved(data.id, false)
  }

  return (
    <Modal title="Add a deal" onClose={onClose} maxWidth="3xl">
      <form onSubmit={save} className="p-6 space-y-5">
        <div className="rounded-lg border border-slate-200 p-4 space-y-3">
          <div className="text-sm font-medium text-slate-800">From the broker&apos;s email or OM</div>
          <textarea value={paste} onChange={e => setPaste(e.target.value)} className="input min-h-[90px] resize-y text-xs"
            placeholder="Paste the broker's email or the OM summary here" />
          <div className="flex items-center gap-2 flex-wrap">
            <input ref={fileRef} type="file" accept="application/pdf" className="hidden" onChange={e => setFile(e.target.files?.[0] ?? null)} />
            <button type="button" onClick={() => fileRef.current?.click()} className="btn-secondary">
              <FileUp size={14} />{file ? file.name : 'Add OM or flyer (PDF)'}
            </button>
            <button type="button" onClick={() => void readIt()} disabled={reading} className="btn-primary">
              {reading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}{reading ? 'Reading…' : 'Fill in from it'}
            </button>
            {read && <span className="text-xs text-slate-500">Read it{read.confidence ? ` (${read.confidence} confidence)` : ''}. Check the facts below.</span>}
          </div>
          {read && (read.avg_rent || read.opex_annual || read.noi_annual) && (
            <p className="text-xs text-slate-600">
              {read.avg_rent ? `In-place rent ${formatCurrency(read.avg_rent)}/unit. ` : ''}
              {read.opex_annual ? `T12 expenses ${formatCurrency(read.opex_annual)}. ` : ''}
              {read.noi_annual ? `T12 NOI ${formatCurrency(read.noi_annual)}. ` : ''}
              {read.avg_rent && price && form.units ? 'A first underwrite runs when you save.' : ''}
            </p>
          )}
        </div>

        {matches.length > 0 && (
          <div className="rounded-lg border border-amber-300 px-4 py-3 space-y-2">
            <div className="text-sm text-amber-800">We already have this property. You can add this as another source on it instead of a second copy.</div>
            {matches.map(m => (
              <div key={m.id} className="flex items-center justify-between gap-2 text-sm">
                <span className="text-slate-700">
                  {m.name}{m.city ? `, ${m.city}` : ''} · {STAGE_LABEL[m.stage as DealStage] ?? m.stage}
                  {m.units ? ` · ${m.units} units` : ''}{m.asking_price ? ` · ${formatCurrency(m.asking_price)}` : ''}
                  <span className="text-xs text-slate-400"> (same {m.matched_on})</span>
                </span>
                <button type="button" disabled={saving} onClick={() => void addAsSource(m)} className="btn-secondary !py-1 text-xs">
                  <Link2 size={12} />Add as source
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label">Deal name *</label>
            <input required value={form.name} onChange={set('name')} className="input" placeholder="e.g. Parker Place Apartments" />
          </div>
          <div className="col-span-2">
            <label className="label">Street address</label>
            <input value={form.address} onChange={set('address')} className="input" />
          </div>
          <div><label className="label">City</label><input value={form.city} onChange={set('city')} className="input" /></div>
          <div className="grid grid-cols-2 gap-3">
            <div><label className="label">State</label><input value={form.state} onChange={set('state')} className="input" maxLength={2} placeholder="CO" /></div>
            <div>
              <label className="label">Market</label>
              <input value={form.market} onChange={set('market')} className="input" list="acq-add-markets" placeholder="Same as city" />
              <datalist id="acq-add-markets">{markets.map(m => <option key={m} value={m} />)}</datalist>
            </div>
          </div>
          <div><label className="label">Units</label><input value={form.units} onChange={set('units')} className="input" inputMode="numeric" /></div>
          <div>
            <label className="label">Asking price</label>
            <input value={form.asking_price} onChange={set('asking_price')} className="input" placeholder="Blank if unpriced" />
            {price != null && parseIntOrNull(form.units) ? (
              <div className="text-[11px] text-slate-500 mt-0.5">{formatCurrency(Math.round(price / (parseIntOrNull(form.units) as number)))}/door</div>
            ) : null}
          </div>
          <div><label className="label">Offers due</label><input type="date" value={form.offers_due_date} onChange={set('offers_due_date')} className="input" /></div>
          <div><label className="label">Year built</label><input value={form.year_built} onChange={set('year_built')} className="input" inputMode="numeric" /></div>
          <div>
            <label className="label">Source</label>
            <select value={form.source} onChange={set('source')} className="input">
              {DEAL_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Listing broker</label>
            <select value={form.broker_id} onChange={set('broker_id')} className="input">
              <option value="">{form.new_broker_name || form.new_broker_email ? 'New broker (below)' : 'None'}</option>
              {brokers.map(b => <option key={b.id} value={b.id}>{contactLabel(b)}</option>)}
            </select>
          </div>
          {!form.broker_id && (
            <div className="col-span-2 grid grid-cols-3 gap-3">
              <div><label className="label">New broker name</label><input value={form.new_broker_name} onChange={set('new_broker_name')} className="input" /></div>
              <div><label className="label">Email</label><input value={form.new_broker_email} onChange={set('new_broker_email')} className="input" type="email" /></div>
              <div><label className="label">Firm</label><input value={form.new_broker_firm} onChange={set('new_broker_firm')} className="input" /></div>
            </div>
          )}
          <div className="col-span-2">
            <label className="label">Listing link</label>
            <input value={form.listing_url} onChange={set('listing_url')} className="input" type="url" placeholder="https://" />
          </div>
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea value={form.notes} onChange={set('notes')} className="input min-h-[60px] resize-y" placeholder="The broker's story, anything that stood out" />
          </div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Add to inbox'}</button>
        </div>
      </form>
    </Modal>
  )
}
