'use client'

// Organization page: a brokerage, investment firm, family office or
// lender, the people we know there, and everything logged with them.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { CrmContact, CrmOrganization } from '@/lib/supabase/types'
import { InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { ContactTypeBadges, RelationshipBadge, lastContactLabel } from '@/components/acquisitions/badges'
import { ActivityTimeline, ACTIVITY_SELECT, type ActivityRow } from '@/components/acquisitions/activity-timeline'
import { ORG_KINDS } from '@/lib/acquisitions/vocab'
import { ArrowLeft, ExternalLink, Trash2 } from 'lucide-react'

type ContactRow = Pick<CrmContact, 'id' | 'full_name' | 'title' | 'types' | 'relationship' | 'last_contact_at'>

export default function OrganizationPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [org, setOrg] = useState<CrmOrganization | null>(null)
  const [contacts, setContacts] = useState<ContactRow[]>([])
  const [activity, setActivity] = useState<ActivityRow[]>([])
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)

  const fetchAll = useCallback(async () => {
    const [oRes, cRes] = await Promise.all([
      supabase.from('crm_organizations').select('*').eq('id', id).maybeSingle(),
      supabase.from('crm_contacts').select('id, full_name, title, types, relationship, last_contact_at').eq('organization_id', id).order('full_name'),
    ])
    if (oRes.error) {
      if (isSchemaGapError(oRes.error)) setSchemaGap(oRes.error)
      else toast('Could not load organization', { tone: 'error' })
      setLoading(false)
      return
    }
    const people = (cRes.data ?? []) as ContactRow[]
    setOrg(oRes.data as CrmOrganization | null)
    setContacts(people)
    if (people.length) {
      const { data } = await supabase.from('crm_activities').select(ACTIVITY_SELECT)
        .in('contact_id', people.map(p => p.id)).order('occurred_at', { ascending: false }).limit(100)
      setActivity((data ?? []) as unknown as ActivityRow[])
    } else {
      setActivity([])
    }
    setLoading(false)
  }, [supabase, id])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function patch(fields: Partial<CrmOrganization>) {
    if (!org) return
    const { data, error } = await supabase.from('crm_organizations').update(fields).eq('id', org.id).select('*').single()
    if (error || !data) {
      toast(error?.code === '23505' ? 'Another organization already has that name' : 'Could not save', { tone: 'error' })
      return
    }
    setOrg(data as CrmOrganization)
  }

  async function remove() {
    if (!org) return
    const { error } = await supabase.from('crm_organizations').delete().eq('id', org.id)
    if (error) { toast('Could not delete organization', { tone: 'error' }); return }
    toast(`Deleted ${org.name}`)
    router.push('/acquisitions/contacts')
  }

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )
  if (!org) return (
    <div className="p-6 max-w-3xl mx-auto text-sm text-slate-500">
      This organization doesn&apos;t exist or was deleted. <Link href="/acquisitions/contacts" className="text-blue-600 hover:underline">Back to contacts</Link>
    </div>
  )

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      <div>
        <Link href="/acquisitions/contacts" className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-2">
          <ArrowLeft size={12} />Contacts
        </Link>
        <InlineText value={org.name} onSave={v => { if (v.trim()) void patch({ name: v.trim() }) }} displayClassName="page-title" />
        <div className="flex items-center gap-3 mt-1.5 text-xs text-slate-500 flex-wrap">
          <InlineSelect value={org.kind} options={ORG_KINDS.map(k => ({ value: k.value, label: k.label }))}
            onSave={v => void patch({ kind: v as CrmOrganization['kind'] })} />
          <div className="flex items-center gap-1.5">
            <InlineText value={org.website} placeholder="Add website" onSave={v => void patch({ website: v.trim() || null })} />
            {org.website && /^https?:\/\//.test(org.website) && (
              <a href={org.website} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-blue-600" aria-label="Open website">
                <ExternalLink size={12} />
              </a>
            )}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">People</h2>
            {contacts.length === 0 ? <p className="text-sm text-slate-400">No contacts here yet.</p> : (
              <ul className="space-y-2.5">
                {contacts.map(c => (
                  <li key={c.id}>
                    <Link href={`/acquisitions/contacts/${c.id}`} className="font-medium text-sm text-slate-900 hover:text-blue-600">{c.full_name}</Link>
                    {c.title && <span className="text-xs text-slate-500"> · {c.title}</span>}
                    <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                      <ContactTypeBadges types={c.types} />
                      <RelationshipBadge value={c.relationship} />
                      <span className="text-[11px] text-slate-400">{lastContactLabel(c.last_contact_at)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Notes</h2>
            <InlineText value={org.notes} multiline placeholder="Mandate, check size, how they like to work"
              onSave={v => void patch({ notes: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
          </section>
        </div>
        <div className="lg:col-span-2 space-y-5">
          <section className="card p-4">
            <h2 className="text-sm font-semibold text-slate-900 mb-1">Activity</h2>
            <ActivityTimeline rows={activity} empty="Nothing logged with anyone here yet." />
          </section>
          <div className="flex justify-end">
            <button onClick={() => { if (window.confirm(`Delete ${org.name}? Its contacts stay, without an organization.`)) void remove() }}
              className="text-xs text-slate-400 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} />Delete organization</button>
          </div>
        </div>
      </div>
    </div>
  )
}
