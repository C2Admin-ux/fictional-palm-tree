'use client'

// LOI: builds the standard C2 letter of intent as a Word document from the
// deal, its reviewed full underwrite and the LOI defaults on the Buy box
// page. The terms form sits above a text preview of the letter; "Download
// Word" saves the .docx to proof and send by hand. The app never sends it.
//
// The page opens only once a full (or IC) underwrite on the deal is marked
// reviewed: every offer is underwritten in full first.
//
// "Mark as sent" records the offer as sent after it has gone out, logs an
// "LOI sent" activity against the broker and moves the deal to the Offer
// stage. It sends nothing itself.

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealOffer, Json } from '@/lib/supabase/types'
import { formatCurrency, formatDate, todayISO } from '@/lib/utils'
import { toast } from '@/components/ui/toast'
import {
  earnestFor, loadLoiDefaults, offerPriceFor, readLoiTerms, type LoiTerms,
} from '@/lib/acquisitions/loi'
import { buildLoiDocx, loiFileName, loiParagraphs, type LoiDocInput } from '@/lib/acquisitions/loi-doc'
import { DOCX_MIME } from '@/lib/acquisitions/docx'
import { ArrowLeft, Check, FileDown, Lock, Save } from 'lucide-react'

type DealRow = Deal & {
  broker: { id: string; full_name: string; email: string | null; crm_organizations: { name: string } | null } | null
}
type Uw = { id: string; kind: string; status: string; is_current: boolean; inputs: Json; reviewed_at: string | null }

type Form = {
  price: string
  earnest: string
  dd_days: string
  close_days: string
} & LoiTerms

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : formatCurrency(Math.round(n)))
const num = (s: string | number) => {
  const str = String(s)
  const n = Number(str.replace(/[$,\s]/g, ''))
  return Number.isFinite(n) && str.trim() !== '' ? n : null
}
const numIn = (v: Json | undefined): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

export default function LoiPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-slate-400">Loading…</div>}>
      <LoiInner />
    </Suspense>
  )
}

