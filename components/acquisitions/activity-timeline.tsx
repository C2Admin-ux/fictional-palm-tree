'use client'

// Newest-first list of CRM activity (emails, calls, meetings, tours,
// notes). Shows the deal and/or contact on each row unless the page is
// already about that deal or contact.

import Link from 'next/link'
import { format, parseISO } from 'date-fns'
import type { CrmActivity } from '@/lib/supabase/types'
import { ACTIVITY_KINDS, labelOf } from '@/lib/acquisitions/vocab'
import { Mail, Phone, Users, MapPin, MessageSquare, StickyNote, FileText, Send, ArrowDownLeft, ArrowUpRight } from 'lucide-react'

export type ActivityRow = CrmActivity & {
  deals?: { id: string; name: string } | null
  crm_contacts?: { id: string; full_name: string; crm_organizations: { name: string } | null } | null
}

export const ACTIVITY_SELECT = '*, deals(id, name), crm_contacts(id, full_name, crm_organizations(name))'

const ICON: Record<CrmActivity['kind'], typeof Mail> = {
  email: Mail, call: Phone, meeting: Users, tour: MapPin, text: MessageSquare,
  note: StickyNote, om_received: FileText, loi_sent: Send,
}

export function ActivityTimeline({ rows, hideDeal = false, hideContact = false, empty = 'Nothing logged yet' }: {
  rows: ActivityRow[]
  hideDeal?: boolean
  hideContact?: boolean
  empty?: string
}) {
  if (rows.length === 0) return <p className="text-sm text-slate-400 py-4">{empty}</p>
  return (
    <ul className="divide-y divide-slate-100">
      {rows.map(a => {
        const Icon = ICON[a.kind] ?? StickyNote
        return (
          <li key={a.id} className="py-3 flex gap-3">
            <div className="w-7 h-7 rounded-full border border-slate-200 flex items-center justify-center flex-shrink-0 text-slate-500">
              <Icon size={13} />
            </div>
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap text-xs text-slate-500">
                <span className="font-medium text-slate-700">{labelOf(ACTIVITY_KINDS, a.kind)}</span>
                {a.direction === 'in' && <span className="flex items-center gap-0.5"><ArrowDownLeft size={11} />from them</span>}
                {a.direction === 'out' && <span className="flex items-center gap-0.5"><ArrowUpRight size={11} />from us</span>}
                <span>{format(parseISO(a.occurred_at), 'MMM d, yyyy h:mm a')}</span>
                {!hideContact && a.crm_contacts && (
                  <Link href={`/acquisitions/contacts/${a.crm_contacts.id}`} className="text-blue-600 hover:underline">
                    {a.crm_contacts.full_name}{a.crm_contacts.crm_organizations ? `, ${a.crm_contacts.crm_organizations.name}` : ''}
                  </Link>
                )}
                {!hideDeal && a.deals && (
                  <Link href={`/acquisitions/deals/${a.deals.id}`} className="text-blue-600 hover:underline">{a.deals.name}</Link>
                )}
                {a.source !== 'manual' && <span className="badge border-slate-200 text-slate-400">{a.source}</span>}
              </div>
              {a.subject && <p className="text-sm text-slate-900 mt-0.5">{a.subject}</p>}
              {a.body && <p className="text-sm text-slate-600 mt-0.5 whitespace-pre-wrap">{a.body}</p>}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
