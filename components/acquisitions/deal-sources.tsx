'use client'

// Where a deal came from: one row per time it reached us (a broker's
// email, the listing digest, a call). When two brokers send the same
// property, it stays one deal with two sources here.

import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { createClient } from '@/lib/supabase/client'
import type { DealSourceRow } from '@/lib/supabase/types'
import { formatCurrency, formatDate } from '@/lib/utils'
import { DEAL_SOURCES, labelOf } from '@/lib/acquisitions/vocab'
import { ExternalLink } from 'lucide-react'

type Row = DealSourceRow & { broker: { id: string; full_name: string } | null }

export function DealSourcesSection({ dealId }: { dealId: string }) {
  const supabase = useMemo(() => createClient(), [])
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    void (async () => {
      const { data, error } = await supabase.from('deal_sources')
        .select('*, broker:crm_contacts!deal_sources_broker_id_fkey(id, full_name)')
        .eq('deal_id', dealId).order('received_at', { ascending: false })
      setRows(error ? [] : ((data ?? []) as unknown as Row[]))
    })()
  }, [supabase, dealId])

  if (!rows || rows.length === 0) return null

  return (
    <section className="card p-4 space-y-2">
      <h2 className="text-sm font-semibold text-slate-900">How it reached us{rows.length > 1 ? ` (${rows.length})` : ''}</h2>
      <ul className="space-y-2">
        {rows.map(r => (
          <li key={r.id} className="text-xs text-slate-600">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="font-medium text-slate-700">{labelOf(DEAL_SOURCES, r.source)}</span>
              <span>· {formatDate(r.received_at.slice(0, 10))}</span>
              {r.asking_price != null && <span>· {formatCurrency(r.asking_price)}</span>}
              {r.listing_url && /^https?:\/\//.test(r.listing_url) && (
                <a href={r.listing_url} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-blue-600" aria-label="Open listing">
                  <ExternalLink size={11} />
                </a>
              )}
            </div>
            {r.broker && <Link href={`/acquisitions/contacts/${r.broker.id}`} className="text-blue-600 hover:underline">{r.broker.full_name}</Link>}
            {r.subject && <div className="text-slate-500 truncate">{r.subject}</div>}
          </li>
        ))}
      </ul>
    </section>
  )
}
