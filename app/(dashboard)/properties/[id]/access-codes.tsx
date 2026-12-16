'use client'

// Access codes card (Nick, 2026-12-16): gate, door, lockbox and similar
// codes for one property, partners only.
//
// Security model (migration 0032):
//   * The page renders this card only for partners, and the database
//     returns no rows to anyone else.
//   * Codes live encrypted in Supabase Vault. The list query never
//     carries them; a code reaches the browser only through
//     reveal_property_code, which logs every call. The browser talks to
//     Supabase directly, so codes never pass through Next.js server code
//     or its logs.
//   * A revealed code sits in component state for 30 seconds, then is
//     dropped. Never log, cache, export or persist it anywhere.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { format, parseISO, differenceInCalendarDays } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import { cn, formatDate } from '@/lib/utils'
import { Modal } from '@/components/ui/modal'
import { toast } from '@/components/ui/toast'
import { Copy, Eye, EyeOff, KeyRound, Pencil, Plus, Trash2, History } from 'lucide-react'

export const CODE_TYPES = [
  ['gate', 'Gate'],
  ['building_entry', 'Building entry'],
  ['unit_door', 'Unit door'],
  ['lockbox', 'Lockbox'],
  ['padlock', 'Padlock'],
  ['mailroom', 'Mailroom'],
  ['laundry', 'Laundry'],
  ['alarm', 'Alarm'],
  ['wifi', 'Wi-Fi'],
  ['other', 'Other'],
] as const
type CodeType = typeof CODE_TYPES[number][0]
const TYPE_LABEL: Record<string, string> = Object.fromEntries(CODE_TYPES)

const REVEAL_MS = 30_000
const STALE_DAYS = 365

type CodeRow = {
  id: string
  code_type: CodeType
  location: string
  notes: string | null
  code_changed_on: string | null
  updated_at: string
  updated_by: string | null
}
type LogRow = { id: number; code_label: string; action: string; actor: string | null; at: string }

const ACTION_VERB: Record<string, string> = {
  reveal: 'viewed',
  add: 'added',
  change_code: 'changed the code for',
  edit: 'edited',
  delete: 'deleted',
}

