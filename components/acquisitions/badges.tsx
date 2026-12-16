'use client'

import { formatDistanceToNowStrict, parseISO } from 'date-fns'
import { cn } from '@/lib/utils'
import type { CrmContact } from '@/lib/supabase/types'
import { CONTACT_TYPES, FIT_CLASS, FIT_LABEL, RELATIONSHIPS, STAGE_LABEL, labelOf, type BuyBoxFit, type DealStage } from '@/lib/acquisitions/vocab'

const STAGE_CLASS: Record<DealStage, string> = {
  new: 'border-slate-200 text-slate-600',
  screening: 'border-sky-200 text-sky-700',
  underwriting: 'border-indigo-200 text-indigo-700',
  offer: 'border-amber-200 text-amber-700',
  under_contract: 'border-violet-200 text-violet-700',
  closed: 'border-green-300 text-green-700',
  passed: 'border-slate-200 text-slate-400',
  lost: 'border-slate-200 text-slate-400',
}

export function StageBadge({ stage, className }: { stage: DealStage; className?: string }) {
  return <span className={cn('badge', STAGE_CLASS[stage], className)}>{STAGE_LABEL[stage]}</span>
}

export function FitBadge({ fit, className }: { fit: BuyBoxFit; className?: string }) {
  return <span className={cn('badge', FIT_CLASS[fit], className)}>{FIT_LABEL[fit]}</span>
}

const REL_CLASS: Record<CrmContact['relationship'], string> = {
  new: 'border-slate-200 text-slate-600',
  warm: 'border-amber-200 text-amber-700',
  active: 'border-green-200 text-green-700',
  cold: 'border-slate-200 text-slate-400',
}

export function RelationshipBadge({ value, className }: { value: CrmContact['relationship']; className?: string }) {
  return <span className={cn('badge', REL_CLASS[value], className)}>{labelOf(RELATIONSHIPS, value)}</span>
}

export function lastContactLabel(at: string | null): string {
  if (!at) return 'Never'
  return `${formatDistanceToNowStrict(parseISO(at))} ago`
}

export function ContactTypeBadges({ types, className }: { types: readonly string[]; className?: string }) {
  if (types.length === 0) return null
  return (
    <span className={cn('inline-flex flex-wrap gap-1', className)}>
      {types.map(t => <span key={t} className="badge border-slate-200 text-slate-600 text-[10px]">{labelOf(CONTACT_TYPES, t)}</span>)}
    </span>
  )
}
