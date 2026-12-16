'use client'

// IC memo: one printable page per deal, built from what's already on
// the deal (facts, investment case, current underwriting, screen,
// comps, debt quotes, equity raise, key dates, documents, checklist and
// the latest IC decision). Ink-conscious: white page, thin rules, no
// filled bands. Equity shows totals only, never investor names, so the
// memo can go to a lender or partner without editing.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { useParams } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealChecklistItem, DealComp, DealContact, DealDocument, DealIcReview, DealLoanQuote, DealUnderwriting } from '@/lib/supabase/types'
import { formatCurrency, formatDate } from '@/lib/utils'
import { CompTable, compAverages } from '@/components/acquisitions/deal-room'
import type { UwInputs, UwOutputs } from '@/lib/acquisitions/underwriting'
import type { ScreenResult } from '@/lib/acquisitions/screen'
import { CORE_DOCS, DOC_TYPES, IC_DECISIONS, KEY_DATES, LOAN_TYPES, STAGE_LABEL, labelOf } from '@/lib/acquisitions/vocab'
import { ArrowLeft, Printer } from 'lucide-react'

type Loaded = {
  deal: Deal & { broker: { full_name: string; crm_organizations: { name: string } | null } | null }
  uw: DealUnderwriting | null
  comps: DealComp[]
  quotes: DealLoanQuote[]
  capital: Pick<DealContact, 'role' | 'commitment' | 'commitment_status'>[]
  docs: DealDocument[]
  checklist: Pick<DealChecklistItem, 'done_at'>[]
  ic: DealIcReview | null
}

const pct = (n: number | null | undefined, d = 2) => (n == null || !Number.isFinite(n) ? '—' : `${n.toFixed(d)}%`)
const money = (n: number | null | undefined) => (n == null || !Number.isFinite(n) ? '—' : formatCurrency(Math.round(n)))

