'use client'

// LOI: a printable, non-binding letter of intent built from the deal's
// latest draft (or sent) offer and the LOI defaults on the Buy box page.
// The terms form sits above the letter and hides on print. Ink-conscious:
// white page, thin rules, no filled bands. Signature lines stay blank so
// the letter is signed by hand or in a signing tool, never by the app.
//
// "Mark as sent" records the offer as sent, logs an "LOI sent" activity
// against the broker and moves the deal to the Offer stage. It sends
// nothing itself.

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { addDays, format } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealOffer, Json } from '@/lib/supabase/types'
import { formatCurrency, formatDate, todayISO } from '@/lib/utils'
import { toast } from '@/components/ui/toast'
import {
  earnestFor, loadLoiDefaults, offerPriceFor, readLoiTerms, type LoiTerms,
} from '@/lib/acquisitions/loi'
import { ArrowLeft, Check, Printer, Save } from 'lucide-react'

type DealRow = Deal & { broker: { id: string; full_name: string; crm_organizations: { name: string } | null } | null }

type Form = {
  price: string
  earnest: string
  dd_days: string
  close_days: string
} & LoiTerms

const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : formatCurrency(Math.round(n)))
const num = (s: string) => { const n = Number(s.replace(/[$,\s]/g, '')); return Number.isFinite(n) && s.trim() !== '' ? n : null }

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
  const [form, setForm] = useState<Form | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [missing, setMissing] = useState(false)
  const [saving, setSaving] = useState(false)

  const load = useCallback(async () => {
    const [d, o, loi, auth] = await Promise.all([
      supabase.from('deals').select('*, broker:crm_contacts!deals_broker_id_fkey(id, full_name, crm_organizations(name))').eq('id', id).maybeSingle(),
      supabase.from('deal_offers').select('*').eq('deal_id', id).in('status', ['draft', 'sent', 'countered'])
        .order('created_at', { ascending: false }).limit(1),
      loadLoiDefaults(supabase),
      supabase.auth.getUser(),
    ])
    if (!d.data) { setMissing(true); return }
    const dl = d.data as unknown as DealRow
    const of = ((o.data ?? [])[0] ?? null) as DealOffer | null
    setDeal(dl)
    setOffer(of)
    setUserId(auth.data.user?.id ?? null)
    const terms = readLoiTerms(of?.loi_terms, loi)
    const price = of?.price ?? offerPriceFor(dl.max_price, dl.asking_price, loi.price_round_to) ?? dl.asking_price ?? null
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

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm(f => (f ? { ...f, [k]: e.target.value } : f))

  const price = num(form.price)
  const earnest = num(form.earnest)
  const sent = offer?.status === 'sent' || offer?.status === 'countered'
  const letterDate = offer?.sent_at ? offer.sent_at.slice(0, 10) : todayISO()
  const expires = format(addDays(new Date(`${letterDate}T12:00:00`), form.response_days || 0), 'yyyy-MM-dd')
  const propertyLine = [deal.address, deal.city, deal.state, deal.zip].filter(Boolean).join(', ')
  const brokerLine = deal.broker ? `${deal.broker.full_name}${deal.broker.crm_organizations ? `, ${deal.broker.crm_organizations.name}` : ''}` : null
  const vsMax = price != null && deal.max_price ? price / deal.max_price : null

  function payload(): Partial<DealOffer> | null {
    if (price == null || price <= 0) { toast('Enter an offer price', { tone: 'error' }); return null }
    const terms: LoiTerms = {
      buyer_entity: form!.buyer_entity, financing_days: Number(form!.financing_days) || 0,
      response_days: Number(form!.response_days) || 0, signer_name: form!.signer_name,
      signer_title: form!.signer_title, extra_terms: form!.extra_terms,
    }
    return {
      price, earnest_money: earnest, dd_days: num(form!.dd_days), close_days: num(form!.close_days),
      loi_terms: terms as unknown as Json,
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

  async function markSent() {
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

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto print:p-0 print:max-w-none">
      <div className="flex items-center justify-between mb-4 print:hidden flex-wrap gap-2">
        <Link href={`/acquisitions/deals/${deal.id}`} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
          <ArrowLeft size={12} />Back to the deal
        </Link>
        <div className="flex gap-2">
          <button onClick={() => void onSave()} disabled={saving} className="btn-secondary"><Save size={14} />Save terms</button>
          <button onClick={() => window.print()} className="btn-secondary"><Printer size={14} />Print or save as PDF</button>
          {!sent && <button onClick={() => void markSent()} disabled={saving} className="btn-primary"><Check size={14} />Mark as sent</button>}
        </div>
      </div>

      <section className="card p-5 mb-5 print:hidden space-y-4">
        <div className="flex items-baseline justify-between flex-wrap gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Terms</h2>
          <div className="text-xs text-slate-500">
            Ask {money(deal.asking_price)} · Our max at the hurdle {money(deal.max_price)}
            {vsMax != null && vsMax > 1 && <span className="text-red-600"> · This price is over our max</span>}
            {sent && offer?.sent_at && <span className="text-green-700"> · Sent {formatDate(offer.sent_at.slice(0, 10))}</span>}
          </div>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Field label="Price"><input value={form.price} onChange={set('price')} className="input" inputMode="numeric" /></Field>
          <Field label="Earnest money"><input value={form.earnest} onChange={set('earnest')} className="input" inputMode="numeric" /></Field>
          <Field label="Due diligence days"><input value={form.dd_days} onChange={set('dd_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Close, days after DD"><input value={form.close_days} onChange={set('close_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Financing days"><input value={String(form.financing_days)} onChange={set('financing_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Seller response days"><input value={String(form.response_days)} onChange={set('response_days')} className="input" inputMode="numeric" /></Field>
          <Field label="Signer"><input value={form.signer_name} onChange={set('signer_name')} className="input" /></Field>
          <Field label="Signer title"><input value={form.signer_title} onChange={set('signer_title')} className="input" /></Field>
        </div>
        <Field label="Buyer"><input value={form.buyer_entity} onChange={set('buyer_entity')} className="input" /></Field>
        <Field label="Other terms (one per line)">
          <textarea value={form.extra_terms} onChange={set('extra_terms')} className="input min-h-[70px]" />
        </Field>
        <p className="text-xs text-slate-500">
          Defaults come from the LOI section of the Buy box page. Saving keeps these terms on this offer only.
        </p>
      </section>

      <article className="bg-white border border-slate-200 rounded-lg p-10 print:border-0 print:p-0 text-[13px] leading-relaxed text-slate-800 space-y-4">
        <header className="border-b border-slate-300 pb-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Letter of intent</div>
          <h1 className="text-lg font-semibold text-slate-900">{deal.name}</h1>
          <div className="text-xs text-slate-500">{formatDate(letterDate)}</div>
        </header>

        <p>
          {brokerLine ? <>To: Seller of {deal.name}, care of {brokerLine}</> : <>To: Seller of {deal.name}</>}
        </p>
        <p>
          This letter sets out the main terms on which {form.buyer_entity || 'the buyer'} (&ldquo;Buyer&rdquo;) would
          buy the property below. It is not binding on either party, except as stated under &ldquo;Not binding&rdquo;.
        </p>

        <table className="w-full border-collapse">
          <tbody>
            <Term label="Property">{deal.name}{propertyLine ? `, ${propertyLine}` : ''}{deal.units ? ` (${deal.units} units)` : ''}</Term>
            <Term label="Buyer">{form.buyer_entity}</Term>
            <Term label="Purchase price">{money(price)}{price && deal.units ? ` (${money(price / deal.units)} per unit)` : ''}, all cash at closing, subject to customary prorations.</Term>
            <Term label="Earnest money">{money(earnest)}, deposited with the title company within three business days after the purchase agreement is signed. It becomes non-refundable when due diligence ends, except for seller default or a failed closing condition.</Term>
            <Term label="Due diligence">{form.dd_days} days after Buyer receives the signed purchase agreement and the due diligence materials. Buyer may end the agreement for any reason during this period and receive the earnest money back.</Term>
            <Term label="Materials">Within three business days after signing: trailing 12-month and year-to-date operating statements, a current rent roll, leases, service contracts, the last two years&apos; tax bills, utility history, capital spending for the last three years, and any existing surveys, title policy and environmental or property condition reports.</Term>
            {Number(form.financing_days) > 0 && (
              <Term label="Financing">Buyer will have {form.financing_days} days after the agreement is signed to obtain a loan commitment on terms acceptable to Buyer.</Term>
            )}
            <Term label="Closing">{form.close_days} days after due diligence ends. Title, escrow and transfer costs split as customary in {deal.state || 'the property’s state'}.</Term>
            <Term label="Purchase agreement">Buyer will send a draft purchase agreement within ten business days after this letter is accepted.</Term>
            <Term label="Assignment">Buyer may assign its rights to an entity it controls or is affiliated with.</Term>
            {form.extra_terms.split('\n').map(t => t.trim()).filter(Boolean).map((t, i) => (
              <Term key={i} label={i === 0 ? 'Other' : ''}>{t}</Term>
            ))}
            <Term label="Not binding">This letter is a statement of intent only. Neither party is bound until a purchase agreement is signed by both. Seller agrees not to market the property to others for {form.response_days} days after accepting this letter, and both parties will keep these terms confidential.</Term>
            <Term label="Response">This offer expires at 5:00 PM on {formatDate(expires)} if not accepted in writing.</Term>
          </tbody>
        </table>

        <div className="grid grid-cols-2 gap-10 pt-8">
          <Sign heading="Buyer" lines={[form.buyer_entity, form.signer_name ? `${form.signer_name}${form.signer_title ? `, ${form.signer_title}` : ''}` : 'Name and title']} />
          <Sign heading="Accepted by Seller" lines={['Seller entity', 'Name and title']} />
        </div>
      </article>
    </div>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <div><label className="label">{label}</label>{children}</div>
}

function Term({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <tr className="align-top border-t border-slate-200">
      <td className="py-2 pr-4 w-36 text-xs font-medium text-slate-600">{label}</td>
      <td className="py-2">{children}</td>
    </tr>
  )
}

function Sign({ heading, lines }: { heading: string; lines: string[] }) {
  return (
    <div className="space-y-6">
      <div className="text-xs font-medium text-slate-600">{heading}</div>
      <div className="border-b border-slate-400 h-6" />
      {lines.map((l, i) => <div key={i} className="text-xs text-slate-600">{l}</div>)}
      <div className="text-xs text-slate-500">Date: ____________</div>
    </div>
  )
}
