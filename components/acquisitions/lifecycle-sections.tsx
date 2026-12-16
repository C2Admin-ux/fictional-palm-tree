'use client'

// The later half of a deal's life on the deal page: key contract dates,
// investment committee decisions, lender quotes, the due-diligence and
// closing checklist, and the hand-off into Asset management once the
// deal closes. Each section loads its own rows and tells the page when
// something changed that the page shows elsewhere.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { differenceInCalendarDays, parseISO } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealChecklistItem, DealIcReview, DealLoanQuote, UserProfile } from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { InlineDate, InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { contactLabel, type ContactLite } from '@/lib/acquisitions/contacts'
import { parseIntOrNull, parseMoney } from '@/lib/acquisitions/data'
import { STANDARD_CHECKLIST, templateDueDate } from '@/lib/acquisitions/checklist'
import {
  CHECKLIST_CATEGORIES, IC_DECISIONS, KEY_DATES, LOAN_STATUSES, LOAN_TYPES, labelOf,
  type ChecklistCategory, type IcDecision, type KeyDateField, type LoanStatus, type LoanType,
} from '@/lib/acquisitions/vocab'
import { ArrowRightLeft, Building2, CheckCircle2, Circle, ListChecks, Plus, Trash2 } from 'lucide-react'

type Patch = (fields: Partial<Deal>) => void | Promise<void>

function daysLabel(iso: string | null): { text: string; tone: 'late' | 'soon' | 'ok' } | null {
  if (!iso) return null
  const d = differenceInCalendarDays(parseISO(iso), new Date())
  if (d < 0) return { text: `${-d} day${d === -1 ? '' : 's'} ago`, tone: 'late' }
  if (d === 0) return { text: 'today', tone: 'soon' }
  return { text: `in ${d} day${d === 1 ? '' : 's'}`, tone: d <= 7 ? 'soon' : 'ok' }
}

// ── Key dates ────────────────────────────────────────────────

export function KeyDatesSection({ deal, patch }: { deal: Deal; patch: Patch }) {
  const money = (v: string, cb: (n: number | null) => void) => {
    const n = parseMoney(v)
    if (v.trim() && n == null) { toast('Use a number, like 100k or 100,000', { tone: 'error' }); return }
    cb(n)
  }
  return (
    <section className="card p-4 space-y-2.5">
      <h2 className="text-sm font-semibold text-slate-900">Contract and key dates</h2>
      {KEY_DATES.map(k => {
        const v = deal[k.key as KeyDateField]
        const rel = deal.stage === 'closed' ? null : daysLabel(v)
        return (
          <div key={k.key} className="flex items-start gap-3">
            <span className="text-xs text-slate-500 w-28 flex-shrink-0 pt-0.5">{k.label}</span>
            <div className="flex-1 min-w-0 flex items-center gap-2 text-sm text-slate-800">
              <InlineDate value={v} emptyLabel="Not set" onSave={d => void patch({ [k.key]: d } as Partial<Deal>)} />
              {rel && <span className={cn('text-[11px]', rel.tone === 'late' ? 'text-red-500' : rel.tone === 'soon' ? 'text-amber-600' : 'text-slate-400')}>{rel.text}</span>}
            </div>
          </div>
        )
      })}
      <Row label="Earnest money">
        <InlineText value={deal.earnest_money != null ? formatCurrency(deal.earnest_money) : ''} placeholder="Not set"
          onSave={v => money(v, n => void patch({ earnest_money: n }))} />
      </Row>
      <Row label="Equity target">
        <InlineText value={deal.equity_target != null ? formatCurrency(deal.equity_target) : ''}
          placeholder={deal.equity_required != null ? `${formatCurrency(deal.equity_required)} (from underwriting)` : 'Not set'}
          onSave={v => money(v, n => void patch({ equity_target: n }))} />
      </Row>
      {deal.stage === 'closed' && (
        <Row label="Closed at">
          <InlineText value={deal.closed_price != null ? formatCurrency(deal.closed_price) : ''} placeholder="Final price"
            onSave={v => money(v, n => void patch({ closed_price: n }))} />
        </Row>
      )}
    </section>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xs text-slate-500 w-28 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0 text-sm text-slate-800">{children}</div>
    </div>
  )
}

