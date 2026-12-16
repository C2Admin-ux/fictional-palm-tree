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
//     market?, units?, year_built?, asking_price?, offers_due_date?,
//     town_population?, listing_url?, source?, subject?, broker_email?,
//     broker_name?, notes? }
//     → adds a deal at New (it shows in the Acquisitions inbox),
//       screened against the buy box, linked to its listing broker
//       (matched or added as a contact, tagged broker), with a
//       deal_sources row saying where it came from.
//       → { deal_id, buy_box_fit, broker_id }
//     When we already have the property (same address, or same name and
//     city), no new deal is made: the item is added as another source on
//     that deal, and blanks on the deal (price, units, broker, offers due)
//     are filled from it. → { merged: true, deal_id, matched_on }
//
//   { type: 'scan', items: [ { external_id, direction: 'in'|'out',
//       from_email, to_emails?: string[], subject?, snippet?,
//       occurred_at? }, … ] }   (up to 50 items)
//     → the Gmail CRM scan (docs/apps-script-gmail-crm.md). Each message is
//       logged only against contacts already in the CRM: the sender for
//       mail in, every CRM recipient for mail out. Unknown addresses are
//       skipped, never added, so newsletters and vendors don't land in the
//       CRM. When the subject names one of that contact's live deals, the
//       activity is linked to the deal. Logging bumps last_contact_at, so
//       reach-out cadence counts it as a touch.
//       → { results: [{ external_id, logged: n } | { skipped } ] }
//
// Duplicate external_id → { duplicate: true, id } with status 200.
// Writing a row fires the acq_events outbox (deal.created,
// activity.logged), so downstream automations hook there, not here.

const MAX_PAYLOAD_BYTES = 100 * 1024
const MAX_BODY_CHARS = 20_000
const MAX_SCAN_ITEMS = 50
const MAX_SNIPPET_CHARS = 2_000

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

    if (p.type === 'scan') {
      const items = Array.isArray(p.items) ? p.items.slice(0, MAX_SCAN_ITEMS) : null
      if (!items) return NextResponse.json({ error: 'items must be an array' }, { status: 400 })
      const admin = await createAdminClient()
      const results = []
      for (const it of items) results.push(await scanItem(admin, (it ?? {}) as Payload))
      return NextResponse.json({ success: true, results })
    }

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
  const { data: dupSource } = await admin.from('deal_sources').select('deal_id').eq('external_id', externalId).maybeSingle()
  if (dupSource) return NextResponse.json({ success: true, duplicate: true, id: dupSource.deal_id })

  const name = str(p.name, 200)
  if (!name) return NextResponse.json({ error: 'name is required' }, { status: 400 })
  const sourceIn = str(p.source, 30) ?? 'digest'
  const source = (DEAL_SOURCES.some(s => s.value === sourceIn) ? sourceIn : 'digest') as (typeof DEAL_SOURCES)[number]['value']
  const listingUrl = str(p.listing_url, 1000)

  const offersDueIn = str(p.offers_due_date, 10)
  const offersDue = offersDueIn && /^\d{4}-\d{2}-\d{2}$/.test(offersDueIn) ? offersDueIn : null
  const yearBuilt = num(p.year_built)
  const facts = {
    units: num(p.units) != null ? Math.round(num(p.units)!) : null,
    asking_price: num(p.asking_price),
    city: str(p.city, 100),
    state: str(p.state, 2)?.toUpperCase() ?? null,
    market: str(p.market, 100),
    town_population: num(p.town_population) != null ? Math.round(num(p.town_population)!) : null,
  }
  const brokerId = await contactFor(admin, str(p.broker_email, 320), str(p.broker_name, 200), 'broker', true)
  const address = str(p.address, 300)
  const cleanUrl = listingUrl && /^https?:\/\//i.test(listingUrl) ? listingUrl : null
  const sourceRow = {
    source, broker_id: brokerId, subject: str(p.subject, 500), listing_url: cleanUrl,
    asking_price: facts.asking_price, external_id: externalId,
    notes: typeof p.notes === 'string' ? p.notes.slice(0, MAX_BODY_CHARS) : null,
  }

  // Same property already on file: add this as another source, fill blanks.
  const { data: matches } = await admin.rpc('acq_find_deals', { p_address: address, p_city: facts.city, p_name: name })
  const match = (matches ?? [])[0]
  if (match) {
    const { data: existing } = await admin.from('deals')
      .select('id, units, asking_price, broker_id, offers_due_date, listing_url, year_built, state, buy_box_fit')
      .eq('id', match.id).single()
    if (existing) {
      const fill: Record<string, unknown> = {}
      if (existing.units == null && facts.units != null) fill.units = facts.units
      if (existing.asking_price == null && facts.asking_price != null) fill.asking_price = facts.asking_price
      if (existing.broker_id == null && brokerId) fill.broker_id = brokerId
      if (existing.offers_due_date == null && offersDue) fill.offers_due_date = offersDue
      if (existing.listing_url == null && cleanUrl) fill.listing_url = cleanUrl
      if (existing.year_built == null && yearBuilt != null) fill.year_built = Math.round(yearBuilt)
      if (Object.keys(fill).length) {
        if ('units' in fill || 'asking_price' in fill) {
          const { data: full } = await admin.from('deals').select('units, asking_price, city, state, market, town_population, year2_coc').eq('id', match.id).single()
          if (full) Object.assign(fill, screenFields({ ...full, ...fill } as Parameters<typeof screenFields>[0], await loadBuyBoxes(admin)))
        }
        await admin.from('deals').update(fill).eq('id', match.id)
      }
      const { error: sErr } = await admin.from('deal_sources').insert({ deal_id: match.id, ...sourceRow })
      if (sErr?.code === '23505') return NextResponse.json({ success: true, duplicate: true, id: match.id })
      if (sErr) throw new Error(`source insert failed: ${sErr.message}`)
      return NextResponse.json({ success: true, merged: true, deal_id: match.id, matched_on: match.matched_on, broker_id: brokerId })
    }
  }

  const { data, error } = await admin.from('deals').insert({
    name,
    external_id: externalId,
    stage: 'new',
    source,
    address,
    listing_url: cleanUrl,
    broker_id: brokerId,
    offers_due_date: offersDue,
    year_built: yearBuilt != null ? Math.round(yearBuilt) : null,
    notes: typeof p.notes === 'string' ? p.notes.slice(0, MAX_BODY_CHARS) : null,
    ...facts,
    ...screenFields(facts, await loadBuyBoxes(admin)),
  }).select('id, buy_box_fit').single()
  if (error?.code === '23505') {
    const { data: d } = await admin.from('deals').select('id').eq('external_id', externalId).maybeSingle()
    return NextResponse.json({ success: true, duplicate: true, id: d?.id ?? null })
  }
  if (error || !data) throw new Error(`deal insert failed: ${error?.message}`)
  await admin.from('deal_sources').insert({ deal_id: data.id, ...sourceRow })
  return NextResponse.json({ success: true, deal_id: data.id, buy_box_fit: data.buy_box_fit, broker_id: brokerId })
}

