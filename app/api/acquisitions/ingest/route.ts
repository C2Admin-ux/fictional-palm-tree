import { NextRequest, NextResponse } from 'next/server'
import { isCronRequest, isValidCronToken, unauthorized } from '@/lib/api-auth'
import { createAdminClient } from '@/lib/supabase/server'
import { loadBuyBoxes, screenFields } from '@/lib/acquisitions/data'
import { ACTIVITY_KINDS, CONTACT_TYPES, DEAL_SOURCES, type ContactType } from '@/lib/acquisitions/vocab'

// Intake for the Acquisitions module: the door automations come in by.
// A Gmail Apps Script, a listing-digest parser or any later workflow
// POSTs here; nothing on this route sends mail or contacts anyone.
//
// Auth (fail closed, same as /api/calls/ingest): Authorization:
// Bearer CRON_SECRET, or `token` in the body equal to CRON_SECRET.
// Every request is rejected when CRON_SECRET is unset.
//
// Two kinds of item, both idempotent on external_id:
//
//   { type: 'activity', external_id, from_email, from_name?, contact_type?,
//     direction?, kind?, subject?, body?, occurred_at?, deal_id? }
//     → logs an email/call with a contact (broker, investor, equity
//       partner, lender…). The contact is matched on email, or added when
//       unknown with contact_type as its type (broker if not given).
//       → { activity_id, contact_id }
//
//   { type: 'listing', external_id, name, address?, city?, state?,
//     market?, units?, asking_price?, town_population?, listing_url?,
//     source?, broker_email?, broker_name?, notes? }
//     → adds a deal at New, screened against the buy box, linked to its
//       listing broker (matched or added as a contact, tagged broker).
//       → { deal_id, buy_box_fit, broker_id }
//
// Duplicate external_id → { duplicate: true, id } with status 200.
// Writing a row fires the acq_events outbox (deal.created,
// activity.logged), so downstream automations hook there, not here.

const MAX_PAYLOAD_BYTES = 100 * 1024
const MAX_BODY_CHARS = 20_000

type Admin = Awaited<ReturnType<typeof createAdminClient>>
type Payload = Record<string, unknown>

const str = (v: unknown, max = 500): string | null =>
  typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' ? Number(v.replace(/[$,\s]/g, '')) : NaN
  return Number.isFinite(n) ? n : null
}
// ilike for a case-insensitive match; escape its wildcards (emails often have _).
const likeExact = (v: string) => v.replace(/[\\%_]/g, m => `\\${m}`)
const isEmail = (v: string | null): v is string => !!v && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)

export async function POST(req: NextRequest) {
  try {
    const raw = await req.text()
    if (Buffer.byteLength(raw, 'utf8') > MAX_PAYLOAD_BYTES) {
      return NextResponse.json({ error: 'Payload too large (max 100KB)' }, { status: 413 })
    }
    let p: Payload
    try {
      p = JSON.parse(raw)
    } catch {
      return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
    }
    if (!isCronRequest(req) && !isValidCronToken(p?.token)) return unauthorized()

    const externalId = str(p.external_id, 200)
    if (!externalId) return NextResponse.json({ error: 'external_id is required' }, { status: 400 })

    const admin = await createAdminClient()
    if (p.type === 'activity') return await ingestActivity(admin, p, externalId)
    if (p.type === 'listing') return await ingestListing(admin, p, externalId)
    return NextResponse.json({ error: "type must be 'activity' or 'listing'" }, { status: 400 })
  } catch (err) {
    console.error('[acquisitions/ingest]', err)
    return NextResponse.json({ error: 'Ingest failed' }, { status: 500 })
  }
}

const asContactType = (v: unknown): ContactType | null =>
  CONTACT_TYPES.some(t => t.value === v) ? v as ContactType : null

/**
 * Find a contact by email, or add one with `type`. When `ensureType` is
 * set, an existing contact gains that type if it lacks it (a known
 * investor who lists a deal becomes a broker too). Returns null when
 * there's no usable email.
 */
async function contactFor(admin: Admin, email: string | null, name: string | null, type: ContactType, ensureType = false): Promise<string | null> {
  const e = email?.toLowerCase() ?? null
  if (!isEmail(e)) return null
  const { data: found } = await admin.from('crm_contacts').select('id, types').ilike('email', likeExact(e)).maybeSingle()
  if (found) {
    if (ensureType && !found.types.includes(type)) {
      await admin.from('crm_contacts').update({ types: [...found.types, type] }).eq('id', found.id)
    }
    return found.id
  }
  const { data: made, error } = await admin.from('crm_contacts')
    .insert({ full_name: name || e.split('@')[0], email: e, types: [type], relationship: 'new', markets: [] })
    .select('id').single()
  if (made) return made.id
  // Lost a race with another insert of the same email: read it back.
  if (error?.code === '23505') {
    const { data } = await admin.from('crm_contacts').select('id').ilike('email', likeExact(e)).maybeSingle()
    return data?.id ?? null
  }
  throw new Error(`contact insert failed: ${error?.message}`)
}