export default function IcMemoPage() {
  const { id } = useParams<{ id: string }>()
  const supabase = useMemo(() => createClient(), [])
  const [data, setData] = useState<Loaded | null>(null)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    void (async () => {
      const [d, uw, comps, quotes, capital, docs, checklist, ic] = await Promise.all([
        supabase.from('deals').select('*, broker:crm_contacts!deals_broker_id_fkey(full_name, crm_organizations(name))').eq('id', id).maybeSingle(),
        supabase.from('deal_underwritings').select('*').eq('deal_id', id).eq('is_current', true).maybeSingle(),
        supabase.from('deal_comps').select('*').eq('deal_id', id).order('kind').order('created_at'),
        supabase.from('deal_loan_quotes').select('*').eq('deal_id', id).neq('status', 'declined').order('quoted_on', { ascending: false }),
        supabase.from('deal_contacts').select('role, commitment, commitment_status').eq('deal_id', id).in('role', ['equity_partner', 'investor']),
        supabase.from('deal_documents').select('*').eq('deal_id', id),
        supabase.from('deal_checklist_items').select('done_at').eq('deal_id', id),
        supabase.from('deal_ic_reviews').select('*').eq('deal_id', id).order('review_date', { ascending: false }).limit(1),
      ])
      if (!d.data) { setMissing(true); return }
      setData({
        deal: d.data as unknown as Loaded['deal'],
        uw: (uw.data ?? null) as DealUnderwriting | null,
        comps: (comps.data ?? []) as DealComp[],
        quotes: (quotes.data ?? []) as DealLoanQuote[],
        capital: (capital.data ?? []) as Loaded['capital'],
        docs: (docs.data ?? []) as DealDocument[],
        checklist: (checklist.data ?? []) as Loaded['checklist'],
        ic: ((ic.data ?? [])[0] ?? null) as DealIcReview | null,
      })
    })()
  }, [supabase, id])

  if (missing) return <div className="p-6 text-sm text-slate-500">This deal doesn&apos;t exist or was deleted.</div>
  if (!data) return <div className="p-6 text-sm text-slate-400">Loading…</div>

  const { deal, uw, comps, quotes, capital, docs, checklist, ic } = data
  const inp = (uw?.inputs ?? null) as Partial<UwInputs> | null
  const out = (uw?.outputs ?? null) as Partial<UwOutputs> | null
  const price = uw?.purchase_price ?? deal.asking_price
  const closing = price != null && inp?.closing_cost_pct != null ? price * inp.closing_cost_pct / 100 : null
  const capex = inp?.upfront_capex ?? null
  const totalUses = price != null ? price + (closing ?? 0) + (capex ?? 0) : null
  const screen = deal.screen as unknown as ScreenResult | null
  const { sales, rents, ppu, cap, rent } = compAverages(comps)
  const sum = (s: string[]) => capital.filter(c => c.commitment_status && s.includes(c.commitment_status)).reduce((a, c) => a + (c.commitment ?? 0), 0)
  const committed = sum(['committed', 'funded'])
  const funded = sum(['funded'])
  const soft = sum(['soft_circled'])
  const equityTarget = deal.equity_target ?? deal.equity_required ?? out?.equity_required ?? null
  const received = docs.filter(d => d.status !== 'requested')
  const done = checklist.filter(c => c.done_at).length

  return (
    <div className="p-4 sm:p-6 max-w-4xl mx-auto print:p-0 print:max-w-none">
      <div className="flex items-center justify-between mb-4 print:hidden">
        <Link href={`/acquisitions/deals/${deal.id}`} className="text-xs text-slate-500 hover:text-slate-800 flex items-center gap-1">
          <ArrowLeft size={12} />Back to the deal
        </Link>
        <button onClick={() => window.print()} className="btn-secondary"><Printer size={14} />Print or save as PDF</button>
      </div>

      <article className="bg-white border border-slate-200 rounded-lg p-8 print:border-0 print:p-0 text-[13px] leading-relaxed text-slate-800 space-y-5">
        <header className="border-b border-slate-300 pb-3">
          <div className="text-xs uppercase tracking-wide text-slate-500">Investment committee memo</div>
          <h1 className="text-xl font-semibold text-slate-900">{deal.name}</h1>
          <div className="text-xs text-slate-500">
            {[deal.address, deal.city, deal.state].filter(Boolean).join(', ') || 'No address'}
            {' · '}{STAGE_LABEL[deal.stage]}{' · '}Prepared {formatDate(new Date().toISOString().slice(0, 10))}
          </div>
        </header>

        <Section title="The deal">
          <Grid items={[
            ['Units', deal.units?.toString() ?? '—'],
            ['Year built', deal.year_built?.toString() ?? '—'],
            ['Asking price', money(deal.asking_price)],
            ['Price per door', money(deal.price_per_unit)],
            ['Underwritten price', money(uw?.purchase_price)],
            ['Market', deal.market ?? '—'],
            ['Broker', deal.broker ? `${deal.broker.full_name}${deal.broker.crm_organizations ? `, ${deal.broker.crm_organizations.name}` : ''}` : '—'],
            ['Hold', deal.hold_years ? `${deal.hold_years} years` : '—'],
          ]} />
        </Section>

        <Section title="Thesis"><Prose text={deal.thesis} /></Section>
        <Section title="Business plan"><Prose text={deal.business_plan} /></Section>
        <Section title="Risks and mitigants"><Prose text={deal.risks} /></Section>

        <Section title={`Underwriting${uw ? ` (${uw.label ?? uw.kind}, ${formatDate(uw.created_at.slice(0, 10))})` : ''}`}>
          {!uw ? <Empty>No current underwriting on the deal.</Empty> : (
            <div className="grid grid-cols-2 gap-6">
              <div>
                <Grid cols={1} items={[
                  ['Year 2 cash-on-cash', pct(uw.year2_coc)],
                  ['Going-in cap', pct(uw.going_in_cap)],
                  ['Year 2 DSCR', uw.dscr != null ? `${uw.dscr.toFixed(2)}x` : '—'],
                  ['NOI year 1 / year 2', `${money(uw.noi_y1)} / ${money(uw.noi_y2)}`],
                  ['Breakeven occupancy', pct(out?.breakeven_occupancy, 1)],
                  ['Max price at hurdle', money(out?.max_price_at_hurdle)],
                  ...(uw.irr != null ? [['IRR', pct(uw.irr)] as [string, string]] : []),
                  ...(uw.equity_multiple != null ? [['Equity multiple', `${uw.equity_multiple.toFixed(2)}x`] as [string, string]] : []),
                ]} />
                {inp && (
                  <p className="text-xs text-slate-500 mt-2">
                    Assumes {money(inp.avg_rent)}/mo in-place rent, {pct(inp.vacancy_pct, 1)} vacancy,
                    {' '}{inp.opex_annual ? `${money(inp.opex_annual)} opex` : `${pct(inp.opex_ratio_pct, 0)} expense ratio`},
                    {' '}{pct(inp.ltv_pct, 0)} LTV at {pct(inp.rate_pct)}, {inp.rent_growth_pct ?? '—'}% rent growth.
                  </p>
                )}
              </div>
              <div>
                <div className="text-xs font-medium text-slate-600 mb-1">Sources and uses</div>
                <table className="w-full text-xs">
                  <tbody className="divide-y divide-slate-100">
                    <Tr l="Purchase price" r={money(price)} />
                    <Tr l="Closing costs" r={money(closing)} />
                    <Tr l="Upfront capex" r={money(capex)} />
                    <Tr l="Total uses" r={money(totalUses)} strong />
                    <Tr l="Senior loan" r={money(out?.loan_amount)} />
                    <Tr l="Equity" r={money(out?.equity_required ?? uw.equity_required)} />
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </Section>

        <Section title="Buy-box screen">
          {!screen || screen.boxes.length === 0 ? <Empty>Not screened.</Empty> : (
            <ul className="space-y-1">
              {screen.boxes.map(b => (
                <li key={b.box}>
                  <span className="font-medium">{b.box}:</span> {b.fit === 'fit' ? 'fits' : b.fit === 'near' ? 'near miss' : b.fit === 'miss' ? 'misses' : 'not enough data'}
                  <span className="text-slate-500"> — {b.checks.map(c => `${c.ok === true ? '✓' : c.ok === false ? '✗' : '?'} ${c.detail}`).join('; ')}</span>
                </li>
              ))}
            </ul>
          )}
        </Section>

        <Section title="Comps">
          {comps.length === 0 ? <Empty>No comps on the deal.</Empty> : (
            <div className="space-y-3">
              {sales.length > 0 && <>
                <p className="text-xs text-slate-600">
                  {sales.length} sale{sales.length === 1 ? '' : 's'}: average {money(ppu)}/door{cap != null ? `, ${cap.toFixed(2)}% cap` : ''}.
                  {' '}This deal: {money(deal.price_per_unit)}/door{uw?.going_in_cap != null ? `, ${uw.going_in_cap.toFixed(2)}% cap` : ''}.
                </p>
                <CompTable rows={sales} kind="sale" />
              </>}
              {rents.length > 0 && <>
                <p className="text-xs text-slate-600">
                  {rents.length} rent comp{rents.length === 1 ? '' : 's'}: average {money(rent)}/mo. This deal in place: {money(inp?.avg_rent)}/mo.
                </p>
                <CompTable rows={rents} kind="rent" />
              </>}
            </div>
          )}
        </Section>

        <Section title="Debt">
          {quotes.length === 0 ? <Empty>No lender quotes yet.</Empty> : (
            <table className="w-full text-xs">
              <thead><tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-1 font-medium">Lender</th><th className="py-1 font-medium text-right">Amount</th>
                <th className="py-1 font-medium text-right">LTV</th><th className="py-1 font-medium text-right">Rate</th>
                <th className="py-1 font-medium text-right">IO / amort / term</th><th className="py-1 font-medium pl-3">Status</th>
              </tr></thead>
              <tbody className="divide-y divide-slate-100">
                {quotes.map(q => (
                  <tr key={q.id}>
                    <td className="py-1">{q.lender_name ?? labelOf(LOAN_TYPES, q.loan_type)}</td>
                    <td className="py-1 text-right">{money(q.loan_amount)}</td>
                    <td className="py-1 text-right">{q.ltv_pct != null ? `${q.ltv_pct}%` : '—'}</td>
                    <td className="py-1 text-right">{q.rate_pct != null ? `${q.rate_pct}%${q.rate_type ? ` ${q.rate_type}` : ''}` : '—'}</td>
                    <td className="py-1 text-right">{q.io_months ?? 0} mo / {q.amort_years ?? '—'} yr / {q.term_years ?? '—'} yr</td>
                    <td className="py-1 pl-3">{q.status.replace('_', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Section>

        <Section title="Equity">
          <Grid items={[
            ['Equity needed', money(equityTarget)],
            ['Committed', money(committed)],
            ['Soft-circled', money(soft)],
            ['Funded', money(funded)],
            ['Still to raise', equityTarget != null ? money(Math.max(0, equityTarget - committed)) : '—'],
            ['Investors in the raise', capital.filter(c => c.commitment_status && c.commitment_status !== 'declined').length.toString()],
          ]} />
        </Section>

        <Section title="Key dates and diligence">
          <Grid items={[
            ...KEY_DATES.map(k => [k.label, deal[k.key] ? formatDate(deal[k.key] as string) : '—'] as [string, string]),
            ['Earnest money', money(deal.earnest_money)],
            ['Checklist', checklist.length ? `${done} of ${checklist.length} done` : 'Not started'],
          ]} />
          <p className="text-xs text-slate-600 mt-2">
            Core documents: {CORE_DOCS.map(c => `${c.short} ${received.some(d => d.doc_type === c.value) ? '✓' : '✗'}`).join(' · ')}.
            {received.length > 0 && <> Also on file: {Array.from(new Set(received.filter(d => !CORE_DOCS.some(c => c.value === d.doc_type)).map(d => labelOf(DOC_TYPES, d.doc_type)))).join(', ') || 'nothing else'}.</>}
          </p>
        </Section>

        <Section title="Investment committee">
          {!ic ? <Empty>No decision recorded yet.</Empty> : (
            <p>
              {formatDate(ic.review_date)}: <span className="font-medium">{labelOf(IC_DECISIONS, ic.decision)}</span>
              {ic.max_price != null && <> up to {money(ic.max_price)}</>}
              {ic.conditions && <>. Conditions: {ic.conditions}</>}
            </p>
          )}
          <div className="grid grid-cols-3 gap-6 mt-6 text-xs text-slate-500">
            {['Approved', 'Approved with conditions', 'Declined'].map(l => (
              <div key={l}><div className="border-b border-slate-300 h-6" /><div className="mt-1">{l} — initials and date</div></div>
            ))}
          </div>
        </Section>
      </article>
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="break-inside-avoid">
      <h2 className="text-sm font-semibold text-slate-900 border-b border-slate-200 pb-1 mb-2">{title}</h2>
      {children}
    </section>
  )
}
function Grid({ items, cols = 2 }: { items: [string, string][]; cols?: 1 | 2 }) {
  return (
    <dl className={cols === 1 ? 'space-y-0.5' : 'grid grid-cols-2 gap-x-6 gap-y-0.5'}>
      {items.map(([k, v]) => (
        <div key={k} className="flex justify-between gap-3 text-xs">
          <dt className="text-slate-500">{k}</dt><dd className="text-slate-800 text-right">{v}</dd>
        </div>
      ))}
    </dl>
  )
}
function Tr({ l, r, strong }: { l: string; r: string; strong?: boolean }) {
  return <tr><td className={strong ? 'py-0.5 font-medium' : 'py-0.5 text-slate-600'}>{l}</td><td className={strong ? 'py-0.5 text-right font-medium' : 'py-0.5 text-right'}>{r}</td></tr>
}
function Prose({ text }: { text: string | null }) {
  return text ? <p className="whitespace-pre-wrap">{text}</p> : <Empty>Not written yet. Add it on the deal page.</Empty>
}
function Empty({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-slate-400">{children}</p>
}
