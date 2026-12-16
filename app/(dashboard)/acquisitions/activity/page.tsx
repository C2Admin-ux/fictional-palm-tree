'use client'

// Activity: every email, call, tour and note across deals and contacts
// (brokers, investors, equity partners, lenders), newest first.

import { useCallback, useEffect, useMemo, useState } from 'react'
import { createClient } from '@/lib/supabase/client'
import type { Deal } from '@/lib/supabase/types'
import { CONTACT_LITE_SELECT, type ContactLite } from '@/lib/acquisitions/contacts'
import { FilterSelect } from '@/components/ui/select'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { ActivityTimeline, ACTIVITY_SELECT, type ActivityRow } from '@/components/acquisitions/activity-timeline'
import { LogActivityModal } from '@/components/acquisitions/log-activity-modal'
import { ACTIVITY_KINDS } from '@/lib/acquisitions/vocab'
import { MessageSquarePlus } from 'lucide-react'

const PAGE = 100

export default function ActivityPage() {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<ActivityRow[]>([])
  const [deals, setDeals] = useState<Pick<Deal, 'id' | 'name'>[]>([])
  const [contacts, setContacts] = useState<ContactLite[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [kind, setKind] = useState('all')
  const [source, setSource] = useState('all')
  const [limit, setLimit] = useState(PAGE)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showLog, setShowLog] = useState(false)

  const fetchAll = useCallback(async () => {
    let query = supabase.from('crm_activities').select(ACTIVITY_SELECT).order('occurred_at', { ascending: false }).limit(limit + 1)
    if (kind !== 'all') query = query.eq('kind', kind as ActivityRow['kind'])
    if (source !== 'all') query = query.eq('source', source as ActivityRow['source'])
    const [aRes, dRes, bRes, auth] = await Promise.all([
      query,
      supabase.from('deals').select('id, name').order('name'),
      supabase.from('crm_contacts').select(CONTACT_LITE_SELECT).order('full_name'),
      supabase.auth.getUser(),
    ])
    if (aRes.error) {
      if (isSchemaGapError(aRes.error)) setSchemaGap(aRes.error)
      setLoading(false)
      return
    }
    const list = (aRes.data ?? []) as unknown as ActivityRow[]
    setHasMore(list.length > limit)
    setRows(list.slice(0, limit))
    setDeals((dRes.data ?? []) as Pick<Deal, 'id' | 'name'>[])
    setContacts((bRes.data ?? []) as unknown as ContactLite[])
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase, kind, source, limit])

  useEffect(() => { fetchAll() }, [fetchAll])

  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="page-title">Activity</h1>
        <button onClick={() => setShowLog(true)} className="btn-primary"><MessageSquarePlus size={14} />Log activity</button>
      </div>
      <div className="flex items-center gap-2 flex-wrap">
        <FilterSelect value={kind} onChange={v => { setKind(v); setLimit(PAGE) }} ariaLabel="Kind"
          options={[{ value: 'all', label: 'All kinds' }, ...ACTIVITY_KINDS.map(k => ({ value: k.value, label: k.label }))]} />
        <FilterSelect value={source} onChange={v => { setSource(v); setLimit(PAGE) }} ariaLabel="Source"
          options={[
            { value: 'all', label: 'Any source' }, { value: 'manual', label: 'Logged by hand' },
            { value: 'gmail', label: 'From email' }, { value: 'digest', label: 'Listing digest' },
            { value: 'calendar', label: 'Calendar' }, { value: 'automation', label: 'Automation' },
          ]} />
      </div>
      <section className="card p-4">
        {loading ? <div className="text-sm text-slate-400">Loading…</div> : (
          <ActivityTimeline rows={rows} empty="Nothing logged yet. Log a call or email, or connect email intake." />
        )}
        {hasMore && (
          <button onClick={() => setLimit(l => l + PAGE)} className="btn-ghost text-xs mt-2">Show more</button>
        )}
      </section>
      {showLog && (
        <LogActivityModal deals={deals} contacts={contacts} userId={userId}
          onClose={() => setShowLog(false)} onSaved={() => { setShowLog(false); void fetchAll() }} />
      )}
    </div>
  )
}
