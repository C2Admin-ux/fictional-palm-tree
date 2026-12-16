'use client'

// One line on the overview: how the inbox stands. Deals waiting on a
// look, those past the two-business-day decision, fits waiting to go to
// a full underwrite, deals ready for an LOI, and offers due this week.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { addDays, format } from 'date-fns'
import { createClient } from '@/lib/supabase/client'
import type { Deal, DealOffer, DealUnderwriting } from '@/lib/supabase/types'
import { cn, todayISO } from '@/lib/utils'
import { DECISION_DAYS, decisionLate, inInbox, isWatching, readyForLoi, triageUp } from '@/lib/acquisitions/inbox'
import { Inbox } from 'lucide-react'

export function InboxStrip() {
  const supabase = useMemo(() => createClient(), [])
  const [counts, setCounts] = useState<{ look: number; late: number; sendUp: number; ready: number; due: number } | null>(null)

  useEffect(() => {
    void (async () => {
      const [d, o, u] = await Promise.all([
        supabase.from('deals').select('*').in('stage', ['new', 'screening', 'underwriting', 'offer']),
        supabase.from('deal_offers').select('deal_id, status'),
        supabase.from('deal_underwritings').select('deal_id, kind, status').in('kind', ['full', 'ic']),
      ])
      if (d.error || u.error) return
      const uws = (u.data ?? []) as Pick<DealUnderwriting, 'deal_id' | 'kind' | 'status'>[]
      const deals = (d.data ?? []) as Deal[]
      const offers = (o.data ?? []) as Pick<DealOffer, 'deal_id' | 'status'>[]
      const today = todayISO()
      const week = format(addDays(new Date(), 7), 'yyyy-MM-dd')
      const look = deals.filter(x => inInbox(x, today) && x.buy_box_fit !== 'miss')
      setCounts({
        look: look.length,
        late: look.filter(x => decisionLate(x)).length,
        sendUp: deals.filter(x => triageUp(x) && !isWatching(x, today)).length,
        ready: deals.filter(x => !isWatching(x, today) && readyForLoi(x, uws, offers)).length,
        due: deals.filter(x => x.offers_due_date && x.offers_due_date >= today && x.offers_due_date <= week).length,
      })
    })()
  }, [supabase])

  if (!counts) return null
  const parts: { text: string; tone?: string; tab?: string }[] = [
    { text: `${counts.look} to look at` },
    ...(counts.late ? [{ text: `${counts.late} past ${DECISION_DAYS} business days`, tone: 'text-red-600' }] : []),
    { text: `${counts.sendUp} fit, waiting to go to a full underwrite`, tone: counts.sendUp ? 'text-amber-700' : undefined, tab: 'underwrite' },
    ...(counts.ready ? [{ text: `${counts.ready} ready for an LOI`, tone: 'text-green-700', tab: 'underwrite' }] : []),
    ...(counts.due ? [{ text: `${counts.due} with offers due this week`, tone: 'text-amber-700', tab: 'underwrite' }] : []),
  ]
  return (
    <div className="card px-4 py-3 flex items-center gap-2 flex-wrap text-sm">
      <Inbox size={14} className="text-slate-400" />
      <span className="font-medium text-slate-900">Inbox</span>
      {parts.map((p, i) => (
        <Link key={i} href={`/acquisitions/inbox${p.tab ? `?tab=${p.tab}` : ''}`} className={cn('hover:underline', p.tone ?? 'text-slate-600')}>
          {i > 0 && <span className="text-slate-300 mr-2">·</span>}{p.text}
        </Link>
      ))}
    </div>
  )
}
