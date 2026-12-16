'use client'

// Put a contact on a deal in a role: an equity partner or investor with
// their commitment, a lender, the seller, a second broker… Opened from a
// deal (pick the contact) or from a contact (pick the deal).

import { useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Deal } from '@/lib/supabase/types'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { COMMITMENT_STATUSES, DEAL_CONTACT_ROLES, defaultRoleFor, type DealContactRole } from '@/lib/acquisitions/vocab'
import { contactLabel, type ContactLite } from '@/lib/acquisitions/contacts'
import { parseMoney } from '@/lib/acquisitions/data'

const CAPITAL_ROLES: DealContactRole[] = ['equity_partner', 'investor', 'lender']

export function DealContactModal({ dealId, contactId, contactTypes, deals = [], contacts = [], userId, onClose, onSaved }: {
  /** Fixed deal (opened from a deal page) — else pick from `deals`. */
  dealId?: string
  /** Fixed contact (opened from a contact page) — else pick from `contacts`. */
  contactId?: string
  deals?: Pick<Deal, 'id' | 'name'>[]
  contacts?: ContactLite[]
  /** Types of the fixed contact, to preselect a role. */
  contactTypes?: readonly string[]
  userId: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const supabase = createClient()
  const [saving, setSaving] = useState(false)
  const [form, setForm] = useState({
    deal_id: dealId ?? '',
    contact_id: contactId ?? '',
    role: (contactTypes ? defaultRoleFor(contactTypes) : 'other') as DealContactRole,
    commitment: '',
    commitment_status: '',
    entity_name: '',
    follow_up_date: '',
    notes: '',
  })
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm(f => ({ ...f, [k]: e.target.value }) as typeof f)

  function pickContact(id: string) {
    const c = contacts.find(x => x.id === id)
    setForm(f => ({ ...f, contact_id: id, role: c ? defaultRoleFor(c.types) : f.role }))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!form.deal_id || !form.contact_id) { toast('Pick a deal and a contact', { tone: 'error' }); return }
    const commitment = parseMoney(form.commitment)
    if (form.commitment.trim() && commitment == null) { toast('Use a number for the commitment, like 250k', { tone: 'error' }); return }
    setSaving(true)
    const { error } = await supabase.from('deal_contacts').insert({
      deal_id: form.deal_id,
      contact_id: form.contact_id,
      role: form.role,
      commitment,
      commitment_status: (form.commitment_status || null) as 'interested' | 'soft_circled' | 'committed' | 'funded' | 'declined' | null,
      notes: form.notes.trim() || null,
      created_by: userId,
      // Sent only when filled, so adding a person still works before 0034.
      ...(form.entity_name.trim() ? { entity_name: form.entity_name.trim() } : {}),
      ...(form.follow_up_date ? { follow_up_date: form.follow_up_date } : {}),
    })
    setSaving(false)
    if (error) {
      toast(error.code === '23505' ? 'They are already on this deal in that role' : 'Could not add to deal', { tone: 'error' })
      return
    }
    onSaved()
  }

  const capital = CAPITAL_ROLES.includes(form.role)

  return (
    <Modal title={dealId ? 'Add a person to this deal' : 'Add to a deal'} onClose={onClose} maxWidth="md">
      <form onSubmit={submit} className="p-6 space-y-4">
        {!dealId && (
          <div>
            <label className="label">Deal</label>
            <select value={form.deal_id} onChange={set('deal_id')} className="input" autoFocus>
              <option value="">Pick a deal</option>
              {deals.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
        )}
        {!contactId && (
          <div>
            <label className="label">Contact</label>
            <select value={form.contact_id} onChange={e => pickContact(e.target.value)} className="input" autoFocus>
              <option value="">Pick a contact</option>
              {contacts.map(c => <option key={c.id} value={c.id}>{contactLabel(c)}</option>)}
            </select>
          </div>
        )}
        <div>
          <label className="label">Role on the deal</label>
          <select value={form.role} onChange={set('role')} className="input">
            {DEAL_CONTACT_ROLES.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        {capital && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">{form.role === 'lender' ? 'Loan amount' : 'Commitment'}</label>
              <input value={form.commitment} onChange={set('commitment')} className="input" placeholder="e.g. 250k" />
            </div>
            <div>
              <label className="label">Status</label>
              <select value={form.commitment_status} onChange={set('commitment_status')} className="input">
                <option value="">Not discussed</option>
                {COMMITMENT_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </div>
            {form.role !== 'lender' && (
              <>
                <div>
                  <label className="label">Investing entity</label>
                  <input value={form.entity_name} onChange={set('entity_name')} className="input" placeholder="e.g. Smith Family Trust" />
                </div>
                <div>
                  <label className="label">Follow up by</label>
                  <input type="date" value={form.follow_up_date} onChange={set('follow_up_date')} className="input" />
                </div>
              </>
            )}
          </div>
        )}
        <div>
          <label className="label">Note</label>
          <input value={form.notes} onChange={set('notes')} className="input" placeholder="e.g. Wants pref + 70/30 split" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Add'}</button>
        </div>
      </form>
    </Modal>
  )
}
