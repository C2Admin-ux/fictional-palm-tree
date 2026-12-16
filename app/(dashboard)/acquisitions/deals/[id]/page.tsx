'use client'

// Deal page — a small portal for one deal, like the property page:
// facts edited in place, stage, next step, buy-box result, the people
// on the deal (brokers, equity partners, lenders), activity, bid log
// and stage history all here, and the later life cycle: underwriting,
// investment committee, debt quotes, key contract dates, the due
// diligence and closing checklist, and the hand-off to Asset
// management. Changing units, price, location or the current
// underwriting re-runs the buy-box screen.

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { format, parseISO } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { CrmContact, Deal, DealContact, DealOffer, DealStageHistory, UserProfile } from '@/lib/supabase/types'
import { cn, formatCurrency, formatDate } from '@/lib/utils'
import { InlineDate, InlineSelect, InlineText } from '@/components/ui/inline-edit'
import { Modal } from '@/components/ui/modal'
import { SchemaGapNotice } from '@/components/ui/schema-gap-notice'
import { isSchemaGapError } from '@/lib/supabase/schema-errors'
import { toast } from '@/components/ui/toast'
import { FitBadge, StageBadge } from '@/components/acquisitions/badges'
import { ActivityTimeline, ACTIVITY_SELECT, type ActivityRow } from '@/components/acquisitions/activity-timeline'
import { LogActivityModal } from '@/components/acquisitions/log-activity-modal'
import { UnderwritingSection } from '@/components/acquisitions/underwriting-section'
import { EquityProgress, HandoffBanner, IcSection, KeyDatesSection, LoanQuotesSection } from '@/components/acquisitions/lifecycle-sections'
import { PathToCloseSection } from '@/components/acquisitions/path-to-close'
import { DealContactModal } from '@/components/acquisitions/deal-contact-modal'
import { CompsSection, DocumentsSection, InvestmentCaseSection } from '@/components/acquisitions/deal-room'
import { CONTACT_LITE_SELECT, contactLabel, type ContactLite } from '@/lib/acquisitions/contacts'
import {
  COMMITMENT_STATUSES, DEAL_CONTACT_ROLES, DEAL_EXITS, DEAL_SOURCES, DEAL_STAGES, LIVE_STAGES, OFFER_STATUSES, PASS_REASONS, STAGE_LABEL, labelOf,
  type DealStage, type PassReason,
} from '@/lib/acquisitions/vocab'
import { SCREEN_INPUTS, loadBuyBoxes, parseIntOrNull, parseMoney, screenFields } from '@/lib/acquisitions/data'
import type { ScreenResult } from '@/lib/acquisitions/screen'
import { DealSourcesSection } from '@/components/acquisitions/deal-sources'
import { ArrowLeft, ExternalLink, FileSignature, FileText, MessageSquarePlus, Plus, Trash2, XCircle, RotateCcw, Check, X, CircleHelp } from 'lucide-react'

type DealWithBroker = Deal & {
  broker: (Pick<CrmContact, 'id' | 'full_name' | 'email' | 'phone'> & { crm_organizations: { name: string } | null }) | null
}
type PersonOnDeal = DealContact & {
  crm_contacts: (Pick<CrmContact, 'id' | 'full_name' | 'types'> & { crm_organizations: { name: string } | null }) | null
}

// deals and crm_contacts are linked more than one way, so name the FK.
const DEAL_SELECT = '*, broker:crm_contacts!deals_broker_id_fkey(id, full_name, email, phone, crm_organizations(name))'

const STAGE_OPTIONS = [...DEAL_STAGES, ...DEAL_EXITS].map(s => ({ value: s.key, label: s.label }))

