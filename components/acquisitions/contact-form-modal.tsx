'use client'

// Add a CRM contact: a broker, investor, equity partner, lender… or
// several at once (a broker who also invests). Email is unique
// (case-insensitive) so the intake route can match an incoming email.
// Typing an organization that doesn't exist yet adds it.

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { CrmContact } from '@/lib/supabase/types'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { CONTACT_TYPES, RELATIONSHIPS, type ContactType, type Relationship } from '@/lib/acquisitions/vocab'
import { ensureOrganization, orgKindFor } from '@/lib/acquisitions/contacts'
import { cn } from '@/lib/utils'

export function ContactFormModal({ organizations, markets, userId, defaultTypes = [], defaultOrganization = '', onClose, onSaved }: {
  organizations: string[]
  markets: string[]
  userId: string | null
  defaultTypes?: ContactType[]
  defaultOrganization?: string
  onClose: () => void
  onSaved: (contact: CrmContact) => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [types, setTypes] = useState<ContactType[]>(defaultTypes)
  const [form, setForm] = useState({
    full_name: '',
    organization: defaultOrganization,
    title: '',
    email: '',
    phone: '',
    markets: '',
    relationship: 'new' as Relationship,
    on_buyer_list: false,
    notes: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)
  const toggle = (t: ContactType) => setTypes(ts => (ts.includes(t) ? ts.filter(x => x !== t) : [...ts, t]))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.full_name.trim()) return
    setSaving(true)
    try {
      const organization_id = await ensureOrganization(supabase, form.organization, orgKindFor(types))
      const { data, error } = await supabase.from('crm_contacts').insert({
        full_name: form.full_name.trim(),
        organization_id,
        title: form.title.trim() || null,
        email: form.email.trim().toLowerCase() || null,
        phone: form.phone.trim() || null,
        types,
        markets: form.markets.split(',').map(m => m.trim()).filter(Boolean),
        relationship: form.relationship,
        on_buyer_list: types.includes('broker') && form.on_buyer_list,
        notes: form.notes.trim() || null,
        created_by: userId,
      }).select('*').single()
      if (error || !data) {
        toast(error?.code === '23505' ? 'A contact with that email already exists' : 'Could not save contact', { tone: 'error' })
        return
      }
      onSaved(data as CrmContact)
    } catch {
      toast('Could not save the organization', { tone: 'error' })
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal title="New contact" onClose={onClose} maxWidth="lg">
      <form onSubmit={submit} className="p-6 space-y-4">
        <div>
          <label className="label">Who they are</label>
          <div className="flex flex-wrap gap-1.5">
            {CONTACT_TYPES.map(t => (
              <button key={t.value} type="button" onClick={() => toggle(t.value)}
                className={cn('badge cursor-pointer', types.includes(t.value) ? 'border-blue-300 text-blue-700' : 'border-slate-200 text-slate-500')}>
                {t.label}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Name *</label>
            <input required autoFocus value={form.full_name} onChange={set('full_name')} className="input" />
          </div>
          <div>
            <label className="label">Organization</label>
            <input value={form.organization} onChange={set('organization')} className="input" list="crm-orgs"
              placeholder="Firm, fund or family office" />
            <datalist id="crm-orgs">{organizations.map(o => <option key={o} value={o} />)}</datalist>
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
            <input value={form.markets} onChange={set('markets')} className="input" list="crm-markets"
              placeholder={markets.slice(0, 3).join(', ')} />
            <datalist id="crm-markets">{markets.map(m => <option key={m} value={m} />)}</datalist>
          </div>
          {types.includes('broker') && (
            <label className="col-span-2 flex items-center gap-2 text-sm text-slate-700">
              <input type="checkbox" checked={form.on_buyer_list}
                onChange={e => setForm(f => ({ ...f, on_buyer_list: e.target.checked }))} />
              C2 is on this broker&apos;s buyer list
            </label>
          )}
          <div className="col-span-2">
            <label className="label">Notes</label>
            <textarea value={form.notes} onChange={set('notes')} className="input min-h-[60px] resize-none" />
          </div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Add contact'}</button>
        </div>
      </form>
    </Modal>
  )
}