// ── Equity raise progress ────────────────────────────────────

export function EquityProgress({ target, committed, softCircled }: { target: number | null; committed: number; softCircled: number }) {
  if (!target || target <= 0) return null
  const pctC = Math.min(100, (committed / target) * 100)
  const pctS = Math.min(100 - pctC, (softCircled / target) * 100)
  return (
    <div className="mb-3">
      <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
        <span>Equity raise</span>
        <span className="tabular-nums">
          <span className="font-medium text-slate-800">{formatCurrency(committed, true)}</span> committed of {formatCurrency(target, true)}
          {committed < target && <> · {formatCurrency(target - committed, true)} to go</>}
        </span>
      </div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden flex">
        <div className="bg-green-500" style={{ width: `${pctC}%` }} />
        <div className="bg-green-200" style={{ width: `${pctS}%` }} />
      </div>
    </div>
  )
}

// ── Investment committee ─────────────────────────────────────

export function IcSection({ dealId, userId, stage }: { dealId: string; userId: string | null; stage: Deal['stage'] }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<DealIcReview[] | null>(null)
  const [adding, setAdding] = useState(false)
  const [f, setF] = useState({ review_date: new Date().toISOString().slice(0, 10), decision: 'approved' as IcDecision, max_price: '', conditions: '', memo_url: '' })

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('deal_ic_reviews').select('*').eq('deal_id', dealId).order('review_date', { ascending: false })
    setRows(error ? null : (data ?? []) as DealIcReview[])
  }, [supabase, dealId])
  useEffect(() => { void load() }, [load])

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const { error } = await supabase.from('deal_ic_reviews').insert({
      deal_id: dealId, review_date: f.review_date, decision: f.decision,
      max_price: parseMoney(f.max_price), conditions: f.conditions.trim() || null,
      memo_url: f.memo_url.trim() || null, created_by: userId,
    })
    if (error) { toast('Could not save the decision', { tone: 'error' }); return }
    setAdding(false)
    setF(s => ({ ...s, max_price: '', conditions: '', memo_url: '' }))
    await load()
  }
  async function remove(r: DealIcReview) {
    const { error } = await supabase.from('deal_ic_reviews').delete().eq('id', r.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await load()
  }

  if (rows === null) return null
  const latest = rows[0]
  // A soft nudge, not a gate: offers and contracts can still move without IC.
  const needsIc = (stage === 'offer' || stage === 'under_contract') && (!latest || latest.decision === 'revise' || latest.decision === 'declined')

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">Investment committee</h2>
        {!adding && <button onClick={() => setAdding(true)} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Record decision</button>}
      </div>
      {needsIc && (
        <p className="text-xs text-amber-700 bg-amber-50 rounded-md px-2.5 py-1.5 mb-2">
          This deal is at {stage === 'offer' ? 'offer' : 'contract'} without an IC approval on record.
        </p>
      )}
      {rows.length === 0 && !adding && <p className="text-sm text-slate-400">No IC review yet.</p>}
      <ul className="space-y-1.5">
        {rows.map(r => (
          <li key={r.id} className="text-xs text-slate-600 flex items-start gap-2">
            <span className="text-slate-400 w-20 flex-shrink-0">{formatDate(r.review_date)}</span>
            <div className="flex-1 min-w-0">
              <span className={cn('font-medium', r.decision === 'declined' ? 'text-red-600' : r.decision === 'revise' ? 'text-amber-600' : 'text-green-700')}>
                {labelOf(IC_DECISIONS, r.decision)}
              </span>
              {r.max_price != null && <> · up to {formatCurrency(r.max_price)}</>}
              {r.conditions && <div className="text-slate-500">{r.conditions}</div>}
              {r.memo_url && /^https?:\/\//.test(r.memo_url) && (
                <a href={r.memo_url} target="_blank" rel="noopener noreferrer" className="text-blue-600 hover:underline">IC memo</a>
              )}
            </div>
            <button onClick={() => { if (window.confirm('Delete this IC record?')) void remove(r) }} className="text-slate-300 hover:text-red-600" aria-label="Delete"><Trash2 size={11} /></button>
          </li>
        ))}
      </ul>
      {adding && (
        <form onSubmit={add} className="grid grid-cols-2 gap-2 mt-3">
          <input type="date" value={f.review_date} onChange={e => setF(s => ({ ...s, review_date: e.target.value }))} className="input-sm" />
          <select value={f.decision} onChange={e => setF(s => ({ ...s, decision: e.target.value as IcDecision }))} className="input-sm">
            {IC_DECISIONS.map(d => <option key={d.value} value={d.value}>{d.label}</option>)}
          </select>
          <input value={f.max_price} onChange={e => setF(s => ({ ...s, max_price: e.target.value }))} className="input-sm" placeholder="Approved up to (price)" />
          <input value={f.memo_url} onChange={e => setF(s => ({ ...s, memo_url: e.target.value }))} className="input-sm" placeholder="Link to IC memo" />
          <input value={f.conditions} onChange={e => setF(s => ({ ...s, conditions: e.target.value }))} className="input-sm col-span-2" placeholder="Conditions (e.g. clean PCA, rate under 6.5%)" />
          <div className="col-span-2 flex gap-2">
            <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Save</button>
            <button type="button" onClick={() => setAdding(false)} className="btn-ghost text-xs">Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}

// ── Lender quotes ────────────────────────────────────────────

type QuoteRow = DealLoanQuote & { crm_contacts: { id: string; full_name: string; crm_organizations: { name: string } | null } | null }

export function LoanQuotesSection({ dealId, contacts, userId }: { dealId: string; contacts: ContactLite[]; userId: string | null }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<QuoteRow[] | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('deal_loan_quotes')
      .select('*, crm_contacts(id, full_name, crm_organizations(name))').eq('deal_id', dealId).order('quoted_on', { ascending: false })
    setRows(error ? null : (data ?? []) as unknown as QuoteRow[])
  }, [supabase, dealId])
  useEffect(() => { void load() }, [load])

  async function setStatus(q: QuoteRow, status: string) {
    const { error } = await supabase.from('deal_loan_quotes').update({ status: status as LoanStatus }).eq('id', q.id)
    if (error) { toast('Could not update', { tone: 'error' }); return }
    await load()
  }
  async function remove(q: QuoteRow) {
    const { error } = await supabase.from('deal_loan_quotes').delete().eq('id', q.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await load()
  }

  if (rows === null) return null
  const lenders = contacts.filter(c => c.types.includes('lender'))
  const fmtPct = (n: number | null) => (n == null ? '—' : `${n}%`)

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">Debt quotes</h2>
        <button onClick={() => setAdding(true)} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Add quote</button>
      </div>
      {rows.length === 0 ? <p className="text-sm text-slate-400">No lender quotes yet.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-100">
                <th className="py-1.5 font-medium">Lender</th>
                <th className="py-1.5 font-medium text-right">Amount</th>
                <th className="py-1.5 font-medium text-right">LTV</th>
                <th className="py-1.5 font-medium text-right">Rate</th>
                <th className="py-1.5 font-medium text-right">IO / amort / term</th>
                <th className="py-1.5 font-medium text-right">Fees</th>
                <th className="py-1.5 font-medium pl-3">Status</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-50">
              {rows.map(q => (
                <tr key={q.id} className={cn(q.status === 'selected' && 'bg-green-50/50', q.status === 'declined' && 'text-slate-400')}>
                  <td className="py-1.5">
                    {q.crm_contacts
                      ? <Link href={`/acquisitions/contacts/${q.crm_contacts.id}`} className="font-medium text-slate-800 hover:text-blue-600">{contactLabel(q.crm_contacts)}</Link>
                      : <span className="font-medium text-slate-800">{q.lender_name}</span>}
                    <div className="text-slate-400">{labelOf(LOAN_TYPES, q.loan_type)}{q.rate_type ? `, ${q.rate_type}` : ''}{q.recourse ? `, ${q.recourse}` : ''}</div>
                  </td>
                  <td className="py-1.5 text-right tabular-nums">{q.loan_amount != null ? formatCurrency(q.loan_amount, true) : '—'}</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtPct(q.ltv_pct)}</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtPct(q.rate_pct)}</td>
                  <td className="py-1.5 text-right tabular-nums">{q.io_months ?? 0} mo / {q.amort_years ?? '—'} yr / {q.term_years ?? '—'} yr</td>
                  <td className="py-1.5 text-right tabular-nums">{fmtPct(q.fees_pct)}</td>
                  <td className="py-1.5 pl-3">
                    <InlineSelect value={q.status} options={LOAN_STATUSES.map(s => ({ value: s.value, label: s.label }))} onSave={v => void setStatus(q, v)} />
                  </td>
                  <td className="py-1.5 text-right">
                    <button onClick={() => { if (window.confirm('Delete this quote?')) void remove(q) }} className="text-slate-300 hover:text-red-600" aria-label="Delete quote"><Trash2 size={11} /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {adding && <LoanQuoteModal dealId={dealId} lenders={lenders} userId={userId}
        onClose={() => setAdding(false)} onSaved={async () => { setAdding(false); await load() }} />}
    </section>
  )
}

function LoanQuoteModal({ dealId, lenders, userId, onClose, onSaved }: {
  dealId: string
  lenders: ContactLite[]
  userId: string | null
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [f, setF] = useState({
    lender_contact_id: lenders[0]?.id ?? '', lender_name: '', loan_type: 'agency' as LoanType,
    loan_amount: '', ltv_pct: '', rate_pct: '', rate_type: 'fixed', io_months: '', amort_years: '30', term_years: '',
    dscr_min: '', fees_pct: '', prepay: '', recourse: '', status: 'indicative' as LoanStatus, notes: '',
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF(s => ({ ...s, [k]: e.target.value }))
  const dec = (v: string) => { const n = Number(v.replace(/[%,\s]/g, '')); return v.trim() && Number.isFinite(n) ? n : null }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!f.lender_contact_id && !f.lender_name.trim()) { toast('Pick a lender or type a name', { tone: 'error' }); return }
    const { error } = await supabase.from('deal_loan_quotes').insert({
      deal_id: dealId,
      lender_contact_id: f.lender_contact_id || null,
      lender_name: f.lender_contact_id ? null : f.lender_name.trim(),
      loan_type: f.loan_type, loan_amount: parseMoney(f.loan_amount),
      ltv_pct: dec(f.ltv_pct), rate_pct: dec(f.rate_pct), rate_type: f.rate_type as DealLoanQuote['rate_type'],
      io_months: parseIntOrNull(f.io_months), amort_years: parseIntOrNull(f.amort_years), term_years: parseIntOrNull(f.term_years),
      dscr_min: dec(f.dscr_min), fees_pct: dec(f.fees_pct),
      prepay: f.prepay.trim() || null, recourse: f.recourse.trim() || null,
      status: f.status, notes: f.notes.trim() || null, created_by: userId,
    })
    if (error) { toast('Could not save the quote', { tone: 'error' }); return }
    await onSaved()
  }

  return (
    <Modal title="Add a lender quote" onClose={onClose} maxWidth="xl">
      <form onSubmit={save} className="p-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2 sm:col-span-1">
            <label className="label">Lender</label>
            <select value={f.lender_contact_id} onChange={set('lender_contact_id')} className="input">
              <option value="">Not in contacts</option>
              {lenders.map(l => <option key={l.id} value={l.id}>{contactLabel(l)}</option>)}
            </select>
          </div>
          {!f.lender_contact_id && (
            <div className="col-span-2 sm:col-span-1"><label className="label">Lender name</label><input value={f.lender_name} onChange={set('lender_name')} className="input" /></div>
          )}
          <div>
            <label className="label">Loan type</label>
            <select value={f.loan_type} onChange={set('loan_type')} className="input">
              {LOAN_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Status</label>
            <select value={f.status} onChange={set('status')} className="input">
              {LOAN_STATUSES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div><label className="label">Loan amount</label><input value={f.loan_amount} onChange={set('loan_amount')} className="input" placeholder="e.g. 2.5M" /></div>
          <div><label className="label">LTV (%)</label><input value={f.ltv_pct} onChange={set('ltv_pct')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Rate (%)</label><input value={f.rate_pct} onChange={set('rate_pct')} className="input" inputMode="decimal" /></div>
          <div>
            <label className="label">Rate type</label>
            <select value={f.rate_type} onChange={set('rate_type')} className="input">
              <option value="fixed">Fixed</option><option value="floating">Floating</option>
            </select>
          </div>
          <div><label className="label">Interest-only months</label><input value={f.io_months} onChange={set('io_months')} className="input" inputMode="numeric" /></div>
          <div><label className="label">Amortization (years)</label><input value={f.amort_years} onChange={set('amort_years')} className="input" inputMode="numeric" /></div>
          <div><label className="label">Term (years)</label><input value={f.term_years} onChange={set('term_years')} className="input" inputMode="numeric" /></div>
          <div><label className="label">Min DSCR</label><input value={f.dscr_min} onChange={set('dscr_min')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Fees (% of loan)</label><input value={f.fees_pct} onChange={set('fees_pct')} className="input" inputMode="decimal" /></div>
          <div><label className="label">Recourse</label><input value={f.recourse} onChange={set('recourse')} className="input" placeholder="e.g. non-recourse, bad-boy carve-outs" /></div>
          <div className="col-span-2"><label className="label">Prepayment</label><input value={f.prepay} onChange={set('prepay')} className="input" placeholder="e.g. yield maintenance, 5-4-3-2-1 step-down" /></div>
          <div className="col-span-2"><label className="label">Notes</label><input value={f.notes} onChange={set('notes')} className="input" /></div>
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" className="btn-primary">Save</button>
        </div>
      </form>
    </Modal>
  )
}

// ── Due diligence and closing checklist ──────────────────────

export function ChecklistSection({ deal, people, userId }: {
  deal: Deal
  people: Pick<UserProfile, 'id' | 'full_name'>[]
  userId: string | null
}) {
  const supabase = useMemo(() => createClient(), [])
  const [items, setItems] = useState<DealChecklistItem[] | null>(null)
  const [hideDone, setHideDone] = useState(false)
  const [adding, setAdding] = useState<ChecklistCategory | null>(null)
  const [newTitle, setNewTitle] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('deal_checklist_items').select('*').eq('deal_id', deal.id)
      .order('sort_order').order('created_at')
    setItems(error ? null : (data ?? []) as DealChecklistItem[])
  }, [supabase, deal.id])
  useEffect(() => { void load() }, [load])

  const dates = { psa_date: deal.psa_date, dd_end_date: deal.dd_end_date, hard_date: deal.hard_date, financing_deadline: deal.financing_deadline, closing_date: deal.closing_date }

  async function addStandard() {
    if (!items) return
    setBusy(true)
    const have = new Set(items.map(i => i.template_key).filter(Boolean))
    const rows = STANDARD_CHECKLIST.map((t, idx) => ({ t, idx })).filter(({ t }) => !have.has(t.key)).map(({ t, idx }) => ({
      deal_id: deal.id, category: t.category, title: t.title, template_key: t.key,
      due_date: templateDueDate(t, dates), sort_order: (idx + 1) * 10, created_by: userId,
    }))
    if (rows.length) {
      const { error } = await supabase.from('deal_checklist_items').insert(rows)
      if (error) { setBusy(false); toast('Could not add the checklist', { tone: 'error' }); return }
    }
    setBusy(false)
    toast(rows.length ? `Added ${rows.length} items` : 'The standard items are already here')
    await load()
  }

  // Key dates move during a contract (extensions, amendments). Re-date open
  // standard items from the current dates; done and custom items stay as they are.
  async function redate() {
    if (!items) return
    setBusy(true)
    let changed = 0
    for (const it of items) {
      if (it.done_at || !it.template_key) continue
      const t = STANDARD_CHECKLIST.find(x => x.key === it.template_key)
      if (!t) continue
      const due = templateDueDate(t, dates)
      if (due && due !== it.due_date) {
        const { error } = await supabase.from('deal_checklist_items').update({ due_date: due }).eq('id', it.id)
        if (!error) changed++
      }
    }
    setBusy(false)
    toast(changed ? `Moved ${changed} due date${changed === 1 ? '' : 's'}` : 'Due dates already match the key dates')
    await load()
  }

  async function update(it: DealChecklistItem, fields: Partial<DealChecklistItem>) {
    setItems(cur => cur?.map(x => (x.id === it.id ? { ...x, ...fields } : x)) ?? cur)
    const { error } = await supabase.from('deal_checklist_items').update(fields).eq('id', it.id)
    if (error) { toast('Could not save', { tone: 'error' }); await load() }
  }
  async function remove(it: DealChecklistItem) {
    const { error } = await supabase.from('deal_checklist_items').delete().eq('id', it.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await load()
  }
  async function addCustom(e: React.FormEvent) {
    e.preventDefault()
    if (!adding || !newTitle.trim()) return
    const maxSort = Math.max(0, ...(items ?? []).filter(i => i.category === adding).map(i => i.sort_order))
    const { error } = await supabase.from('deal_checklist_items').insert({
      deal_id: deal.id, category: adding, title: newTitle.trim(), sort_order: maxSort + 5, created_by: userId,
    })
    if (error) { toast('Could not add', { tone: 'error' }); return }
    setNewTitle('')
    setAdding(null)
    await load()
  }

  if (items === null) return null
  const done = items.filter(i => i.done_at).length
  const overdue = items.filter(i => !i.done_at && i.due_date && differenceInCalendarDays(parseISO(i.due_date), new Date()) < 0).length
  const ownerOptions = [{ value: '', label: 'No owner' }, ...people.map(p => ({ value: p.id, label: p.full_name ?? 'Unnamed user' }))]
  const relevant = deal.stage === 'under_contract' || deal.stage === 'closed' || deal.stage === 'offer'

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2 gap-2 flex-wrap">
        <h2 className="text-sm font-semibold text-slate-900 flex items-center gap-1.5"><ListChecks size={14} />Due diligence and closing</h2>
        <div className="flex items-center gap-3 text-xs">
          {items.length > 0 && (
            <>
              <span className="text-slate-500">{done} of {items.length} done{overdue > 0 && <span className="text-red-500"> · {overdue} overdue</span>}</span>
              <button onClick={() => setHideDone(h => !h)} className="text-slate-500 hover:text-slate-800">{hideDone ? 'Show done' : 'Hide done'}</button>
              <button onClick={() => void redate()} disabled={busy} className="text-slate-500 hover:text-slate-800">Re-date from key dates</button>
            </>
          )}
          {items.length < STANDARD_CHECKLIST.length && (
            <button onClick={() => void addStandard()} disabled={busy} className="text-blue-600 hover:underline">
              {items.some(i => i.template_key) ? 'Add missing standard items' : 'Add standard checklist'}
            </button>
          )}
        </div>
      </div>
      {items.length === 0 && (
        <p className="text-sm text-slate-400">
          {relevant
            ? `No checklist yet. The standard list has ${STANDARD_CHECKLIST.length} items, dated from the PSA, due diligence and closing dates once those are set.`
            : 'The checklist is for deals under contract. You can add it any time.'}
        </p>
      )}
      <div className="space-y-3">
        {CHECKLIST_CATEGORIES.map(cat => {
          const list = items.filter(i => i.category === cat.value && !(hideDone && i.done_at))
          const all = items.filter(i => i.category === cat.value)
          if (all.length === 0 && adding !== cat.value) return null
          return (
            <div key={cat.value}>
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-medium text-slate-500 uppercase tracking-wide">{cat.label}
                  <span className="normal-case tracking-normal text-slate-400"> · {all.filter(i => i.done_at).length}/{all.length}</span></h3>
                <button onClick={() => { setAdding(cat.value); setNewTitle('') }} className="text-slate-400 hover:text-blue-600" aria-label={`Add to ${cat.label}`}><Plus size={12} /></button>
              </div>
              <ul className="divide-y divide-slate-50">
                {list.map(it => {
                  const rel = it.done_at ? null : daysLabel(it.due_date)
                  return (
                    <li key={it.id} className="py-1.5 flex items-center gap-2 flex-wrap">
                      <button onClick={() => void update(it, { done_at: it.done_at ? null : new Date().toISOString() })}
                        className={cn(it.done_at ? 'text-green-600' : 'text-slate-300 hover:text-green-600')}
                        aria-label={it.done_at ? 'Mark not done' : 'Mark done'}>
                        {it.done_at ? <CheckCircle2 size={15} /> : <Circle size={15} />}
                      </button>
                      <div className={cn('flex-1 min-w-[12rem] text-sm', it.done_at ? 'text-slate-400 line-through' : 'text-slate-800')}>
                        <InlineText value={it.title} onSave={v => { if (v.trim()) void update(it, { title: v.trim() }) }} />
                      </div>
                      <InlineDate value={it.due_date} emptyLabel="No date" onSave={d => void update(it, { due_date: d })} />
                      {rel && rel.tone !== 'ok' && <span className={cn('text-[11px]', rel.tone === 'late' ? 'text-red-500' : 'text-amber-600')}>{rel.text}</span>}
                      <InlineSelect value={it.owner_id ?? ''} options={ownerOptions} onSave={v => void update(it, { owner_id: v || null })} />
                      <button onClick={() => { if (window.confirm(`Remove "${it.title}"?`)) void remove(it) }} className="text-slate-300 hover:text-red-600" aria-label="Remove item"><Trash2 size={11} /></button>
                    </li>
                  )
                })}
              </ul>
              {adding === cat.value && (
                <form onSubmit={addCustom} className="flex gap-2 mt-1">
                  <input value={newTitle} onChange={e => setNewTitle(e.target.value)} autoFocus className="input-sm" placeholder="New item" />
                  <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Add</button>
                  <button type="button" onClick={() => setAdding(null)} className="btn-ghost text-xs">Cancel</button>
                </form>
              )}
            </div>
          )
        })}
      </div>
      {items.length > 0 && !CHECKLIST_CATEGORIES.some(c => adding === c.value) && (
        <button onClick={() => setAdding('other')} className="mt-2 text-xs text-slate-500 hover:text-blue-600 flex items-center gap-1"><Plus size={12} />Add an item</button>
      )}
    </section>
  )
}

// ── Hand-off to Asset management ─────────────────────────────

export function HandoffBanner({ deal, onDone }: { deal: Deal; onDone: () => void | Promise<void> }) {
  const supabase = useMemo(() => createClient(), [])
  const [busy, setBusy] = useState(false)
  if (deal.stage !== 'closed') return null

  if (deal.property_id) {
    return (
      <div className="rounded-lg border border-green-200 bg-green-50 px-4 py-2.5 text-sm text-green-800 flex items-center gap-2 flex-wrap">
        <Building2 size={14} />Handed off to Asset management.
        <Link href={`/properties/${deal.property_id}`} className="font-medium underline">Open the property</Link>
      </div>
    )
  }

  async function handOff() {
    setBusy(true)
    const { data, error } = await supabase.rpc('acq_hand_off_deal', { p_deal_id: deal.id })
    setBusy(false)
    if (error || !data) { toast(error?.message || 'Could not hand off the deal', { tone: 'error' }); return }
    toast(`${deal.name} is now a property in Asset management`)
    await onDone()
  }

  return (
    <div className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900 flex items-center gap-3 flex-wrap">
      <span className="flex-1 min-w-[14rem]">This deal is closed. Hand it off to add it to Asset management as an active property, with its address, units and closing date.</span>
      <button disabled={busy}
        onClick={() => { if (window.confirm(`Add ${deal.name} to Asset management as an active property?`)) void handOff() }}
        className="btn-primary"><ArrowRightLeft size={14} />{busy ? 'Handing off…' : 'Hand off to Asset management'}</button>
    </div>
  )
}
