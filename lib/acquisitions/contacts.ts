// Shared shapes for picking and showing CRM contacts.

import type { SupabaseClient } from '@supabase/supabase-js'
import type { CrmContact, Database } from '@/lib/supabase/types'
import type { ContactType, OrgKind } from './vocab'

/** The fields a picker or a row needs: name, types, organization. */
export const CONTACT_LITE_SELECT = 'id, full_name, types, crm_organizations(id, name)'

export type ContactLite = Pick<CrmContact, 'id' | 'full_name' | 'types'> & {
  crm_organizations: { id: string; name: string } | null
}

/** "Bea Broker (CBRE)" */
export function contactLabel(c: { full_name: string; crm_organizations?: { name: string } | null }): string {
  return c.crm_organizations?.name ? `${c.full_name} (${c.crm_organizations.name})` : c.full_name
}


type Client = SupabaseClient<Database>

/** A new organization's kind, guessed from the contact who brought it in. */
export function orgKindFor(types: readonly ContactType[]): OrgKind {
  if (types.includes('broker')) return 'brokerage'
  if (types.includes('equity_partner') || types.includes('investor')) return 'investment_firm'
  if (types.includes('lender')) return 'lender'
  if (types.includes('attorney')) return 'law_firm'
  return 'other'
}

/** Find an organization by name (case-insensitive) or add it. Blank → null. */
export async function ensureOrganization(supabase: Client, name: string, kind: OrgKind): Promise<string | null> {
  const n = name.trim()
  if (!n) return null
  const like = n.replace(/[\\%_]/g, m => `\\${m}`)
  const { data: found } = await supabase.from('crm_organizations').select('id').ilike('name', like).maybeSingle()
  if (found) return found.id
  const { data: made, error } = await supabase.from('crm_organizations').insert({ name: n, kind }).select('id').single()
  if (made) return made.id
  if (error?.code === '23505') {
    const { data } = await supabase.from('crm_organizations').select('id').ilike('name', like).maybeSingle()
    return data?.id ?? null
  }
  throw new Error(error?.message ?? 'Could not add organization')
}
