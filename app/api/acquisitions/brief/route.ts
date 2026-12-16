import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { Resend } from 'resend'
import { getSessionUser, isCronRequest, unauthorized } from '@/lib/api-auth'
import { briefHtml, briefSubject, buildBrief, type BriefContact, type BriefDeal } from '@/lib/acquisitions/brief'
import { readCadenceDefaults } from '@/lib/acquisitions/cadence'
import { readLoiDefaults } from '@/lib/acquisitions/loi'
import type { DealOffer, DealUnderwriting } from '@/lib/supabase/types'

// Morning acquisitions brief, emailed to DIGEST_EMAIL.
//
// No schedule is set: the digest's cron is on hold, so this one isn't
// added to vercel.json either. To run it each weekday at 7 AM Mountain,
// add to vercel.json "crons":
//   { "path": "/api/acquisitions/brief", "schedule": "0 14 * * 1-5" }
//
//  GET  — Vercel Cron only (Bearer CRON_SECRET)
//  POST — cron, or a signed-in session. The Inbox page only ever calls
//         POST ?preview=1, which returns the subject and HTML and sends
//         nothing. It only ever goes to our own address, never to brokers.

const RECIPIENT = process.env.DIGEST_EMAIL ?? 'nick@c2cpllc.com'
const FROM = 'C2 Capital Acquisitions <digest@c2capital.co>'
const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? 'https://fictional-palm-tree-ebon.vercel.app'

export const maxDuration = 60

export async function GET(req: NextRequest) {
  if (!isCronRequest(req)) return unauthorized()
  return run(false)
}

export async function POST(req: NextRequest) {
  if (!isCronRequest(req) && !(await getSessionUser())) return unauthorized()
  return run(req.nextUrl.searchParams.get('preview') === '1')
}

async function run(preview: boolean) {
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!)
  const [d, o, u, c, s, cd] = await Promise.all([
    supabase.from('deals').select('*, broker:crm_contacts!deals_broker_id_fkey(full_name)')
      .in('stage', ['new', 'screening', 'underwriting', 'offer']),
    supabase.from('deal_offers').select('deal_id, status'),
    supabase.from('deal_underwritings').select('deal_id, kind, status').in('kind', ['full', 'ic']),
    supabase.from('crm_contacts').select('id, full_name, types, cadence_days, last_contact_at, created_at')
      .overlaps('types', ['broker', 'investor', 'equity_partner', 'lender']),
    supabase.from('acq_settings').select('value').eq('key', 'loi_defaults').maybeSingle(),
    supabase.from('acq_settings').select('value').eq('key', 'cadence_defaults').maybeSingle(),
  ])
  if (d.error || u.error) return NextResponse.json({ error: 'Could not read deals' }, { status: 500 })

  const cadence = readCadenceDefaults(cd.data?.value)
  const brief = buildBrief(
    (d.data ?? []) as unknown as BriefDeal[],
    (o.data ?? []) as Pick<DealOffer, 'deal_id' | 'status'>[],
    (u.data ?? []) as Pick<DealUnderwriting, 'deal_id' | 'kind' | 'status'>[],
    (c.data ?? []) as BriefContact[],
    cadence,
  )
  const html = briefHtml(brief, APP_URL, readLoiDefaults(s.data?.value).price_round_to, cadence)
  const subject = briefSubject(brief)
  if (preview) return NextResponse.json({ subject, html })

  if (!process.env.RESEND_API_KEY) return NextResponse.json({ error: 'Email is not set up' }, { status: 500 })
  const resend = new Resend(process.env.RESEND_API_KEY)
  const { error } = await resend.emails.send({ from: FROM, to: RECIPIENT, subject, html })
  if (error) return NextResponse.json({ error: `Email failed: ${error.message}` }, { status: 502 })
  return NextResponse.json({ success: true, subject, to: RECIPIENT })
}