function LoiInner() {
  const { id } = useParams<{ id: string }>()
  const supabase = useMemo(() => createClient(), [])
  const [deal, setDeal] = useState<DealRow | null>(null)
  const [offer, setOffer] = useState<DealOffer | null>(null)
  const [uw, setUw] = useState<Uw | null>(null)
  const [form, setForm] = useState<Form | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const [d, o, u, loi, auth] = await Promise.all([
      supabase.from('deals').select('*, broker:crm_contacts!deals_broker_id_fkey(id, full_name, email, crm_organizations(name))').eq('id', id).maybeSingle(),
      supabase.from('deal_offers').select('*').eq('deal_id', id).in('status', ['draft', 'sent', 'countered'])
        .order('created_at', { ascending: false }).limit(1),
      supabase.from('deal_underwritings').select('id, kind, status, is_current, inputs, reviewed_at').eq('deal_id', id)
        .in('kind', ['full', 'ic']).eq('status', 'reviewed').order('reviewed_at', { ascending: false, nullsFirst: false }),
      loadLoiDefaults(supabase),
      supabase.auth.getUser(),
    ])
    if (!d.data) { setMissing(true); return }
    const dl = d.data as unknown as DealRow
    const of = ((o.data ?? [])[0] ?? null) as DealOffer | null
    const uws = (u.data ?? []) as Uw[]
    const reviewed = uws.find(x => x.is_current) ?? uws[0] ?? null
    setDeal(dl)
    setOffer(of)
    setUw(reviewed)
    setUserId(auth.data.user?.id ?? null)
    const terms = readLoiTerms(of?.loi_terms, loi)
    // Fill from the deal and the reviewed underwrite where the offer has nothing yet.
    const inputs = (reviewed?.inputs && typeof reviewed.inputs === 'object' && !Array.isArray(reviewed.inputs) ? reviewed.inputs : {}) as Record<string, Json>
    if (!terms.broker_name && dl.broker) terms.broker_name = dl.broker.full_name
    if (!terms.broker_firm && dl.broker?.crm_organizations) terms.broker_firm = dl.broker.crm_organizations.name
    if (!terms.broker_email && dl.broker?.email) terms.broker_email = dl.broker.email
    if (!terms.property_address) terms.property_address = dl.address ?? ''
    if (!terms.rentable_sf) terms.rentable_sf = numIn(inputs.rentable_sf)
    if (!terms.commercial_sf) terms.commercial_sf = numIn(inputs.commercial_sf)
    if (!of?.loi_terms) terms.loi_date = todayISO()
    const price = of?.price ?? offerPriceFor(dl.max_price, dl.asking_price, loi.price_round_to) ?? null
    setForm({
      price: price != null ? String(price) : '',
      earnest: of?.earnest_money != null ? String(of.earnest_money) : price != null ? String(earnestFor(price, loi.earnest_money_pct)) : '',
      dd_days: String(of?.dd_days ?? loi.dd_days),
      close_days: String(of?.close_days ?? loi.close_days),
      ...terms,
    })
  }, [supabase, id])

  useEffect(() => { void load() }, [load])

  if (missing) return <div className="p-6 text-sm text-slate-500">This deal doesn&apos;t exist or was deleted.</div>
  if (!deal || !form) return <div className="p-6 text-sm text-slate-400">Loading…</div>

  if (!uw && !offer) {
    return (
      <div className="p-4 sm:p-6 max-w-2xl mx-auto">
        <Link href={`/acquisitions/deals/${deal.id}`} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1 mb-4">
          <ArrowLeft size={12} />Back to the deal
        </Link>
        <div className="card p-6 space-y-2">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900"><Lock size={14} />Underwrite first</div>
          <p className="text-sm text-slate-600">
            Every offer is underwritten in full before an LOI. Drop the deal&apos;s documents in the Underwriting section to get a
            template underwrite, refine it, and mark it reviewed. The LOI opens once a full underwrite is reviewed.
          </p>
          <Link href={`/acquisitions/deals/${deal.id}#underwriting`} className="btn-primary inline-flex mt-2">Open the underwriting</Link>
        </div>
      </div>
    )
  }

  const f = form
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(prev => (prev ? { ...prev, [k]: e.target.value } : prev))

  const price = num(f.price)
  const earnest = num(f.earnest)
  const sent = offer?.status === 'sent' || offer?.status === 'countered'
  const vsMax = price != null && deal.max_price ? price / deal.max_price : null

  function terms(): LoiTerms {
    const n = (v: string | number) => num(v) ?? 0
    return {
      buyer_entity: f.buyer_entity, co_buyer_entity: f.co_buyer_entity,
      signer_name: f.signer_name, signer_title: f.signer_title,
      co_signer_name: f.co_signer_name, co_signer_title: f.co_signer_title,
      financing_days: n(f.financing_days), response_days: n(f.response_days),
      psa_days: n(f.psa_days), em_days: n(f.em_days), seller_docs_days: n(f.seller_docs_days),
      extension_days: n(f.extension_days), extension_deposit: n(f.extension_deposit),
      exclusivity: f.exclusivity, extra_terms: f.extra_terms,
      broker_name: f.broker_name, broker_firm: f.broker_firm, broker_email: f.broker_email,
      property_address: f.property_address, rentable_sf: n(f.rentable_sf), commercial_sf: n(f.commercial_sf),
      loi_date: f.loi_date || todayISO(),
    }
  }

  function docInput(): LoiDocInput | null {
    if (price == null || price <= 0) return null
    return {
      propertyName: deal!.name, city: deal!.city, state: deal!.state, units: deal!.units,
      price, earnest: earnest ?? 0, ddDays: num(f.dd_days) ?? 0, closeDays: num(f.close_days) ?? 0,
      terms: terms(),
    }
  }

  function payload(): Partial<DealOffer> | null {
    if (price == null || price <= 0) { toast('Enter an offer price', { tone: 'error' }); return null }
    return {
      price, earnest_money: earnest, dd_days: num(f.dd_days), close_days: num(f.close_days),
      loi_terms: terms() as unknown as Json,
    }
  }

  async function save(): Promise<string | null> {
    const p = payload()
    if (!p) return null
    setSaving(true)
    let offerId = offer?.id ?? null
    if (offerId) {
      const { error } = await supabase.from('deal_offers').update(p).eq('id', offerId)
      if (error) { setSaving(false); toast('Could not save the terms', { tone: 'error' }); return null }
    } else {
      const { data, error } = await supabase.from('deal_offers')
        .insert({ ...p, deal_id: deal!.id, price: p.price as number, status: 'draft', created_by: userId })
        .select('id').single()
      if (error || !data) { setSaving(false); toast('Could not save the terms', { tone: 'error' }); return null }
      offerId = data.id
    }
    setSaving(false)
    return offerId
  }

  async function onSave() {
    if (await save()) { toast('Terms saved'); await load() }
  }

  async function download() {
    const x = docInput()
    if (!x) { toast('Enter an offer price', { tone: 'error' }); return }
    if (!(await save())) return
    const bytes = buildLoiDocx(x)
    const blob = new Blob([bytes as BlobPart], { type: DOCX_MIME })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = loiFileName(deal!.name, x.terms.loi_date)
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    toast('Word LOI downloaded to proof and send')
    await load()
  }

  async function markSent() {
    if (!window.confirm('Mark this LOI as sent? Do this after you have sent it to the broker yourself. Nothing is emailed.')) return
    const offerId = await save()
    if (!offerId) return
    setSaving(true)
    const now = new Date().toISOString()
    const { error } = await supabase.from('deal_offers').update({ status: 'sent', sent_at: now, offer_date: todayISO() }).eq('id', offerId)
    if (error) { setSaving(false); toast('Could not mark it sent', { tone: 'error' }); return }
    await supabase.from('crm_activities').insert({
      deal_id: deal!.id, contact_id: deal!.broker?.id ?? null, kind: 'loi_sent', direction: 'out',
      occurred_at: now, subject: `LOI at ${money(price)}`, source: 'manual', created_by: userId,
    })
    if (['new', 'screening', 'underwriting'].includes(deal!.stage)) {
      await supabase.from('deals').update({ stage: 'offer' }).eq('id', deal!.id)
    }
    setSaving(false)
    toast('Marked as sent and logged with the broker')
    await load()
  }

  const preview = (() => {
    const x = docInput()
    return x ? loiParagraphs(x) : []
  })()

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <Link href={`/acquisitions/deals/${deal.id}`} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
          <ArrowLeft size={12} />Back to the deal
        </Link>
        <div className="flex gap-2">
          <button onClick={() => void onSave()} disabled={saving} className="btn-secondary"><Save size={14} />Save terms</button>
          <button onClick={() => void download()} disabled={saving} className="btn-primary"><FileDown size={14} />Download Word</button>
          {!sent && <button onClick={() => void markSent()} disabled={saving} className="btn-secondary"><Check size={14} />Mark as sent</button>}
        </div>
      </div>

      <section className="card p-5 mb-5 space-y-4">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Terms</h2>
          <div className="text-xs text-slate-500">
            Ask {money(deal.asking_price)} · Max at the hurdle {money(deal.max_price)}
            {uw?.reviewed_at && <> · Underwrite reviewed {formatDate(uw.reviewed_at.slice(0, 10))}</>}
            {vsMax != null && vsMax > 1 && <span className="text-red-600"> · This price is over our max</span>}
            {sent && offer?.sent_at && <span className="text-green-700"> · Sent {formatDate(offer.sent_at.slice(0, 10))}</span>}
          </div>
        </div>

        <Group title="To">
          <Field label="Broker"><input value={f.broker_name} onChange={set('broker_name')} className="input" /></Field>
          <Field label="Firm"><input value={f.broker_firm} onChange={set('broker_firm')} className="input" /></Field>
          <Field label="Broker email"><input value={f.broker_email} onChange={set('broker_email')} className="input" /></Field>
          <Field label="Letter date"><input type="date" value={f.loi_date} onChange={set('loi_date')} className="input" /></Field>
        </Group>

        <Group title="Property">
          <Field label="Street address"><input value={f.property_address} onChange={set('property_address')} className="input" /></Field>
          <Field label="Rentable SF"><input value={String(f.rentable_sf || '')} onChange={set('rentable_sf')} className="input" inputMode="numeric" /></Field>
          <Field label="Commercial SF"><input value={String(f.commercial_sf || '')} onChange={set('commercial_sf')} className="input" inputMode="numeric" /></Field>
        </Group>

        <Group title="Price and timing">
          <Field label="Price"><input value={f.price} onChange={set('price')} className="input" inputMode="numeric" /></Field>
          <Field label="Earnest money"><input value={f.earnest} onChange={set('earnest')} className="input" inputMode="numeric" /></Field>
          <Field label="Study period days"><input value={f.dd_days} onChange={set('dd_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Close, days after study"><input value={f.close_days} onChange={set('close_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Seller PSA, business days"><input value={String(f.psa_days)} onChange={set('psa_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Earnest money, business days"><input value={String(f.em_days)} onChange={set('em_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Exhibit A, business days"><input value={String(f.seller_docs_days)} onChange={set('seller_docs_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Countersign within, days"><input value={String(f.response_days)} onChange={set('response_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Extension days (0 for none)"><input value={String(f.extension_days)} onChange={set('extension_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Extension deposit (0 = same)"><input value={String(f.extension_deposit)} onChange={set('extension_deposit')} className="input" inputMode="numeric" /></Field>
        </Group>

        <Group title="Buyer and signers">
          <Field label="Buyer"><input value={f.buyer_entity} onChange={set('buyer_entity')} className="input" /></Field>
          <Field label="Signer"><input value={f.signer_name} onChange={set('signer_name')} className="input" /></Field>
          <Field label="Signer title"><input value={f.signer_title} onChange={set('signer_title')} className="input" /></Field>
          <Field label="Co-buyer"><input value={f.co_buyer_entity} onChange={set('co_buyer_entity')} className="input" placeholder="None" /></Field>
          <Field label="Co-buyer signer"><input value={f.co_signer_name} onChange={set('co_signer_name')} className="input" /></Field>
          <Field label="Co-buyer signer title"><input value={f.co_signer_title} onChange={set('co_signer_title')} className="input" /></Field>
        </Group>

        <Field label="Exclusivity runs">
          <input value={f.exclusivity} onChange={set('exclusivity')} className="input" />
        </Field>
        <Field label="Added sections (Title: text, one per paragraph, e.g. a loan assumption)">
          <textarea value={f.extra_terms} onChange={set('extra_terms')} className="input min-h-[80px]" />
        </Field>
        <p className="text-xs text-slate-500">
          Defaults come from the LOI section of the Buy box page. Saving keeps these terms on this offer only.
          The Word file is a draft: proof it, send it to the broker yourself, then mark it sent here.
        </p>
      </section>

      <section className="bg-white border border-slate-200 rounded-lg p-8 text-[13px] leading-relaxed text-slate-800">
        <div className="text-xs uppercase tracking-wide text-slate-500 mb-4">Preview of the Word LOI</div>
        {preview.length === 0 && <div className="text-sm text-slate-400">Enter a price to see the letter.</div>}
        {preview.map((p, i) => {
          if (p.kind === 'break') return <hr key={i} className="my-6 border-slate-200" />
          const runs = p.runs.map((r, j) => <span key={j} className={r.bold ? 'font-semibold' : undefined}>{r.text}</span>)
          if (p.kind === 'bullet') return <div key={i} className="pl-6 -indent-3 mb-1">• {runs}</div>
          return <p key={i} className={p.align === 'center' ? 'text-center mb-3' : 'mb-3'}>{runs}</p>
        })}
      </section>
    </div>
  )
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-500 mb-1.5">{title}</div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">{children}</div>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="label">{label}</label>{children}</div>
}