async function ingestActivity(admin: Admin, p: Payload, externalId: string) {
  const { data: dup } = await admin.from('crm_activities').select('id').eq('external_id', externalId).maybeSingle()
  if (dup) return NextResponse.json({ success: true, duplicate: true, id: dup.id })

  const contactId = await contactFor(admin, str(p.from_email, 320), str(p.from_name, 200), asContactType(p.contact_type) ?? 'broker')
  const dealIdIn = str(p.deal_id, 64)
  let dealId: string | null = null
  if (dealIdIn) {
    const { data } = await admin.from('deals').select('id').eq('id', dealIdIn).maybeSingle()
    dealId = data?.id ?? null
  }
  if (!contactId && !dealId) {
    return NextResponse.json({ error: 'from_email (a valid address) or a known deal_id is required' }, { status: 400 })
  }

  const kindIn = str(p.kind, 20) ?? 'email'
  const kind = ACTIVITY_KINDS.some(k => k.value === kindIn) ? kindIn : 'email'
  const direction = p.direction === 'out' ? 'out' : p.direction === 'in' ? 'in' : null
  const occurredMs = typeof p.occurred_at === 'string' ? Date.parse(p.occurred_at) : NaN
  if (p.occurred_at !== undefined && Number.isNaN(occurredMs)) {
    return NextResponse.json({ error: 'occurred_at must be a parseable date string' }, { status: 400 })
  }

  const { data, error } = await admin.from('crm_activities').insert({
    external_id: externalId,
    contact_id: contactId,
    deal_id: dealId,
    kind: kind as (typeof ACTIVITY_KINDS)[number]['value'],
    direction,
    subject: str(p.subject, 500),
    body: typeof p.body === 'string' ? p.body.slice(0, MAX_BODY_CHARS) : null,
    occurred_at: Number.isNaN(occurredMs) ? new Date().toISOString() : new Date(occurredMs).toISOString(),
    source: 'gmail',
  }).select('id').single()
  if (error?.code === '23505') {
    const { data: d } = await admin.from('crm_activities').select('id').eq('external_id', externalId).maybeSingle()
    return NextResponse.json({ success: true, duplicate: true, id: d?.id ?? null })
  }
  if (error || !data) throw new Error(`activity insert failed: ${error?.message}`)
  return NextResponse.json({ success: true, activity_id: data.id, contact_id: contactId, deal_id: dealId })
}

async function ingestListing(admin: Admin, p: Payload, externalId: string) {
  const { data: dup } = await admin.from('deals').select('id').eq('external_id', externalId).maybeSingle()
  if (dup) return NextResponse.json({ success: true, duplicate: true, id: dup.id })

  const name = str(p.name, 200)
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })
  const sourceIn = str(p.source, 30) ?? 'digest'
  const source = (DEAL_SOURCES.some(s => s.value === sourceIn) ? sourceIn : 'digest') as (typeof DEAL_SOURCES)[number]['value']
  const listingUrl = str(p.listing_url, 1000)

  const facts = {
    units: num(p.units) != null ? Math.round(num(p.units)!) : null,
    asking_price: num(p.asking_price),
    city: str(p.city, 100),
    state: str(p.state, 2)?.toUpperCase() ?? null,
    market: str(p.market, 100),
    town_population: num(p.town_population) != null ? Math.round(num(p.town_population)!) : null,
  }
  const brokerId = await contactFor(admin, str(p.broker_email, 320), str(p.broker_name, 200), 'broker', true)

  const { data, error } = await admin.from('deals').insert({
    name,
    external_id: externalId,
    stage: 'new',
    source,
    address: str(p.address, 300),
    listing_url: listingUrl && /^https?:\/\//i.test(listingUrl) ? listingUrl : null,
    broker_id: brokerId,
    notes: typeof p.notes === 'string' ? p.notes.slice(0, MAX_BODY_CHARS) : null,
    ...facts,
    ...screenFields(facts, await loadBuyBoxes(admin)),
  }).select('id, buy_box_fit').single()
  if (error?.code === '23505') {
    const { data: d } = await admin.from('deals').select('id').eq('external_id', externalId).maybeSingle()
    return NextResponse.json({ success: true, duplicate: true, id: d?.id ?? null })
  }
  if (error || !data) throw new Error(`deal insert failed: ${error?.message}`)
  return NextResponse.json({ success: true, deal_id: data.id, buy_box_fit: data.buy_box_fit, broker_id: brokerId })
}
