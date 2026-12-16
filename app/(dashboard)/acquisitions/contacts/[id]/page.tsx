'use client'

// Contact page: who they are (types, organization, details), the deals
// they're on and in what role (listing broker, equity partner with their
// commitment, lender…), and every email, call and note with them.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { CrmContact, Deal, DealContact, UserProfile } from '@/lib/supabase/types'
import { cn, formatCurrency } from '@/lib/utils'
import { InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { FitBadge, RelationshipBadge, StageBadge, lastContactLabel } from '@/components/acquisitions/badges'
import { ActivityTimeline, ACTIVITY_SELECT, type ActivityRow } from '@/components/acquisitions/activity-timeline'
import { LogActivityModal } from '@/components/acquisitions/log-activity-modal'
import { DealFormModal } from '@/components/acquisitions/deal-form-modal'
import { DealContactModal } from '@/components/acquisitions/deal-contact-modal'
import {
  COMMITMENT_STATUSES, CONTACT_TYPES, DEAL_CONTACT_ROLES, RELATIONSHIPS, labelOf, type ContactType,
} from '@/lib/acquisitions/vocab'
import { ensureOrganization, orgKindFor, type ContactLite } from '@/lib/acquisitions/contacts'
import { ArrowLeft, Mail, Phone, MessageSquarePlus, Plus, Trash2, Link2 } from 'lucide-react'
import { FALLBACK_CADENCE } from '@/lib/acquisitions/vocab'
import { cadenceFor, cadenceIsCustom, loadCadenceDefaults, nextTouchDue, type CadenceDefaults } from '@/lib/acquisitions/cadence'
import { formatDateShort, todayISO } from '@/lib/utils'

type ContactFull = CrmContact & { crm_organizations: { id: string; name: string } | null }
type DealLite = Pick<Deal, 'id' | 'name' | 'stage' | 'units' | 'asking_price' | 'city' | 'state' | 'buy_box_fit'>
type DealLink = DealContact & { deals: DealLite | null }

const DEAL_LITE = 'id, name, stage, units, asking_price, city, state, buy_box_fit'

export default function ContactPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [contact, setContact] = useState<ContactFull | null>(null)
  const [listed, setListed] = useState<DealLite[]>([])
  const [links, setLinks] = useState<DealLink[]>([])
  const [allDeals, setAllDeals] = useState<Pick<Deal, 'id' | 'name'>[]>([])
  const [activity, setActivity] = useState<ActivityRow[]>([])
  const [people, setPeople] = useState<Pick<UserProfile, 'id' | 'full_name'>[]>([])
  const [markets, setMarkets] = useState<string[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [modal, setModal] = useState<'log' | 'deal' | 'link' | null>(null)
  const [cadence, setCadence] = useState<CadenceDefaults>(FALLBACK_CADENCE)

  const fetchAll = useCallback(async () => {
    const [cRes, lRes, dcRes, dRes, aRes, pRes, mRes, auth] = await Promise.all([
      supabase.from('crm_contacts').select('*, crm_organizations(id, name)').eq('id', id).maybeSingle(),
      supabase.from('deals').select(DEAL_LITE).eq('broker_id', id).order('created_at', { ascending: false }),
      supabase.from('deal_contacts').select(`*, deals(${DEAL_LITE})`).eq('contact_id', id).order('created_at', { ascending: false }),
      supabase.from('deals').select('id, name').order('name'),
      supabase.from('crm_activities').select(ACTIVITY_SELECT).eq('contact_id', id).order('occurred_at', { ascending: false }).limit(200),
      supabase.from('user_profiles').select('id, full_name').order('full_name'),
      supabase.from('acq_buy_boxes').select('markets'),
      supabase.auth.getUser(),
    ])
    setCadence(await loadCadenceDefaults(supabase))
    if (cRes.error) {
      if (isSchemaGapError(cRes.error)) setSchemaGap(cRes.error)
      else toast('Could not load contact', { tone: 'error' })
      setLoading(false)
      return
    }
    setContact(cRes.data as unknown as ContactFull | null)
    setListed((lRes.data ?? []) as DealLite[])
    setLinks((dcRes.data ?? []) as unknown as DealLink[])
    setAllDeals((dRes.data ?? []) as Pick<Deal, 'id' | 'name'>[])
    setActivity((aRes.data ?? []) as unknown as ActivityRow[])
    setPeople((pRes.data ?? []) as Pick<UserProfile, 'id' | 'full_name'>[])
    setMarkets(Array.from(new Set<string>((mRes.data ?? []).flatMap(r => (r as { markets: string[] }).markets))).sort())
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase, id])

  useEffect(() => { fetchAll() }, [fetchAll])

  async function patch(fields: Partial<CrmContact>) {
    if (!contact) return
    const { data, error } = await supabase.from('crm_contacts').update(fields).eq('id', contact.id)
      .select('*, crm_organizations(id, name)').single()
    if (error || !data) {
      toast(error?.code === '23505' ? 'Another contact already has that email' : 'Could not save', { tone: 'error' })
      return
    }
    setContact(data as unknown as ContactFull)
  }

  async function setOrganization(name: string) {
    if (!contact) return
    try {
      const organization_id = await ensureOrganization(supabase, name, orgKindFor(contact.types))
      await patch({ organization_id })
    } catch {
      toast('Could not save the organization', { tone: 'error' })
    }
  }

  function toggleType(t: ContactType) {
    if (!contact) return
    const types = contact.types.includes(t) ? contact.types.filter(x => x !== t) : [...contact.types, t]
    void patch({ types, ...(t === 'broker' && !types.includes('broker') ? { on_buyer_list: false } : {}) })
  }

  async function unlink(l: DealLink) {
    const { error } = await supabase.from('deal_contacts').delete().eq('id', l.id)
    if (error) { toast('Could not remove', { tone: 'error' }); return }
    setLinks(ls => ls.filter(x => x.id !== l.id))
  }

  async function remove() {
    if (!contact) return
    const { error } = await supabase.from('crm_contacts').delete().eq('id', contact.id)
    if (error) { toast('Could not delete contact', { tone: 'error' }); return }
    toast(`Deleted ${contact.full_name}`)
    router.push('/acquisitions/contacts')
  }

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )
  if (!contact) return (
    <div className="p-6 max-w-3xl mx-auto text-sm text-slate-500">
      This contact doesn&apos;t exist, was deleted, or isn&apos;t visible to your role. <Link href="/acquisitions/contacts" className="text-blue-600 hover:underline">Back to contacts</Link>
    </div>
  )

  const self: ContactLite = { id: contact.id, full_name: contact.full_name, types: contact.types, crm_organizations: contact.crm_organizations }
  const isBroker = contact.types.includes('broker')
  const committed = links.filter(l => l.commitment_status === 'committed' || l.commitment_status === 'funded')
    .reduce((sum, l) => sum + (l.commitment ?? 0), 0)

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div>
        <Link href="/acquisitions/contacts" className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-2">
          <ArrowLeft size={12} />Contacts
        </Link>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <InlineText value={contact.full_name} onSave={v => { if (v.trim()) void patch({ full_name: v.trim() }) }} displayClassName="page-title" />
            <div className="flex items-center gap-2 mt-1.5 text-xs text-slate-500 flex-wrap">
              <InlineSelect value={contact.relationship} options={RELATIONSHIPS.map(r => ({ value: r.value, label: r.label }))}
                onSave={v => void patch({ relationship: v as CrmContact['relationship'] })}
                trigger={<RelationshipBadge value={contact.relationship} />} />
              {contact.crm_organizations && (
                <Link href={`/acquisitions/organizations/${contact.crm_organizations.id}`} className="text-blue-600 hover:underline">{contact.crm_organizations.name}</Link>
              )}
              <span>Last contact {lastContactLabel(contact.last_contact_at).toLowerCase()}</span>
            </div>
            <div className="flex flex-wrap gap-1.5 mt-2">
              {CONTACT_TYPES.map(t => (
                <button key={t.value} onClick={() => toggleType(t.value)}
                  className={cn('badge cursor-pointer text-[11px]', contact.types.includes(t.value) ? 'border-blue-300 text-blue-700' : 'border-slate-200 text-slate-400')}>
                  {t.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button onClick={() => setModal('log')} className="btn-secondary"><MessageSquarePlus size={14} />Log activity</button>
            <button onClick={() => setModal('link')} className="btn-secondary"><Link2 size={14} />Add to deal</button>
            {isBroker && <button onClick={() => setModal('deal')} className="btn-secondary"><Plus size={14} />New deal</button>}
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5">
          <section className="card p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900">Details</h2>
            <Row label="Organization">
              <InlineText value={contact.crm_organizations?.name} placeholder="Add organization" onSave={v => void setOrganization(v)} />
            </Row>
            <Row label="Title"><InlineText value={contact.title} onSave={v => void patch({ title: v.trim() || null })} /></Row>
            <Row label="Email">
              <div className="flex items-center gap-1.5 min-w-0">
                <InlineText value={contact.email} onSave={v => void patch({ email: v.trim().toLowerCase() || null })} displayClassName="truncate" />
                {contact.email && <a href={`mailto:${contact.email}`} className="text-slate-400 hover:text-blue-600" aria-label="Email"><Mail size={12} /></a>}
              </div>
            </Row>
            <Row label="Phone">
              <div className="flex items-center gap-1.5">
                <InlineText value={contact.phone} onSave={v => void patch({ phone: v.trim() || null })} />
                {contact.phone && <a href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`} className="text-slate-400 hover:text-blue-600" aria-label="Call"><Phone size={12} /></a>}
              </div>
            </Row>
            <Row label="Markets">
              <InlineText value={contact.markets.join(', ')} placeholder="e.g. Casper, Cheyenne"
                onSave={v => void patch({ markets: v.split(',').map(s => s.trim()).filter(Boolean) })} />
            </Row>
            <Row label="Reach out">
              <CadenceControl contact={contact} defaults={cadence} onSave={days => void patch({ cadence_days: days })} />
            </Row>
            {isBroker && (
              <Row label="Buyer list">
                <label className="flex items-center gap-2 text-sm text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={contact.on_buyer_list} onChange={e => void patch({ on_buyer_list: e.target.checked })} />
                  We&apos;re on their list
                </label>
              </Row>
            )}
          </section>

          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Notes</h2>
            <InlineText value={contact.notes} multiline placeholder="What they look for, how they like to work, history with us"
              onSave={v => void patch({ notes: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
          </section>
        </div>

        <div className="lg:col-span-2 space-y-5">
          <section className="card p-4">
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-sm font-semibold text-slate-900">Deals</h2>
              {committed > 0 && <span className="text-xs text-slate-500">Committed or funded: <span className="font-medium text-slate-800">{formatCurrency(committed)}</span></span>}
            </div>
            {listed.length === 0 && links.length === 0 ? <p className="text-sm text-slate-400">Not on any deals yet.</p> : (
              <ul className="divide-y divide-slate-50">
                {listed.map(d => (
                  <DealLine key={`listed-${d.id}`} deal={d} role="Listing broker" />
                ))}
                {links.filter(l => l.deals).map(l => (
                  <DealLine key={l.id} deal={l.deals!} role={labelOf(DEAL_CONTACT_ROLES, l.role)}
                    extra={l.commitment != null || l.commitment_status
                      ? [l.commitment != null ? formatCurrency(l.commitment) : null, l.commitment_status ? labelOf(COMMITMENT_STATUSES, l.commitment_status) : null].filter(Boolean).join(' · ')
                      : null}
                    onRemove={() => { if (window.confirm(`Take ${contact.full_name} off ${l.deals!.name} as ${labelOf(DEAL_CONTACT_ROLES, l.role).toLowerCase()}?`)) void unlink(l) }} />
                ))}
              </ul>
            )}
          </section>

          <section className="card p-4">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
              <button onClick={() => setModal('log')} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Log</button>
            </div>
            <ActivityTimeline rows={activity} hideContact empty={`Nothing logged with ${contact.full_name.split(' ')[0]} yet.`} />
          </section>

          <div className="flex justify-end">
            <button onClick={() => { if (window.confirm(`Delete ${contact.full_name}? Their deals and deal activity stay; notes logged only against them and their deal roles are deleted.`)) void remove() }}
              className="text-xs text-slate-400 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} />Delete contact</button>
          </div>
        </div>
      </div>

      {modal === 'log' && (
        <LogActivityModal deals={allDeals} contacts={[self]} userId={userId}
          defaultContactId={contact.id}
          defaultDealId={listed.length + links.length === 1 ? (listed[0]?.id ?? links[0]?.deal_id ?? null) : null}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); void fetchAll() }} />
      )}
      {modal === 'deal' && (
        <DealFormModal brokers={[self]} people={people} userId={userId} markets={markets} defaultBrokerId={contact.id}
          onClose={() => setModal(null)}
          onSaved={d => { setModal(null); router.push(`/acquisitions/deals/${d.id}`) }} />
      )}
      {modal === 'link' && (
        <DealContactModal contactId={contact.id} contactTypes={contact.types} deals={allDeals} userId={userId}
          onClose={() => setModal(null)} onSaved={() => { setModal(null); void fetchAll() }} />
      )}
    </div>
  )
}

function DealLine({ deal, role, extra, onRemove }: { deal: DealLite; role: string; extra?: string | null; onRemove?: () => void }) {
  return (
    <li className="py-2 flex items-center gap-3">
      <div className="flex-1 min-w-0">
        <Link href={`/acquisitions/deals/${deal.id}`} className="font-medium text-sm text-slate-900 hover:text-blue-600 truncate block">{deal.name}</Link>
        <div className="text-xs text-slate-500">{role}{extra ? ` · ${extra}` : ''}</div>
      </div>
      <span className="text-xs text-slate-500 tabular-nums hidden sm:inline">
        {deal.units ? `${deal.units} units` : ''}{deal.asking_price ? ` · ${formatCurrency(deal.asking_price, true)}` : ''}
      </span>
      <FitBadge fit={deal.buy_box_fit} />
      <StageBadge stage={deal.stage} />
      {onRemove && <button onClick={onRemove} className="text-slate-300 hover:text-red-600" aria-label="Remove from deal"><Trash2 size={12} /></button>}
    </li>
  )
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <span className="text-xs text-slate-500 w-24 flex-shrink-0 pt-0.5">{label}</span>
      <div className="flex-1 min-w-0 text-sm text-slate-800">{children}</div>
    </div>
  )
}


const CADENCE_CHOICES = [7, 14, 21, 30, 45, 60, 90, 120, 180, 365]

/** How often we reach out to this contact, and when the next touch is due. */
function CadenceControl({ contact, defaults, onSave }: {
  contact: CrmContact
  defaults: CadenceDefaults
  onSave: (days: number | null) => void
}) {
  const typeDefault = cadenceFor({ types: contact.types, cadence_days: null }, defaults)
  const days = cadenceFor(contact, defaults)
  const due = nextTouchDue(contact, defaults)
  const overdue = due != null && due <= todayISO()
  const options = [
    { value: 'default', label: typeDefault ? `Default for type (every ${typeDefault} days)` : 'No cadence' },
    ...CADENCE_CHOICES.map(n => ({ value: String(n), label: `Every ${n} days` })),
  ]
  return (
    <div className="text-sm">
      <InlineSelect value={cadenceIsCustom(contact) ? String(contact.cadence_days) : 'default'} options={options}
        onSave={v => onSave(v === 'default' ? null : Number(v))}
        trigger={<span className="text-slate-700">{days ? `Every ${days} days${cadenceIsCustom(contact) ? '' : ' (default)'}` : 'No cadence'}</span>} />
      {due && (
        <div className={cn('text-xs', overdue ? 'text-amber-700' : 'text-slate-500')}>
          {overdue ? `Due since ${formatDateShort(due)}` : `Next touch ${formatDateShort(due)}`}
        </div>
      )}
    </div>
  )
}
