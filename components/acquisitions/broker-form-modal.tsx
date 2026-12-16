'use client'

// Create / edit a broker. Email is unique (case-insensitive) so the
// ingest route can match an incoming email to the right person.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Broker } from '@/lib/supabase/types'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { RELATIONSHIPS, type Relationship } from '@/lib/acquisitions/vocab'

export function BrokerFormModal({ broker, firms, markets, userId, onClose, onSaved }: {
  broker: Broker | null
  firms: string[]
  markets: string[]
  userId: string | null
  onClose: () => void
  onSaved: (broker: Broker) => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    full_name: broker?.full_name ?? '',
    firm: broker?.firm ?? '',
    title: broker?.title ?? '',
    email: broker?.email ?? '',
    phone: broker?.phone ?? '',
    markets: (broker?.markets ?? []).join(', '),
    relationship: (broker?.relationship ?? 'new') as Relationship,
    on_buyer_list: broker?.on_buyer_list ?? false,
    notes: broker?.notes ?? '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.full_name.trim()) return
    setSaving(true)
    const payload = {
      full_name: form.full_name.trim(),
      firm: form.firm.trim() || null,
      title: form.title.trim() || null,
      email: form.email.trim().toLowerCase() || null,
      phone: form.phone.trim() || null,
      markets: form.markets.split(',').map(m => m.trim()).filter(Boolean),
      relationship: form.relationship,
      on_buyer_list: form.on_buyer_list,
      notes: form.notes.trim() || null,
    }
    const res = broker
      ? await supabase.from('brokers').update(payload).eq('id', broker.id).select('*').single()
      : await supabase.from('brokers').insert({ ...payload, created_by: userId }).select('*').single()
    setSaving(false)
    if (res.error || !res.data) {
      const dup = res.error?.code === '23505'
      toast(dup ? 'A broker with that email already exists' : 'Could not save broker', { tone: 'error' })
      return
    }
    onSaved(res.data as Broker)
  }

  return (
    <Modal title={broker ? 'Edit broker' : 'New broker'} onClose={onClose} maxWidth="lg">
      <form onSubmit={submit} className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Name *</label>
            <input required autoFocus value={form.full_name} onChange={set('full_name')} className="input" />
          </div>
          <div>
            <label className="label">Firm</label>
            <input value={form.firm} onChange={set('firm')} className="input" list="acq-firms" />
            <datalist id="acq-firms">{firms.map(f => <option key={f} value={f} />)}</datalist>
          </div>
          <div>
            <label className="label">Email</label>
            <input value={form.email} onChange={set('email')} className="input" type="email" />
          </div>
          <div>
            <label className="label">Phone</label>
            <input value={form.phone} onChange={set('phone')} className="input" type="tel" />
          </div>
          <div>
            <label className="label">Title</label>
            <input value={form.title} onChange={set('title')} className="input" />
          </div>
          <div>
            <label className="label">Relationship</label>
            <select value={form.relationship} onChange={set('relationship')} className="input">
              {RELATIONSHIPS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
          <div className="col-span-2">
            <label className="label">Markets (comma separated)</label>
            <input value={form.markets} onChange={set('markets')} className="input" list="acq-broker-markets"
              placeholder={markets.slice(0, 3).join(', ')} />
            <datalist id="acq-broker-markets">{markets.map(m => <option key={m} value={m} />)}</datalist>
          </div>
          <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={form.on_buyer_list}
              onChange={e => setForm(f => ({ ...f, on_buyer_list: e.target.checked }))} />
            C2 is on this broker&apos;s buyer list
          </label>
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea value={form.notes} onChange={set('notes')} className="input min-h-[60px] resize-none" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving…' : broker ? 'Save' : 'Add broker'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