export function AccessCodesCard({ propertyId }: { propertyId: string }) {
  const supabase = useMemo(() => createClient(), [])
  const [codes, setCodes] = useState<CodeRow[] | null>(null)
  const [log, setLog] = useState<LogRow[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [revealed, setRevealed] = useState<Record<string, string>>({})
  const [editing, setEditing] = useState<CodeRow | 'new' | null>(null)
  const [showLog, setShowLog] = useState(false)
  const timers = useRef<Record<string, ReturnType<typeof setTimeout>>>({})

  const load = useCallback(async () => {
    const [{ data: rows, error }, { data: logRows }, { data: people }] = await Promise.all([
      supabase.from('property_codes')
        .select('id, code_type, location, notes, code_changed_on, updated_at, updated_by')
        .eq('property_id', propertyId)
        .order('code_type').order('location'),
      supabase.from('property_code_access_log')
        .select('id, code_label, action, actor, at')
        .eq('property_id', propertyId)
        .order('at', { ascending: false })
        .limit(20),
      supabase.from('user_profiles').select('id, full_name'),
    ])
    if (error) { toast('Could not load access codes', { tone: 'error' }); setCodes([]); return }
    setCodes((rows ?? []) as CodeRow[])
    setLog((logRows ?? []) as LogRow[])
    setNames(Object.fromEntries(((people ?? []) as { id: string; full_name: string | null }[])
      .map(p => [p.id, p.full_name || 'Someone'])))
  }, [supabase, propertyId])

  useEffect(() => { void load() }, [load])

  // Drop every revealed code when the card goes away.
  useEffect(() => () => {
    Object.values(timers.current).forEach(clearTimeout)
    timers.current = {}
  }, [])

  function hide(id: string) {
    clearTimeout(timers.current[id])
    delete timers.current[id]
    setRevealed(r => { const n = { ...r }; delete n[id]; return n })
  }

  async function fetchCode(id: string): Promise<string | null> {
    if (revealed[id]) return revealed[id]
    const { data, error } = await supabase.rpc('reveal_property_code', { p_id: id })
    if (error || typeof data !== 'string') {
      toast(error?.message ?? 'Could not reveal the code', { tone: 'error' })
      return null
    }
    setRevealed(r => ({ ...r, [id]: data }))
    clearTimeout(timers.current[id])
    timers.current[id] = setTimeout(() => hide(id), REVEAL_MS)
    void load()
    return data
  }

  async function copy(id: string) {
    const code = await fetchCode(id)
    if (!code) return
    try {
      await navigator.clipboard.writeText(code)
      toast('Code copied')
    } catch {
      toast('Copy failed: your browser blocked the clipboard', { tone: 'error' })
    }
  }

  return (
    <div className="card p-4">
      <div className="flex items-center justify-between mb-3">
        <h3 className="text-sm font-semibold text-slate-700 flex items-center gap-1.5">
          <KeyRound size={14} className="text-slate-400" />Access codes{codes ? ` (${codes.length})` : ''}
        </h3>
        <button onClick={() => setEditing('new')} className="text-xs text-blue-600 hover:underline flex items-center gap-1">
          <Plus size={12} />Add
        </button>
      </div>

      {codes === null
        ? <p className="text-xs text-slate-400">Loading…</p>
        : codes.length === 0
          ? <p className="text-xs text-slate-400 italic">No codes on file</p>
          : (
            <div className="divide-y divide-slate-100">
              {codes.map(c => {
                const shown = revealed[c.id]
                const age = c.code_changed_on ? differenceInCalendarDays(new Date(), parseISO(c.code_changed_on)) : null
                const stale = age != null && age > STALE_DAYS
                return (
                  <div key={c.id} className="py-2 first:pt-0 last:pb-0">
                    <div className="flex items-center gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="text-sm text-slate-800 truncate">{c.location}</div>
                        <div className="text-xs text-slate-400">{TYPE_LABEL[c.code_type] ?? c.code_type}</div>
                      </div>
                      <span className={cn('font-mono text-sm px-2 py-0.5 rounded border',
                        shown ? 'text-slate-900 border-slate-300' : 'text-slate-400 border-slate-200 tracking-widest')}>
                        {shown ?? '••••••'}
                      </span>
                      <button onClick={() => shown ? hide(c.id) : void fetchCode(c.id)}
                        title={shown ? 'Hide' : 'Reveal for 30 seconds'} className="p-1 text-slate-400 hover:text-slate-700">
                        {shown ? <EyeOff size={14} /> : <Eye size={14} />}
                      </button>
                      <button onClick={() => void copy(c.id)} title="Copy" className="p-1 text-slate-400 hover:text-slate-700">
                        <Copy size={14} />
                      </button>
                      <button onClick={() => setEditing(c)} title="Edit" className="p-1 text-slate-400 hover:text-slate-700">
                        <Pencil size={14} />
                      </button>
                    </div>
                    <div className="mt-0.5 text-xs text-slate-400">
                      <span className={cn(stale && 'text-amber-600')}>
                        {c.code_changed_on ? `Changed ${formatDate(c.code_changed_on)}` : 'Change date unknown'}
                        {stale ? ' · over a year old' : ''}
                      </span>
                      {c.notes && <div className="text-slate-500 whitespace-pre-wrap">{c.notes}</div>}
                    </div>
                  </div>
                )
              })}
            </div>
          )}

      {log.length > 0 && (
        <div className="mt-3 pt-3 border-t border-slate-100">
          <button onClick={() => setShowLog(s => !s)} className="text-xs text-slate-500 hover:text-slate-700 flex items-center gap-1">
            <History size={12} />{showLog ? 'Hide access log' : 'Access log'}
          </button>
          {showLog && (
            <ul className="mt-2 space-y-1 text-xs text-slate-500">
              {log.map(l => (
                <li key={l.id}>
                  <span className="text-slate-700">{l.actor ? names[l.actor] ?? 'Someone' : 'System'}</span>
                  {' '}{ACTION_VERB[l.action] ?? l.action} {l.code_label}
                  <span className="text-slate-400"> · {format(parseISO(l.at), 'MMM d, h:mm a')}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {editing && (
        <CodeModal
          propertyId={propertyId}
          row={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
          onSaved={(id) => { if (id) hide(id); setEditing(null); void load() }}
        />
      )}
    </div>
  )
}

function CodeModal({ propertyId, row, onClose, onSaved }: {
  propertyId: string
  row: CodeRow | null
  onClose: () => void
  onSaved: (id: string | null) => void
}) {
  const supabase = createClient()
  const [form, setForm] = useState({
    code_type: (row?.code_type ?? 'building_entry') as CodeType,
    location: row?.location ?? '',
    notes: row?.notes ?? '',
    code_changed_on: row?.code_changed_on ?? '',
  })
  const [code, setCode] = useState('')
  const [showCode, setShowCode] = useState(false)
  const [saving, setSaving] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  async function save() {
    if (!form.location.trim()) { toast('Add where the code is used', { tone: 'error' }); return }
    if (!row && !code.trim()) { toast('Enter the code', { tone: 'error' }); return }
    setSaving(true)
    const { error } = row
      ? await supabase.rpc('update_property_code', {
          p_id: row.id,
          p_code_type: form.code_type,
          p_location: form.location,
          p_notes: form.notes,
          p_code_changed_on: form.code_changed_on || null,
          p_new_code: code.trim() || null,
        })
      : await supabase.rpc('add_property_code', {
          p_property_id: propertyId,
          p_code_type: form.code_type,
          p_location: form.location,
          p_code: code,
          p_notes: form.notes || null,
          p_code_changed_on: form.code_changed_on || null,
        })
    setCode('')
    setSaving(false)
    if (error) { toast(error.message, { tone: 'error' }); return }
    toast(row ? 'Code updated' : 'Code added')
    onSaved(row?.id ?? null)
  }

  async function remove() {
    if (!row) return
    setSaving(true)
    const { error } = await supabase.rpc('delete_property_code', { p_id: row.id })
    setSaving(false)
    if (error) { toast(error.message, { tone: 'error' }); return }
    toast('Code deleted')
    onSaved(row.id)
  }

  return (
    <Modal title={row ? 'Edit access code' : 'Add access code'} onClose={onClose} maxWidth="md">
      <div className="p-6 space-y-4">
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label">Type</label>
            <select className="input" value={form.code_type}
              onChange={e => setForm(f => ({ ...f, code_type: e.target.value as CodeType }))}>
              {CODE_TYPES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Code last changed</label>
            <input type="date" className="input" value={form.code_changed_on}
              onChange={e => setForm(f => ({ ...f, code_changed_on: e.target.value }))} />
          </div>
        </div>
        <div>
          <label className="label">Where it&apos;s used</label>
          <input className="input" placeholder="e.g. Bldg 3705 front door" value={form.location} maxLength={200}
            onChange={e => setForm(f => ({ ...f, location: e.target.value }))} />
        </div>
        <div>
          <label className="label">{row ? 'New code (leave blank to keep the current one)' : 'Code'}</label>
          <div className="flex gap-2">
            <input className="input font-mono" type={showCode ? 'text' : 'password'} value={code} maxLength={200}
              autoComplete="new-password" spellCheck={false} data-1p-ignore data-lpignore="true"
              onChange={e => setCode(e.target.value)} />
            <button type="button" onClick={() => setShowCode(s => !s)} className="btn-secondary px-3"
              title={showCode ? 'Hide' : 'Show'}>
              {showCode ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="text-xs text-slate-400 mt-1">Stored encrypted. Saving a new code sets the change date to today unless you pick one.</p>
        </div>
        <div>
          <label className="label">Notes</label>
          <textarea className="input" rows={2} value={form.notes} maxLength={2000}
            placeholder="Who has it, how to change it. Don't put the code here."
            onChange={e => setForm(f => ({ ...f, notes: e.target.value }))} />
        </div>
        <div className="flex items-center justify-between pt-2">
          {row
            ? confirmDelete
              ? <button onClick={() => void remove()} disabled={saving}
                  className="text-xs text-red-600 font-medium flex items-center gap-1"><Trash2 size={12} />Confirm delete</button>
              : <button onClick={() => setConfirmDelete(true)}
                  className="text-xs text-slate-400 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} />Delete</button>
            : <span />}
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-secondary">Cancel</button>
            <button onClick={() => void save()} disabled={saving} className="btn-primary">{saving ? 'Saving…' : 'Save'}</button>
          </div>
        </div>
      </div>
    </Modal>
  )
}