// ── Gmail CRM scan ────────────────────────────────────────────

const LIVE_DEAL_STAGES: ('new' | 'screening' | 'underwriting' | 'offer' | 'under_contract')[] = ['new', 'screening', 'underwriting', 'offer', 'under_contract']

/** CRM contacts for these addresses; unknown addresses are left out. */
async function knownContacts(admin: Admin, emails: string[]): Promise<{ id: string; email: string }[]> {
  const want = Array.from(new Set(emails.map(e => e.toLowerCase()).filter(isEmail))).slice(0, 25)
  const out: { id: string; email: string }[] = []
  for (const e of want) {
    const { data } = await admin.from('crm_contacts').select('id, email').ilike('email', likeExact(e)).limit(1)
    if (data?.[0]) out.push({ id: data[0].id, email: e })
  }
  return out
}

/** The one live deal of this contact whose name the subject mentions, if any. */
async function dealFromSubject(admin: Admin, contactId: string, subject: string | null): Promise<string | null> {
  if (!subject) return null
  const [asBroker, onDeal] = await Promise.all([
    admin.from('deals').select('id, name').eq('broker_id', contactId).in('stage', LIVE_DEAL_STAGES),
    admin.from('deal_contacts').select('deals(id, name, stage)').eq('contact_id', contactId),
  ])
  const deals = new Map<string, string>()
  for (const d of asBroker.data ?? []) deals.set(d.id, d.name)
  for (const row of (onDeal.data ?? []) as unknown as { deals: { id: string; name: string; stage: string } | null }[]) {
    if (row.deals && (LIVE_DEAL_STAGES as string[]).includes(row.deals.stage)) deals.set(row.deals.id, row.deals.name)
  }
  const subj = subject.toLowerCase()
  const hits = Array.from(deals.entries()).filter(([, name]) => name.trim().length >= 4 && subj.includes(name.trim().toLowerCase()))
  return hits.length === 1 ? hits[0][0] : null
}

async function scanItem(admin: Admin, p: Payload): Promise<Record<string, unknown>> {
  const externalId = str(p.external_id, 200)
  if (!externalId) return { skipped: 'no external_id' }
  const { data: dup } = await admin.from('crm_activities').select('id').eq('external_id', externalId).maybeSingle()
  if (dup) return { external_id: externalId, duplicate: true }

  const direction: 'in' | 'out' = p.direction === 'out' ? 'out' : 'in'
  const to = Array.isArray(p.to_emails) ? p.to_emails.filter((x): x is string => typeof x === 'string') : []
  const from = str(p.from_email, 320)
  const contacts = await knownContacts(admin, direction === 'in' ? (from ? [from] : []) : to)
  if (!contacts.length) return { external_id: externalId, skipped: 'no CRM contact' }

  const occurredMs = typeof p.occurred_at === 'string' ? Date.parse(p.occurred_at) : NaN
  const occurredAt = Number.isNaN(occurredMs) ? new Date().toISOString() : new Date(occurredMs).toISOString()
  const subject = str(p.subject, 500)
  const snippet = typeof p.snippet === 'string' ? p.snippet.slice(0, MAX_SNIPPET_CHARS) : null

  let logged = 0
  for (let i = 0; i < contacts.length; i++) {
    const c = contacts[i]
    // One row per contact; the first keeps the Gmail id so re-runs dedupe.
    const ext = i === 0 ? externalId : `${externalId}:${c.id}`
    const { error } = await admin.from('crm_activities').insert({
      external_id: ext, contact_id: c.id, deal_id: await dealFromSubject(admin, c.id, subject),
      kind: 'email', direction, subject, body: snippet, occurred_at: occurredAt, source: 'gmail',
    })
    if (!error) logged++
    else if (error.code !== '23505') throw new Error(`scan insert failed: ${error.message}`)
  }
  return { external_id: externalId, logged }
}
