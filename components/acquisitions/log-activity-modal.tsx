'use client'

// Log an email, call, meeting, tour or note against a deal and/or a
// contact (broker, investor, lender…). The database trigger updates the
// contact's last contact and the deal's last activity, and writes an
// activity.logged event for automations.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { CrmActivity, Deal } from '@/lib/supabase/types'
import { contactLabel, type ContactLite } from '@/lib/acquisitions/contacts'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { ACTIVITY_KINDS, type ActivityKind } from '@/lib/acquisitions/vocab'

function nowLocalInput(): string {
  const d = new Date()
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset())
  return d.toISOString().slice(0, 16)
}

export function LogActivityModal({ deals, contacts, defaultDealId, defaultContactId, userId, onClose, onSaved }: {
  deals: Pick<Deal, 'id' | 'name'>[]
  contacts: ContactLite[]
  defaultDealId?: string | null
  defaultContactId?: string | null
  userId: string | null
  onClose: () => void
  onSaved: (activity: CrmActivity) => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    kind: 'call' as ActivityKind,
    direction: 'out' as '' | 'in' | 'out',
    occurred_at: nowLocalInput(),
    deal_id: defaultDealId ?? '',
    contact_id: defaultContactId ?? '',
    subject: '',
    body: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.deal_id && !form.contact_id) {
      toast('Pick a deal or a contact', { tone: 'error' })
      return
    }
    setSaving(true)
    const res = await supabase.from('crm_activities').insert({
      kind: form.kind,
      direction: form.kind === 'note' ? null : (form.direction || null),
      occurred_at: new Date(form.occurred_at).toISOString(),
      deal_id: form.deal_id || null,
      contact_id: form.contact_id || null,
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
    onSaved(res.data as CrmActivity)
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
            <label className="label">Contact</label>
            <select value={form.contact_id} onChange={set('contact_id')} className="input">
              <option value="">No contact</option>
              {contacts.map(c => <option key={c.id} value={c.id}>{contactLabel(c)}</option>)}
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
