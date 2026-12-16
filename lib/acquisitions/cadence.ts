// Reach-out cadence: how often we want to be in touch with each broker,
// investor, equity partner and lender. A contact can carry its own
// cadence (crm_contacts.cadence_days); otherwise the shortest default
// among its types applies (acq_settings 'cadence_defaults'). Touches are
// logged activities, including email logged from Gmail, so the clock
// resets on its own when we talk.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { CrmContact, Database } from '@/lib/supabase/types'
import { FALLBACK_CADENCE } from './vocab'

export type CadenceDefaults = Record<string, number>

type CadenceContact = Pick<CrmContact, 'types' | 'cadence_days' | 'last_contact_at' | 'created_at'>

export function readCadenceDefaults(stored: unknown): CadenceDefaults {
  const out: CadenceDefaults = { ...FALLBACK_CADENCE }
  if (stored && typeof stored === 'object' && !Array.isArray(stored)) {
    for (const [k, v] of Object.entries(stored as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) out[k] = Math.round(v)
    }
  }
  return out
}

export async function loadCadenceDefaults(supabase: SupabaseClient<Database>): Promise<CadenceDefaults> {
  const { data } = await supabase.from('acq_settings').select('value').eq('key', 'cadence_defaults').maybeSingle()
  return readCadenceDefaults(data?.value)
}

/** Days between touches for this contact, or null when we don't keep a cadence with them. */
export function cadenceFor(c: Pick<CrmContact, 'types' | 'cadence_days'>, defaults: CadenceDefaults): number | null {
  if (c.cadence_days != null && c.cadence_days > 0) return c.cadence_days
  const days = (c.types ?? []).map(t => defaults[t]).filter((n): n is number => typeof n === 'number' && n > 0)
  return days.length ? Math.min(...days) : null
}

/** Whether the cadence is the contact's own or comes from its type. */
export function cadenceIsCustom(c: Pick<CrmContact, 'cadence_days'>): boolean {
  return c.cadence_days != null && c.cadence_days > 0
}

/** ISO date the next touch is due; never-contacted contacts are due now. */
export function nextTouchDue(c: CadenceContact, defaults: CadenceDefaults): string | null {
  const days = cadenceFor(c, defaults)
  if (days == null) return null
  if (!c.last_contact_at) return c.created_at.slice(0, 10)
  const d = new Date(c.last_contact_at)
  d.setDate(d.getDate() + days)
  return d.toISOString().slice(0, 10)
}

export function touchDue(c: CadenceContact, defaults: CadenceDefaults, todayIso: string): boolean {
  const due = nextTouchDue(c, defaults)
  return due != null && due <= todayIso
}

/** Whole days past due (0 when due today or not due). */
export function daysOverdue(c: CadenceContact, defaults: CadenceDefaults, todayIso: string): number {
  const due = nextTouchDue(c, defaults)
  if (!due || due >= todayIso) return 0
  return Math.round((Date.parse(`${todayIso}T12:00:00Z`) - Date.parse(`${due}T12:00:00Z`)) / 86_400_000)
}
