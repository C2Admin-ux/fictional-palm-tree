'use client'

// Log a broker email, call, tour, note… against a deal and/or a broker.
// The database trigger updates the broker's last contact and the deal's
// last activity, and writes an activity.logged event for automations.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { AcqActivity, Broker, Deal } from '@/lib/supabase/types'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { ACTIVITY_KINDS, type ActivityKind } from '@/lib/acquisitions/vocab'

function nowLocalInput(): string {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export function LogActivityModal({ deals, brokers, defaultDealId, defaultBrokerId, userId, onClose, onSaved }: {
  deals: Pick<Deal, 'id' | 'name'>[]
  brokers: Pick<Broker, 'id' | 'full_name' | 'firm'>[]
  defaultDealId?: string | null
  defaultBrokerId?: string | null
  userId: string | null
  onClose: () => void
  onSaved: (activity: AcqActivity) => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    kind: 'call' as ActivityKind,
    direction: 'out' as '' | 'in' | 'out',
    occurred_at: nowLocalInput(),
    deal_id: defaultDealId ?? '',
    broker_id: defaultBrokerId ?? '',
    subject: '',
    body: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.deal_id && !form.broker_id) {
      toast('Pick a deal or a broker', { tone: 'error' })
      return
    }
    setSaving(true)
    const res = await supabase.from('acq_activities').insert({
      kind: form.kind,
      direction: form.kind === 'note' ? null : (form.direction || null),
      occurred_at: new Date(form.occurred_at).toISOString(),
      deal_id: form.deal_id || null,
      broker_id: form.broker_id || null,
      subject: form.subject.trim() || null,
      body: form.body.trim() || null,
      source: 'manual',
      created_by: userId,
    }).select('*').single()
    setSaving(false)
    if (res.error || !res.data) {
      toast('Could not log activity', { tone: 'error' })
      return
    }
    onSaved(res.data as AcqActivity)
  }

  return (
    <Modal title="Log activity" onClose={onClose} maxWidth="lg">
      <form onSubmit={submit} className="p-6 space-y-4">
        <div className="grid grid-cols-3 gap-3">
          <div>
            <label className="label">Type</label>
            <select value={form.kind} onChange={set('kind')} className="input">
              {ACTIVITY_KINDS.map(k => <option key={k.value} value={k.value}>{k.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Direction</label>
            <select value={form.direction} onChange={set('direction')} className="input" disabled={form.kind === 'note'}>
              <option value="out">We reached out</option>
              <option value="in">They reached out</option>
              <option value="">Not relevant</option>
            </select>
          </div>
          <div>
            <label className="label">When</label>
            <input type="datetime-local" value={form.occurred_at} onChange={set('occurred_at')} className="input" />
          </div>
          <div className="col-span-3 sm:col-span-1 sm:col-start-1 sm:col-end-2">
            <label className="label">Deal</label>
            <select value={form.deal_id} onChange={set('deal_id')} className="input">
              <option value="">No deal</option>
              {deals.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          <div className="col-span-3 sm:col-span-2">
            <label className="label">Broker</label>
            <select value={form.broker_id} onChange={set('broker_id')} className="input">
              <option value="">No broker</option>
              {brokers.map(b => <option key={b.id} value={b.id}>{b.full_name}{b.firm ? ` (${b.firm})` : ''}</option>)}
            </select>
          </div>
        </div>
        <div>
          <label className="label">Subject</label>
          <input value={form.subject} onChange={set('subject')} className="input" autoFocus
            placeholder="e.g. Asked for T12 and rent roll" />
        </div>
        <div>
          <label className="label">Notes</label>
          <textarea value={form.body} onChange={set('body')} className="input min-h-[90px] resize-y"
            placeholder="What was said, what was promised, what's next" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Log it'}</button>
        </div>
      </form>
    </Modal>
  )
}
