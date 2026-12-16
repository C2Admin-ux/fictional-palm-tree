'use client'

// The deal room (0034): the investment case, the documents on the deal
// (OM, rent roll, T12, LOI, PSA and the third-party reports) and the
// sale and rent comps behind pricing. Each section loads its own rows.
// Files go in the private c2-documents bucket under
// acquisitions/{dealId}/ and open through a short-lived signed URL.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealComp, DealDocument } from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { BUCKET, removeFiles, signedFileUrl } from '@/lib/storage'
import { parseIntOrNull, parseMoney } from '@/lib/acquisitions/data'
import { CORE_DOCS, DOC_STATUSES, DOC_TYPES, labelOf, type DocStatus, type DocType } from '@/lib/acquisitions/vocab'
import { Check, ExternalLink, FileText, Paperclip, Plus, Trash2 } from 'lucide-react'

type Patch = (fields: Partial<Deal>) => void | Promise<void>

// ── Investment case ──────────────────────────────────────────

export function InvestmentCaseSection({ deal, patch }: { deal: Deal; patch: Patch }) {
  return (
    <section className="card p-4 space-y-3">
      <h2 className="text-sm font-semibold text-slate-900">Investment case</h2>
      <Field label="Thesis">
        <InlineText value={deal.thesis} multiline placeholder="Why this deal, in two or three sentences"
          onSave={v => void patch({ thesis: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
      </Field>
      <Field label="Business plan">
        <InlineText value={deal.business_plan} multiline placeholder="Value-add scope, rent targets, management, timeline"
          onSave={v => void patch({ business_plan: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
      </Field>
      <Field label="Risks and mitigants">
        <InlineText value={deal.risks} multiline placeholder="What could go wrong and what we'd do about it"
          onSave={v => void patch({ risks: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
      </Field>
      <Field label="Hold (years)">
        <InlineText value={deal.hold_years?.toString()} placeholder="e.g. 5"
          onSave={v => void patch({ hold_years: parseIntOrNull(v) })} />
      </Field>
    </section>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs text-slate-500 mb-0.5">{label}</div>
      {children}
    </div>
  )
}

// ── Documents ────────────────────────────────────────────────

const STATUS_OPTIONS = DOC_STATUSES.map(s => ({ value: s.value, label: s.label }))

export function DocumentsSection({ dealId, userId }: { dealId: string; userId: string | null }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<DealDocument[] | null>(null)
  const [adding, setAdding] = useState<{ type: DocType; requested: boolean } | null>(null)

  const load = useCallback(async () => {
    const { data, error } = await supabase.from('deal_documents').select('*').eq('deal_id', dealId)
      .order('doc_type').order('created_at', { ascending: false })
    setRows(error ? null : (data ?? []) as DealDocument[])
  }, [supabase, dealId])
  useEffect(() => { void load() }, [load])

  async function open(d: DealDocument) {
    if (d.file_path) {
      // Open the tab first so the browser doesn't treat it as a pop-up.
      const w = window.open('', '_blank')
      const { url, error } = await signedFileUrl(supabase, d.file_path)
      if (!url) { w?.close(); toast(error ?? 'Could not open the file', { tone: 'error' }); return }
      if (w) w.location.href = url
      else window.location.href = url
    } else if (d.url && /^https?:\/\//.test(d.url)) {
      window.open(d.url, '_blank', 'noopener,noreferrer')
    }
  }
  async function setStatus(d: DealDocument, status: string) {
    const { error } = await supabase.from('deal_documents').update({ status: status as DocStatus }).eq('id', d.id)
    if (error) {
      toast(error.code === '23514' ? 'Attach a file or link before marking it received' : 'Could not update', { tone: 'error' })
      return
    }
    await load()
  }
  async function remove(d: DealDocument) {
    const { error } = await supabase.from('deal_documents').delete().eq('id', d.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    if (d.file_path) await removeFiles(supabase, [d.file_path])
    await load()
  }

  // A table that isn't there yet (0034 not applied) hides the section.
  if (rows === null) return null
  const have = (t: DocType) => rows.some(r => r.doc_type === t && r.status !== 'requested')
  const asked = (t: DocType) => rows.some(r => r.doc_type === t && r.status === 'requested')

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">Documents</h2>
        <div className="flex items-center gap-3">
          <button onClick={() => setAdding({ type: 'other', requested: true })} className="text-xs text-slate-500 hover:text-slate-800">Request</button>
          <button onClick={() => setAdding({ type: 'om', requested: false })} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Add</button>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5 mb-3">
        {CORE_DOCS.map(c => {
          const got = have(c.value)
          return (
            <button key={c.value} onClick={() => { if (!got) setAdding({ type: c.value, requested: false }) }}
              title={got ? 'Received' : asked(c.value) ? 'Requested, not received' : 'Not received. Click to add.'}
              className={cn('text-[11px] rounded-full border px-2 py-0.5 flex items-center gap-1',
                got ? 'border-green-200 text-green-700' : asked(c.value) ? 'border-amber-200 text-amber-700' : 'border-slate-200 text-slate-400 hover:text-slate-700')}>
              {got && <Check size={10} />}{c.short}
            </button>
          )
        })}
      </div>
      {rows.length === 0 ? <p className="text-sm text-slate-400">No documents yet. Add the OM, rent roll and T12 as they come in.</p> : (
        <ul className="divide-y divide-slate-50">
          {rows.map(d => (
            <li key={d.id} className="py-1.5 flex items-center gap-2 text-xs">
              <FileText size={12} className="text-slate-400 flex-shrink-0" />
              <div className="flex-1 min-w-0">
                {d.file_path || d.url ? (
                  <button onClick={() => void open(d)} className="font-medium text-slate-800 hover:text-blue-600 truncate text-left">
                    {d.title}{d.url && !d.file_path && <ExternalLink size={10} className="inline ml-1 text-slate-400" />}
                  </button>
                ) : <span className="font-medium text-slate-500">{d.title}</span>}
                <div className="text-slate-400">
                  {labelOf(DOC_TYPES, d.doc_type)}{d.as_of ? ` · as of ${formatDate(d.as_of)}` : ''}{d.notes ? ` · ${d.notes}` : ''}
                </div>
              </div>
              <InlineSelect value={d.status} options={STATUS_OPTIONS} onSave={v => void setStatus(d, v)} />
              <button onClick={() => { if (window.confirm(`Delete ${d.title}${d.file_path ? ' and its file' : ''}?`)) void remove(d) }}
                className="text-slate-300 hover:text-red-600" aria-label="Delete document"><Trash2 size={11} /></button>
            </li>
          ))}
        </ul>
      )}
      {adding && <DocumentModal dealId={dealId} userId={userId} initialType={adding.type} requested={adding.requested}
        onClose={() => setAdding(null)} onSaved={async () => { setAdding(null); await load() }} />}
    </section>
  )
}

function safeName(name: string): string {
  return name.normalize('NFKD').replace(/[^\w.\-]+/g, '_').replace(/_+/g, '_').slice(-120) || 'file'
}

function DocumentModal({ dealId, userId, initialType, requested, onClose, onSaved }: {
  dealId: string
  userId: string | null
  initialType: DocType
  requested: boolean
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const fileRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const [f, setF] = useState({ doc_type: initialType as DocType, title: '', url: '', as_of: '', notes: '' })
  const [file, setFile] = useState<File | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const title = f.title.trim() || file?.name || labelOf(DOC_TYPES, f.doc_type)
    const url = f.url.trim()
    if (url && !/^https?:\/\//.test(url)) { toast('Links start with https://', { tone: 'error' }); return }
    if (!requested && !file && !url) { toast('Attach a file or paste a link', { tone: 'error' }); return }
    setSaving(true)
    let path: string | null = null
    if (!requested && file) {
      path = `acquisitions/${dealId}/${crypto.randomUUID()}-${safeName(file.name)}`
      const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type || undefined })
      if (error) { setSaving(false); toast('Could not upload the file', { tone: 'error' }); return }
    }
    const { error } = await supabase.from('deal_documents').insert({
      deal_id: dealId, doc_type: f.doc_type, title,
      file_path: path, url: requested ? null : url || null,
      as_of: f.as_of || null, status: requested ? 'requested' : 'received',
      notes: f.notes.trim() || null, created_by: userId,
    })
    setSaving(false)
    if (error) {
      if (path) await removeFiles(supabase, [path])
      toast('Could not save the document', { tone: 'error' })
      return
    }
    await onSaved()
  }

  return (
    <Modal title={requested ? 'Request a document' : 'Add a document'} onClose={onClose} maxWidth="md">
      <form onSubmit={submit} className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Type</label>
            <select value={f.doc_type} onChange={e => setF(s => ({ ...s, doc_type: e.target.value as DocType }))} className="input">
              {DOC_TYPES.map(t => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </div>
          <div>
            <label className="label">As of</label>
            <input type="date" value={f.as_of} onChange={e => setF(s => ({ ...s, as_of: e.target.value }))} className="input" />
          </div>
        </div>
        <div>
          <label className="label">Title</label>
          <input value={f.title} onChange={e => setF(s => ({ ...s, title: e.target.value }))} className="input"
            placeholder={requested ? 'e.g. Utility bills, last 12 months' : 'Defaults to the file name'} />
        </div>
        {!requested && (
          <>
            <div>
              <label className="label">File</label>
              <input ref={fileRef} type="file" onChange={e => setFile(e.target.files?.[0] ?? null)} className="text-sm" />
            </div>
            <div>
              <label className="label">Or a link</label>
              <input value={f.url} onChange={e => setF(s => ({ ...s, url: e.target.value }))} className="input" placeholder="https:// (data room, Dropbox, broker site)" />
            </div>
          </>
        )}
        <div>
          <label className="label">Note</label>
          <input value={f.notes} onChange={e => setF(s => ({ ...s, notes: e.target.value }))} className="input" />
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving…' : requested ? 'Add request' : <><Paperclip size={14} />Save</>}
          </button>
        </div>
      </form>
    </Modal>
  )
}

// ── Comps ────────────────────────────────────────────────────

function avg(ns: (number | null)[]): number | null {
  const v = ns.filter((n): n is number => n != null && Number.isFinite(n))
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null
}
export function pricePerUnit(c: Pick<DealComp, 'sale_price' | 'units'>): number | null {
  return c.sale_price != null && c.units ? c.sale_price / c.units : null
}
export function compAverages(rows: DealComp[]) {
  const sales = rows.filter(r => r.kind === 'sale')
  const rents = rows.filter(r => r.kind === 'rent')
  return {
    sales, rents,
    ppu: avg(sales.map(pricePerUnit)),
    cap: avg(sales.map(s => s.cap_rate)),
    rent: avg(rents.map(r => r.avg_rent)),
  }
}

export function CompsSection({ deal, userId }: { deal: Deal; userId: string | null }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<DealComp[] | null>(null)
  const [subjectRent, setSubjectRent] = useState<number | null>(null)
  const [adding, setAdding] = useState<'sale' | 'rent' | null>(null)

  const load = useCallback(async () => {
    const [c, uw] = await Promise.all([
      supabase.from('deal_comps').select('*').eq('deal_id', deal.id).order('kind').order('created_at'),
      supabase.from('deal_underwritings').select('inputs').eq('deal_id', deal.id).eq('is_current', true).maybeSingle(),
    ])
    setRows(c.error ? null : (c.data ?? []) as DealComp[])
    const inputs = (uw.data?.inputs ?? null) as { avg_rent?: number | null } | null
    setSubjectRent(inputs?.avg_rent ?? null)
  }, [supabase, deal.id])
  useEffect(() => { void load() }, [load])

  async function remove(c: DealComp) {
    const { error } = await supabase.from('deal_comps').delete().eq('id', c.id)
    if (error) { toast('Could not delete', { tone: 'error' }); return }
    await load()
  }

  if (rows === null) return null
  const { sales, rents, ppu, cap, rent } = compAverages(rows)
  const subjectCap = deal.going_in_cap

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">Comps</h2>
        <div className="flex items-center gap-3">
          <button onClick={() => setAdding('sale')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Sale comp</button>
          <button onClick={() => setAdding('rent')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Rent comp</button>
        </div>
      </div>
      {rows.length === 0 ? <p className="text-sm text-slate-400">No comps yet. Add the sales and rent comps you&apos;d show IC.</p> : (
        <div className="space-y-4">
          {sales.length > 0 && (
            <div>
              <div className="text-xs text-slate-500 mb-1">
                Sales: avg {ppu != null ? `${formatCurrency(ppu)}/door` : '—'}{cap != null ? `, ${cap.toFixed(2)}% cap` : ''}
                {' '}vs this deal {deal.price_per_unit ? `${formatCurrency(deal.price_per_unit)}/door` : '—'}
                {subjectCap != null ? `, ${subjectCap.toFixed(2)}% cap` : ''}
              </div>
              <CompTable rows={sales} kind="sale" onRemove={c => void remove(c)} />
            </div>
          )}
          {rents.length > 0 && (
            <div>
              <div className="text-xs text-slate-500 mb-1">
                Rents: avg {rent != null ? `${formatCurrency(rent)}/mo` : '—'} vs this deal in place {subjectRent != null ? `${formatCurrency(subjectRent)}/mo` : '—'}
                {rent != null && subjectRent != null && subjectRent > 0 && (
                  <span className={cn('ml-1', rent >= subjectRent ? 'text-green-700' : 'text-amber-700')}>
                    ({rent >= subjectRent ? '+' : ''}{(((rent - subjectRent) / subjectRent) * 100).toFixed(1)}% gap)
                  </span>
                )}
              </div>
              <CompTable rows={rents} kind="rent" onRemove={c => void remove(c)} />
            </div>
          )}
        </div>
      )}
      {adding && <CompModal dealId={deal.id} kind={adding} userId={userId}
        onClose={() => setAdding(null)} onSaved={async () => { setAdding(null); await load() }} />}
    </section>
  )
}

export function CompTable({ rows, kind, onRemove }: { rows: DealComp[]; kind: 'sale' | 'rent'; onRemove?: (c: DealComp) => void }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs">
        <thead>
          <tr className="text-left text-slate-500 border-b border-slate-200">
            <th className="py-1 font-medium">Property</th>
            <th className="py-1 font-medium text-right">Units</th>
            <th className="py-1 font-medium text-right">Built</th>
            <th className="py-1 font-medium text-right">Miles</th>
            {kind === 'sale' ? (
              <>
                <th className="py-1 font-medium text-right">Sold</th>
                <th className="py-1 font-medium text-right">Price</th>
                <th className="py-1 font-medium text-right">Per door</th>
                <th className="py-1 font-medium text-right">Cap</th>
              </>
            ) : (
              <>
                <th className="py-1 font-medium text-right">Avg rent</th>
                <th className="py-1 font-medium text-right">Avg SF</th>
                <th className="py-1 font-medium text-right">$/SF</th>
                <th className="py-1 font-medium text-right">Occ.</th>
              </>
            )}
            {onRemove && <th />}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map(c => {
            const ppu = pricePerUnit(c)
            return (
              <tr key={c.id}>
                <td className="py-1">
                  <div className="font-medium text-slate-800">{c.name}</div>
                  {(c.address || c.source) && <div className="text-slate-400">{[c.address, c.source].filter(Boolean).join(' · ')}</div>}
                </td>
                <td className="py-1 text-right tabular-nums">{c.units ?? '—'}</td>
                <td className="py-1 text-right tabular-nums">{c.year_built ?? '—'}</td>
                <td className="py-1 text-right tabular-nums">{c.distance_mi ?? '—'}</td>
                {kind === 'sale' ? (
                  <>
                    <td className="py-1 text-right tabular-nums">{c.sale_date ? formatDate(c.sale_date) : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{c.sale_price != null ? formatCurrency(c.sale_price, true) : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{ppu != null ? formatCurrency(ppu) : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{c.cap_rate != null ? `${c.cap_rate}%` : '—'}</td>
                  </>
                ) : (
                  <>
                    <td className="py-1 text-right tabular-nums">{c.avg_rent != null ? formatCurrency(c.avg_rent) : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{c.avg_sf ?? '—'}</td>
                    <td className="py-1 text-right tabular-nums">{c.avg_rent != null && c.avg_sf ? `$${(c.avg_rent / c.avg_sf).toFixed(2)}` : '—'}</td>
                    <td className="py-1 text-right tabular-nums">{c.occupancy != null ? `${c.occupancy}%` : '—'}</td>
                  </>
                )}
                {onRemove && (
                  <td className="py-1 text-right">
                    <button onClick={() => { if (window.confirm(`Delete ${c.name}?`)) onRemove(c) }} className="text-slate-300 hover:text-red-600" aria-label="Delete comp"><Trash2 size={11} /></button>
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function num(v: string): number | null {
  const t = v.replace(/[%,$\s]/g, '')
  if (!t) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function CompModal({ dealId, kind, userId, onClose, onSaved }: {
  dealId: string
  kind: 'sale' | 'rent'
  userId: string | null
  onClose: () => void
  onSaved: () => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [saving, setSaving] = useState(false)
  const [f, setF] = useState({
    name: '', address: '', distance_mi: '', units: '', year_built: '',
    sale_date: '', sale_price: '', cap_rate: '', avg_rent: '', avg_sf: '', occupancy: '', source: '', notes: '',
  })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF(s => ({ ...s, [k]: e.target.value }))

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!f.name.trim()) { toast('Name the comp', { tone: 'error' }); return }
    setSaving(true)
    const { error } = await supabase.from('deal_comps').insert({
      deal_id: dealId, kind, name: f.name.trim(), address: f.address.trim() || null,
      distance_mi: num(f.distance_mi), units: parseIntOrNull(f.units), year_built: parseIntOrNull(f.year_built),
      sale_date: kind === 'sale' ? f.sale_date || null : null,
      sale_price: kind === 'sale' ? parseMoney(f.sale_price) : null,
      cap_rate: kind === 'sale' ? num(f.cap_rate) : null,
      avg_rent: kind === 'rent' ? num(f.avg_rent) : null,
      avg_sf: kind === 'rent' ? num(f.avg_sf) : null,
      occupancy: kind === 'rent' ? num(f.occupancy) : null,
      source: f.source.trim() || null, notes: f.notes.trim() || null, created_by: userId,
    })
    setSaving(false)
    if (error) { toast('Could not save the comp', { tone: 'error' }); return }
    await onSaved()
  }

  return (
    <Modal title={kind === 'sale' ? 'Add a sale comp' : 'Add a rent comp'} onClose={onClose} maxWidth="md">
      <form onSubmit={submit} className="p-6 space-y-3">
        <div className="grid grid-cols-2 gap-3">
          <div className="col-span-2"><label className="label">Property</label><input value={f.name} onChange={set('name')} className="input" autoFocus /></div>
          <div className="col-span-2"><label className="label">Address</label><input value={f.address} onChange={set('address')} className="input" /></div>
          <div><label className="label">Units</label><input value={f.units} onChange={set('units')} className="input" /></div>
          <div><label className="label">Year built</label><input value={f.year_built} onChange={set('year_built')} className="input" /></div>
          <div><label className="label">Miles away</label><input value={f.distance_mi} onChange={set('distance_mi')} className="input" /></div>
          {kind === 'sale' ? (
            <>
              <div><label className="label">Sale date</label><input type="date" value={f.sale_date} onChange={set('sale_date')} className="input" /></div>
              <div><label className="label">Sale price</label><input value={f.sale_price} onChange={set('sale_price')} className="input" placeholder="e.g. 4.2M" /></div>
              <div><label className="label">Cap rate %</label><input value={f.cap_rate} onChange={set('cap_rate')} className="input" placeholder="e.g. 6.4" /></div>
            </>
          ) : (
            <>
              <div><label className="label">Avg rent $/mo</label><input value={f.avg_rent} onChange={set('avg_rent')} className="input" /></div>
              <div><label className="label">Avg SF</label><input value={f.avg_sf} onChange={set('avg_sf')} className="input" /></div>
              <div><label className="label">Occupancy %</label><input value={f.occupancy} onChange={set('occupancy')} className="input" /></div>
            </>
          )}
          <div className="col-span-2"><label className="label">Source</label><input value={f.source} onChange={set('source')} className="input" placeholder="e.g. CoStar, broker, rent survey" /></div>
          <div className="col-span-2"><label className="label">Note</label><input value={f.notes} onChange={set('notes')} className="input" /></div>
        </div>
        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save'}</button>
        </div>
      </form>
    </Modal>
  )
}