export default function DealPage() {
  const { id } = useParams<{ id: string }>()
  const router = useRouter()
  const supabase = useMemo(() => createClient(), [])
  const [deal, setDeal] = useState<DealWithBroker | null>(null)
  const [activity, setActivity] = useState<ActivityRow[]>([])
  const [offers, setOffers] = useState<DealOffer[]>([])
  const [history, setHistory] = useState<DealStageHistory[]>([])
  const [contacts, setContacts] = useState<ContactLite[]>([])
  const [onDeal, setOnDeal] = useState<PersonOnDeal[]>([])
  const [showAddPerson, setShowAddPerson] = useState(false)
  const [people, setPeople] = useState<Pick<UserProfile, 'id' | 'full_name'>[]>([])
  const [userId, setUserId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [schemaGap, setSchemaGap] = useState<{ code?: string | null; message?: string | null } | null>(null)
  const [showLog, setShowLog] = useState(false)
  const [showPass, setShowPass] = useState<'passed' | 'lost' | null>(null)

  const fetchAll = useCallback(async () => {
    const [dRes, aRes, oRes, hRes, bRes, pRes, dcRes, auth] = await Promise.all([
      supabase.from('deals').select(DEAL_SELECT).eq('id', id).maybeSingle(),
      supabase.from('crm_activities').select(ACTIVITY_SELECT).eq('deal_id', id).order('occurred_at', { ascending: false }),
      supabase.from('deal_offers').select('*').eq('deal_id', id).order('offer_date', { ascending: false }),
      supabase.from('deal_stage_history').select('*').eq('deal_id', id).order('changed_at', { ascending: false }),
      supabase.from('crm_contacts').select(CONTACT_LITE_SELECT).order('full_name'),
      supabase.from('user_profiles').select('id, full_name').order('full_name'),
      supabase.from('deal_contacts').select('*, crm_contacts(id, full_name, types, crm_organizations(name))').eq('deal_id', id).order('created_at'),
      supabase.auth.getUser(),
    ])
    if (dRes.error) {
      if (isSchemaGapError(dRes.error)) setSchemaGap(dRes.error)
      else toast('Could not load deal', { tone: 'error' })
      setLoading(false)
      return
    }
    setDeal((dRes.data ?? null) as unknown as DealWithBroker | null)
    setActivity((aRes.data ?? []) as unknown as ActivityRow[])
    setOffers((oRes.data ?? []) as DealOffer[])
    setHistory((hRes.data ?? []) as DealStageHistory[])
    setContacts((bRes.data ?? []) as unknown as ContactLite[])
    setOnDeal((dcRes.data ?? []) as unknown as PersonOnDeal[])
    setPeople((pRes.data ?? []) as Pick<UserProfile, 'id' | 'full_name'>[])
    setUserId(auth.data.user?.id ?? null)
    setLoading(false)
  }, [supabase, id])

  useEffect(() => { fetchAll() }, [fetchAll])

  // One write path for every field on the page. Fields that feed the
  // buy-box screen re-run it in the same update.
  const patch = useCallback(async (fields: Partial<Deal>) => {
    if (!deal) return
    let update: Partial<Deal> = { ...fields }
    if (SCREEN_INPUTS.some(k => k in fields)) {
      const merged = { ...deal, ...fields }
      update = { ...update, ...screenFields(merged, await loadBuyBoxes(supabase)) }
    }
    const { price_per_unit: _ppu, ...writable } = update
    void _ppu
    const { data, error } = await supabase.from('deals').update(writable).eq('id', deal.id)
      .select(DEAL_SELECT).single()
    if (error || !data) {
      toast('Could not save', { tone: 'error' })
      return
    }
    setDeal(data as unknown as DealWithBroker)
    if ('stage' in fields) {
      const { data: h } = await supabase.from('deal_stage_history').select('*').eq('deal_id', deal.id).order('changed_at', { ascending: false })
      setHistory((h ?? []) as DealStageHistory[])
    }
  }, [deal, supabase])

  async function changeStage(v: string) {
    const stage = v as DealStage
    if (stage === 'passed' || stage === 'lost') { setShowPass(stage); return }
    await patch({ stage, pass_reason: null, pass_note: null })
  }

  async function remove() {
    if (!deal) return
    const { error } = await supabase.from('deals').delete().eq('id', deal.id)
    if (error) { toast('Could not delete deal', { tone: 'error' }); return }
    toast(`Deleted ${deal.name}`)
    router.push('/acquisitions')
  }

  if (loading) return <div className="p-6 text-sm text-slate-400">Loading…</div>
  if (schemaGap) return (
    <div className="p-6 max-w-3xl mx-auto">
      <SchemaGapNotice error={schemaGap} detail="The Acquisitions module needs migration 0031. Nothing has been lost." />
    </div>
  )
  if (!deal) return (
    <div className="p-6 max-w-3xl mx-auto text-sm text-slate-500">
      This deal doesn&apos;t exist or was deleted. <Link href="/acquisitions" className="text-blue-600 hover:underline">Back to the pipeline</Link>
    </div>
  )

  const live = LIVE_STAGES.includes(deal.stage)
  const closingFirst = deal.stage === 'under_contract' || deal.stage === 'closed'
  const screen = deal.screen as unknown as ScreenResult | null
  const money = (v: string) => {
    const n = parseMoney(v)
    if (v.trim() && n == null) { toast('Use a number, like 3.6M or 3,600,000', { tone: 'error' }); return undefined }
    return n
  }

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      {/* Header */}
      <div>
        <Link href="/acquisitions" className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-2">
          <ArrowLeft size={12} />Pipeline
        </Link>
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <InlineText value={deal.name} onSave={v => { if (v.trim()) void patch({ name: v.trim() }) }}
              displayClassName="page-title" />
            <div className="flex items-center gap-2 mt-1.5 flex-wrap text-xs text-slate-500">
              <InlineSelect value={deal.stage} options={STAGE_OPTIONS} onSave={changeStage}
                trigger={<StageBadge stage={deal.stage} />} />
              <FitBadge fit={deal.buy_box_fit} />
              <span>In {STAGE_LABEL[deal.stage]} since {formatDate(deal.stage_changed_at.slice(0, 10))}</span>
              {deal.last_activity_at && <span>· Last activity {formatDate(deal.last_activity_at.slice(0, 10))}</span>}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <Link href={`/acquisitions/deals/${deal.id}/memo`} className="btn-secondary"><FileText size={14} />IC memo</Link>
            <Link href={`/acquisitions/deals/${deal.id}/loi`} className="btn-secondary"><FileSignature size={14} />LOI</Link>
            <button onClick={() => setShowLog(true)} className="btn-secondary"><MessageSquarePlus size={14} />Log activity</button>
            {live ? (
              <button onClick={() => setShowPass('passed')} className="btn-secondary"><XCircle size={14} />Pass</button>
            ) : (deal.stage === 'passed' || deal.stage === 'lost') && (
              <button onClick={() => void patch({ stage: 'screening', pass_reason: null, pass_note: null })} className="btn-secondary">
                <RotateCcw size={14} />Reopen
              </button>
            )}
          </div>
        </div>
        {(deal.stage === 'passed' || deal.stage === 'lost') && (
          <div className="mt-3 rounded-lg border border-slate-200 px-4 py-2.5 text-sm text-slate-700">
            {deal.stage === 'passed' ? 'Passed' : 'Lost'}{deal.pass_reason ? `: ${labelOf(PASS_REASONS, deal.pass_reason)}` : ''}
            {deal.pass_note && <span className="text-slate-500"> · {deal.pass_note}</span>}
          </div>
        )}
        <div className="mt-3"><HandoffBanner deal={deal} onDone={fetchAll} /></div>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Left column: facts, buy box, next step */}
        <div className="space-y-5">
          <section className="card p-4 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Next step</h2>
            <InlineText value={deal.next_step} placeholder="What happens next?"
              onSave={v => void patch({ next_step: v.trim() || null })} />
            <Row label="By">
              <InlineDate value={deal.next_step_date} emptyLabel="No date" onSave={v => void patch({ next_step_date: v })} />
            </Row>
            <Row label="Offers due">
              <InlineDate value={deal.offers_due_date} emptyLabel="Not set" onSave={v => void patch({ offers_due_date: v })} />
            </Row>
            <Row label="Owner">
              <InlineSelect value={deal.owner_id ?? ''}
                options={[{ value: '', label: 'Unassigned' }, ...people.map(p => ({ value: p.id, label: p.full_name ?? 'Unnamed user' }))]}
                onSave={v => void patch({ owner_id: v || null })} />
            </Row>
          </section>

          <KeyDatesSection deal={deal} patch={patch} />

          <section className="card p-4 space-y-2.5">
            <h2 className="text-sm font-semibold text-slate-900">Facts</h2>
            <Row label="Address"><InlineText value={deal.address} onSave={v => void patch({ address: v.trim() || null })} /></Row>
            <Row label="City"><InlineText value={deal.city} onSave={v => void patch({ city: v.trim() || null })} /></Row>
            <Row label="State"><InlineText value={deal.state} onSave={v => void patch({ state: v.trim().toUpperCase() || null })} /></Row>
            <Row label="Market"><InlineText value={deal.market} onSave={v => void patch({ market: v.trim() || null })} /></Row>
            <Row label="Units"><InlineText value={deal.units?.toString()} onSave={v => void patch({ units: parseIntOrNull(v) })} /></Row>
            <Row label="Asking price">
              <InlineText value={deal.asking_price != null ? formatCurrency(deal.asking_price) : ''} placeholder="Unpriced"
                onSave={v => { const n = money(v); if (n !== undefined) void patch({ asking_price: n }) }} />
            </Row>
            <Row label="Price per door"><span className="text-sm text-slate-700">{deal.price_per_unit ? formatCurrency(deal.price_per_unit) : '—'}</span></Row>
            <Row label="Our max price">
              <span className="text-sm text-slate-700" title="Highest price that meets the year 2 hurdle, from the current underwriting">
                {deal.max_price ? formatCurrency(deal.max_price) : <span className="text-slate-400">Run an underwrite</span>}
                {deal.max_price && deal.asking_price ? <span className="text-xs text-slate-500"> · {Math.round(deal.max_price / deal.asking_price * 100)}% of ask</span> : null}
              </span>
            </Row>
            <Row label="Year built"><InlineText value={deal.year_built?.toString()} onSave={v => void patch({ year_built: parseIntOrNull(v) })} /></Row>
            <Row label="Town population">
              <InlineText value={deal.town_population?.toLocaleString()} onSave={v => void patch({ town_population: parseIntOrNull(v) })} />
            </Row>
            <Row label="Source">
              <InlineSelect value={deal.source} options={DEAL_SOURCES.map(s => ({ value: s.value, label: s.label }))}
                onSave={v => void patch({ source: v as Deal['source'] })} />
            </Row>
            <Row label="Listing">
              <div className="flex items-center gap-1.5 min-w-0">
                <InlineText value={deal.listing_url} placeholder="Add link" onSave={v => void patch({ listing_url: v.trim() || null })}
                  displayClassName="truncate max-w-[160px]" />
                {deal.listing_url && /^https?:\/\//.test(deal.listing_url) && (
                  <a href={deal.listing_url} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-blue-600" aria-label="Open listing">
                    <ExternalLink size={12} />
                  </a>
                )}
              </div>
            </Row>
          </section>

          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Listing broker</h2>
            <InlineSelect value={deal.broker_id ?? ''}
              options={[{ value: '', label: 'None' }, ...contacts.filter(c => c.types.includes('broker') || c.id === deal.broker_id).map(b => ({ value: b.id, label: contactLabel(b) }))]}
              onSave={v => void patch({ broker_id: v || null })} />
            {deal.broker && (
              <div className="text-xs text-slate-500 space-y-0.5">
                <Link href={`/acquisitions/contacts/${deal.broker.id}`} className="text-blue-600 hover:underline">Open contact</Link>
                {deal.broker.email && <div>{deal.broker.email}</div>}
                {deal.broker.phone && <div>{deal.broker.phone}</div>}
              </div>
            )}
          </section>

          <DealSourcesSection dealId={deal.id} />

          <section className="card p-4 space-y-2">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Buy-box screen</h2>
              <button onClick={() => void patch({ units: deal.units })} className="text-xs text-slate-500 hover:text-slate-800">Re-screen</button>
            </div>
            {!screen || screen.boxes.length === 0 ? (
              <p className="text-xs text-slate-400">Not screened yet. Add units and a price, or press Re-screen.</p>
            ) : screen.boxes.map(b => (
              <div key={b.box} className="space-y-1">
                <div className="flex items-center gap-2"><span className="text-xs font-medium text-slate-700">{b.box}</span><FitBadge fit={b.fit} className="text-[10px]" /></div>
                <ul className="space-y-0.5">
                  {b.checks.map(c => (
                    <li key={c.rule} className="flex items-center gap-1.5 text-xs text-slate-600">
                      {c.ok === true ? <Check size={11} className="text-green-600" /> : c.ok === false ? <X size={11} className="text-red-500" /> : <CircleHelp size={11} className="text-slate-400" />}
                      {c.detail}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>

        {/* Right two columns: activity, bids, notes, history */}
        <div className="lg:col-span-2 space-y-5">
          {/* Under contract or closed: the path to close leads. */}
          {closingFirst && <PathToCloseSection deal={deal} people={people} onDeal={onDeal} offers={offers} userId={userId} onAddPerson={() => setShowAddPerson(true)} />}

          <UnderwritingSection deal={deal} userId={userId}
            onCurrentChanged={coc => patch({ year2_coc: coc })} />

          <InvestmentCaseSection deal={deal} patch={patch} />

          <DocumentsSection dealId={deal.id} userId={userId} />

          <section className="card p-4">
            <div className="flex items-center justify-between mb-1">
              <h2 className="text-sm font-semibold text-slate-900">Activity</h2>
              <button onClick={() => setShowLog(true)} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Log</button>
            </div>
            <ActivityTimeline rows={activity} hideDeal empty="No emails, calls or notes logged on this deal yet." />
          </section>

          <PeopleSection people={onDeal} onAdd={() => setShowAddPerson(true)}
            equityTarget={deal.equity_target ?? deal.equity_required}
            onChange={async () => {
              const { data } = await supabase.from('deal_contacts').select('*, crm_contacts(id, full_name, types, crm_organizations(name))').eq('deal_id', deal.id).order('created_at')
              setOnDeal((data ?? []) as unknown as PersonOnDeal[])
            }} />

          <OffersSection dealId={deal.id} offers={offers} userId={userId}
            onChange={async () => {
              const { data } = await supabase.from('deal_offers').select('*').eq('deal_id', deal.id).order('offer_date', { ascending: false })
              setOffers((data ?? []) as DealOffer[])
            }} />

          <IcSection dealId={deal.id} userId={userId} stage={deal.stage} />

          <CompsSection deal={deal} userId={userId} />

          <LoanQuotesSection dealId={deal.id} contacts={contacts} userId={userId} />

          {!closingFirst && <PathToCloseSection deal={deal} people={people} onDeal={onDeal} offers={offers} userId={userId} onAddPerson={() => setShowAddPerson(true)} />}

          <section className="card p-4 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Notes</h2>
            <InlineText value={deal.notes} multiline placeholder="Working notes, concerns, open questions"
              onSave={v => void patch({ notes: v.trim() || null })} displayClassName="whitespace-pre-wrap text-sm text-slate-700" />
          </section>

          <section className="card p-4">
            <h2 className="text-sm font-semibold text-slate-900 mb-2">Stage history</h2>
            <ul className="space-y-1">
              {history.map(h => (
                <li key={h.id} className="text-xs text-slate-600 flex gap-2">
                  <span className="text-slate-400 w-32 flex-shrink-0">{format(parseISO(h.changed_at), 'MMM d, yyyy h:mm a')}</span>
                  <span>{h.from_stage ? `${STAGE_LABEL[h.from_stage as DealStage] ?? h.from_stage} → ` : 'Added at '}{STAGE_LABEL[h.to_stage as DealStage] ?? h.to_stage}</span>
                </li>
              ))}
            </ul>
          </section>

          <div className="flex justify-end">
            <button onClick={() => { if (window.confirm(`Delete ${deal.name}, its activity and bids? Passing keeps the record; delete is for mistakes.`)) void remove() }}
              className="text-xs text-slate-400 hover:text-red-600 flex items-center gap-1"><Trash2 size={12} />Delete deal</button>
          </div>
        </div>
      </div>

      {showLog && (
        <LogActivityModal deals={[{ id: deal.id, name: deal.name }]} contacts={contacts} userId={userId}
          defaultDealId={deal.id} defaultContactId={deal.broker_id}
          onClose={() => setShowLog(false)}
          onSaved={() => { setShowLog(false); void fetchAll() }} />
      )}
      {showAddPerson && (
        <DealContactModal dealId={deal.id} contacts={contacts} userId={userId}
          onClose={() => setShowAddPerson(false)}
          onSaved={() => { setShowAddPerson(false); void fetchAll() }} />
      )}
      {showPass && (
        <PassModal kind={showPass} dealName={deal.name}
          onClose={() => setShowPass(null)}
          onSave={async (reason, note) => {
            setShowPass(null)
            await patch({ stage: showPass, pass_reason: reason, pass_note: note || null })
          }} />
      )}
    </div>
  )
}

// Everyone on the deal besides the listing broker: equity partners and
// investors with what they've put up, lenders, the seller, attorneys.
function PeopleSection({ people, equityTarget, onAdd, onChange }: {
  people: PersonOnDeal[]
  equityTarget: number | null
  onAdd: () => void
  onChange: () => Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const capital = people.filter(p => p.role === 'equity_partner' || p.role === 'investor')
  const committed = capital.filter(p => p.commitment_status === 'committed' || p.commitment_status === 'funded')
    .reduce((sum, p) => sum + (p.commitment ?? 0), 0)
  const softCircled = capital.filter(p => p.commitment_status === 'soft_circled')
    .reduce((sum, p) => sum + (p.commitment ?? 0), 0)

  async function update(p: PersonOnDeal, fields: Partial<DealContact>) {
    const { error } = await supabase.from('deal_contacts').update(fields).eq('id', p.id)
    if (error) { toast('Could not save', { tone: 'error' }); return }
    await onChange()
  }
  async function remove(p: PersonOnDeal) {
    const { error } = await supabase.from('deal_contacts').delete().eq('id', p.id)
    if (error) { toast('Could not remove', { tone: 'error' }); return }
    await onChange()
  }

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">People on this deal</h2>
        <button onClick={onAdd} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Add</button>
      </div>
      <EquityProgress target={equityTarget} committed={committed} softCircled={softCircled} />
      {!equityTarget && (committed > 0 || softCircled > 0) && (
        <p className="text-xs text-slate-500 mb-2">
          Equity committed or funded: <span className="font-medium text-slate-800">{formatCurrency(committed)}</span>
          {softCircled > 0 && <> · soft-circled: <span className="font-medium text-slate-800">{formatCurrency(softCircled)}</span></>}
        </p>
      )}
      {people.length === 0 ? (
        <p className="text-sm text-slate-400">No equity partners, investors, lenders or other contacts added yet.</p>
      ) : (
        <ul className="divide-y divide-slate-50">
          {people.map(p => {
            const capitalRole = p.role === 'equity_partner' || p.role === 'investor' || p.role === 'lender'
            return (
              <li key={p.id} className="py-2 flex items-center gap-3 flex-wrap">
                <div className="flex-1 min-w-[10rem]">
                  {p.crm_contacts ? (
                    <Link href={`/acquisitions/contacts/${p.crm_contacts.id}`} className="font-medium text-sm text-slate-900 hover:text-blue-600">
                      {contactLabel(p.crm_contacts)}
                    </Link>
                  ) : <span className="text-sm text-slate-400">Hidden contact</span>}
                  <div className="text-xs text-slate-500">
                    {labelOf(DEAL_CONTACT_ROLES, p.role)}{p.entity_name ? ` · via ${p.entity_name}` : ''}{p.notes ? ` · ${p.notes}` : ''}
                  </div>
                </div>
                {capitalRole && (
                  <>
                    <InlineText value={p.commitment != null ? formatCurrency(p.commitment) : ''} placeholder="Amount"
                      onSave={v => {
                        const n = parseMoney(v)
                        if (v.trim() && n == null) { toast('Use a number, like 500k or 500,000', { tone: 'error' }); return }
                        void update(p, { commitment: n })
                      }} displayClassName="text-xs tabular-nums" />
                    <InlineSelect value={p.commitment_status ?? ''}
                      options={[{ value: '', label: 'No status' }, ...COMMITMENT_STATUSES.map(c => ({ value: c.value, label: c.label }))]}
                      onSave={v => {
                        const status = (v || null) as DealContact['commitment_status']
                        // Stamp the funding date the first time it's marked funded.
                        const extra = status === 'funded' && !p.funded_on && 'funded_on' in p ? { funded_on: new Date().toISOString().slice(0, 10) } : {}
                        void update(p, { commitment_status: status, ...extra })
                      }} />
                    {p.role !== 'lender' && 'follow_up_date' in p && p.commitment_status !== 'funded' && p.commitment_status !== 'declined' && (
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        Follow up
                        <InlineDate value={p.follow_up_date} emptyLabel="—" onSave={v => void update(p, { follow_up_date: v })} />
                      </span>
                    )}
                  </>
                )}
                <button onClick={() => { if (window.confirm(`Take ${p.crm_contacts?.full_name ?? 'this contact'} off this deal?`)) void remove(p) }}
                  className="text-slate-300 hover:text-red-600" aria-label="Remove from deal"><Trash2 size={12} /></button>
              </li>
            )
          })}
        </ul>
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

// ── Pass / lost with reason ──────────────────────────────────

function PassModal({ kind, dealName, onClose, onSave }: {
  kind: 'passed' | 'lost'
  dealName: string
  onClose: () => void
  onSave: (reason: PassReason, note: string) => void
}) {
  const [reason, setReason] = useState<PassReason>(kind === 'lost' ? 'competition' : 'price')
  const [note, setNote] = useState('')
  return (
    <Modal title={kind === 'passed' ? `Pass on ${dealName}` : `Mark ${dealName} lost`} onClose={onClose} maxWidth="md">
      <form onSubmit={e => { e.preventDefault(); onSave(reason, note.trim()) }} className="p-6 space-y-4">
        <div>
          <label className="label">Main reason</label>
          <select value={reason} onChange={e => setReason(e.target.value as PassReason)} className="input">
            {PASS_REASONS.map(r => <option key={r.value} value={r.value}>{r.label}</option>)}
          </select>
        </div>
        <div>
          <label className="label">Note</label>
          <textarea value={note} onChange={e => setNote(e.target.value)} autoFocus className="input min-h-[70px] resize-none"
            placeholder={kind === 'passed' ? 'e.g. Seller wants 5.5 cap; we are at 6.75' : 'e.g. Went to another buyer at $92k/door'} />
        </div>
        <p className="text-xs text-slate-500">The reason stays on the deal, so the screen can learn which deals we walk from.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className="btn-secondary">Cancel</button>
          <button type="submit" className="btn-primary">{kind === 'passed' ? 'Pass' : 'Mark lost'}</button>
        </div>
      </form>
    </Modal>
  )
}

// ── Bid log ──────────────────────────────────────────────────

function OffersSection({ dealId, offers, userId, onChange }: {
  dealId: string
  offers: DealOffer[]
  userId: string | null
  onChange: () => void | Promise<void>
}) {
  const supabase = useMemo(() => createClient(), [])
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState({ price: '', earnest_money: '', dd_days: '', close_days: '', terms: '', status: 'draft' })

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const price = parseMoney(form.price)
    if (price == null) { toast('Enter an offer price', { tone: 'error' }); return }
    const { error } = await supabase.from('deal_offers').insert({
      deal_id: dealId, price,
      earnest_money: parseMoney(form.earnest_money),
      dd_days: parseIntOrNull(form.dd_days),
      close_days: parseIntOrNull(form.close_days),
      terms: form.terms.trim() || null,
      status: form.status as DealOffer['status'],
      created_by: userId,
    })
    if (error) { toast('Could not save offer', { tone: 'error' }); return }
    setAdding(false)
    setForm({ price: '', earnest_money: '', dd_days: '', close_days: '', terms: '', status: 'draft' })
    await onChange()
  }

  async function setStatus(o: DealOffer, status: string) {
    const { error } = await supabase.from('deal_offers').update({ status: status as DealOffer['status'] }).eq('id', o.id)
    if (error) { toast('Could not update offer', { tone: 'error' }); return }
    await onChange()
  }

  return (
    <section className="card p-4">
      <div className="flex items-center justify-between mb-2">
        <h2 className="text-sm font-semibold text-slate-900">Bid log</h2>
        {!adding && (
          <div className="flex items-center gap-3">
            <Link href={`/acquisitions/deals/${dealId}/loi`} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><FileSignature size={12} />{offers.some(o => o.status === 'draft') ? 'Open LOI' : 'Draft LOI'}</Link>
            <button onClick={() => setAdding(true)} className="text-xs text-blue-600 hover:underline flex items-center gap-1"><Plus size={12} />Add offer</button>
          </div>
        )}
      </div>
      {offers.length === 0 && !adding && <p className="text-sm text-slate-400">No offers yet.</p>}
      {offers.length > 0 && (
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-xs text-slate-500 border-b border-slate-100">
              <th className="py-1.5 font-medium">Date</th>
              <th className="py-1.5 font-medium text-right">Price</th>
              <th className="py-1.5 font-medium text-right">EM</th>
              <th className="py-1.5 font-medium text-right">DD / close</th>
              <th className="py-1.5 font-medium pl-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-50">
            {offers.map(o => (
              <tr key={o.id}>
                <td className="py-1.5 text-xs text-slate-600">{formatDate(o.offer_date)}</td>
                <td className="py-1.5 text-right tabular-nums">{formatCurrency(o.price)}</td>
                <td className="py-1.5 text-right tabular-nums text-xs text-slate-600">{formatCurrency(o.earnest_money)}</td>
                <td className="py-1.5 text-right text-xs text-slate-600">{o.dd_days ?? '—'} / {o.close_days ?? '—'} days</td>
                <td className="py-1.5 pl-3">
                  <InlineSelect value={o.status} options={OFFER_STATUSES.map(s => ({ value: s.value, label: s.label }))}
                    onSave={v => setStatus(o, v)} />
                  {o.terms && <div className="text-xs text-slate-500 mt-0.5">{o.terms}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {adding && (
        <form onSubmit={add} className={cn('grid grid-cols-2 sm:grid-cols-5 gap-2 mt-3')}>
          <input value={form.price} onChange={e => setForm(f => ({ ...f, price: e.target.value }))} className="input-sm" placeholder="Price *" autoFocus />
          <input value={form.earnest_money} onChange={e => setForm(f => ({ ...f, earnest_money: e.target.value }))} className="input-sm" placeholder="Earnest money" />
          <input value={form.dd_days} onChange={e => setForm(f => ({ ...f, dd_days: e.target.value }))} className="input-sm" placeholder="DD days" inputMode="numeric" />
          <input value={form.close_days} onChange={e => setForm(f => ({ ...f, close_days: e.target.value }))} className="input-sm" placeholder="Close days" inputMode="numeric" />
          <select value={form.status} onChange={e => setForm(f => ({ ...f, status: e.target.value }))} className="input-sm">
            {OFFER_STATUSES.map(s => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          <input value={form.terms} onChange={e => setForm(f => ({ ...f, terms: e.target.value }))} className="input-sm col-span-2 sm:col-span-4" placeholder="Terms (financing, contingencies…)" />
          <div className="flex gap-2 col-span-2 sm:col-span-1">
            <button type="submit" className="btn-primary !py-1 !px-3 text-xs">Save</button>
            <button type="button" onClick={() => setAdding(false)} className="btn-ghost text-xs">Cancel</button>
          </div>
        </form>
      )}
    </section>
  )
}
