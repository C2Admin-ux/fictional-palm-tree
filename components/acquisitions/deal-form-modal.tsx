'use client'

// New deal. Only the name is required — listings arrive with half the
// facts missing (price is often unstated), and the deal page edits
// everything in place afterwards. The buy-box screen runs on save.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Deal, UserProfile } from '@/lib/supabase/types'
import { contactLabel, type ContactLite } from '@/lib/acquisitions/contacts'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { DEAL_SOURCES, DEAL_STAGES, type DealSource, type DealStage } from '@/lib/acquisitions/vocab'
import { loadBuyBoxes, parseIntOrNull, parseMoney, screenFields } from '@/lib/acquisitions/data'

export function DealFormModal({ brokers, people, userId, markets, defaultStage = 'new', defaultBrokerId, onClose, onSaved }: {
  /** Contacts offered as the listing broker. */
  brokers: ContactLite[]
  people: Pick<UserProfile, 'id' | 'full_name'>[]
  userId: string | null
  markets: string[]
  defaultStage?: DealStage
  defaultBrokerId?: string | null
  onClose: () => void
  onSaved: (deal: Deal) => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    name: '', address: '', city: '', state: '', market: '',
    units: '', asking_price: '', source: 'broker_listing' as DealSource,
    listing_url: '', broker_id: defaultBrokerId ?? '', owner_id: userId ?? '',
    stage: defaultStage, notes: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.name.trim()) return
    const price = parseMoney(form.asking_price)
    if (form.asking_price.trim() && price == null) {
      toast('Asking price should be a number, like 3.6M or 3,600,000', { tone: 'error' })
      return
    }
    setSaving(true)
    const facts = {
      units: parseIntOrNull(form.units),
      asking_price: price,
      city: form.city.trim() || null,
      state: form.state.trim().toUpperCase() || null,
      market: form.market.trim() || form.city.trim() || null,
      town_population: null,
    }
    const boxes = await loadBuyBoxes(supabase)
    const res = await supabase.from('deals').insert({
      name: form.name.trim(),
      address: form.address.trim() || null,
      ...facts,
      source: form.source,
      listing_url: form.listing_url.trim() || null,
      broker_id: form.broker_id || null,
      owner_id: form.owner_id || null,
      stage: form.stage,
      notes: form.notes.trim() || null,
      created_by: userId,
      ...screenFields(facts, boxes),
    }).select('*').single()
    setSaving(false)
    if (res.error || !res.data) {
      toast(`Could not save deal${res.error ? `: ${res.error.message}` : ''}`, { tone: 'error' })
      return
    }
    onSaved(res.data as Deal)
  }

  return (
    <Modal title="New deal" onClose={onClose} maxWidth="xl">
      <form onSubmit={submit} className="p-6 space-y-4">
        <div>
          <label className="label">Deal name *</label>
          <input required autoFocus value={form.name} onChange={set('name')} className="input"
            placeholder="e.g. Shilo Park, 2401 Grandview" />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2">
            <label className="label">Address</label>
            <input value={form.address} onChange={set('address')} className="input" />
          </div>
          <div>
            <label className="label">City</label>
            <input value={form.city} onChange={set('city')} className="input" />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">State</label>
              <input value={form.state} onChange={set('state')} className="input" maxLength={2} placeholder="CO" />
            </div>
            <div>
              <label className="label">Market</label>
              <input value={form.market} onChange={set('market')} className="input" list="acq-markets"
                placeholder="Same as city" />
              <datalist id="acq-markets">{markets.map(m => <option key={m} value={m} />)}</datalist>
            </div>
          </div>
          <div>
            <label className="label">Units</label>
            <input value={form.units} onChange={set('units')} className="input" inputMode="numeric" />
          </div>
          <div>
            <label className="label">Asking price</label>
            <input value={form.asking_price} onChange={set('asking_price')} className="input"
              placeholder="Blank if unpriced" />
          </div>
          <div>
            <label className="label">Source</label>
            <select value={form.source} onChange={set('source')} className="input">
              {DEAL_SOURCES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Stage</label>
            <select value={form.stage} onChange={set('stage')} className="input">
              {DEAL_STAGES.map(s => <option key={s.key} value={s.key}>{s.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Listing broker</label>
            <select value={form.broker_id} onChange={set('broker_id')} className="input">
              <option value="">None</option>
              {brokers.map(b => <option key={b.id} value={b.id}>{contactLabel(b)}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Owner</label>
            <select value={form.owner_id} onChange={set('owner_id')} className="input">
              <option value="">Unassigned</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.full_name ?? 'Unnamed user'}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <label className="label">Listing link</label>
            <input value={form.listing_url} onChange={set('listing_url')} className="input" type="url"
              placeholder="https://" />
          </div>
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea value={form.notes} onChange={set('notes')} className="input min-h-[60px] resize-none" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Add deal'}</button>
        </div>
      </form>
    </Modal>
  )
}
