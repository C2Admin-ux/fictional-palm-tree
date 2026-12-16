// Single source of truth for the portfolio nav. The sidebar renders
// it verbatim, the command palette derives its page rows from it, and
// the mobile bottom tab bar picks its three tabs from it by href — one
// list to edit when a destination is added, renamed, or reordered.

import type { LucideIcon } from 'lucide-react'
import {
  LayoutDashboard, CheckSquare, Wrench,
  FileSignature, Shield, FileBarChart, ClipboardCheck, Phone, Settings,
  CalendarClock, Scale, FolderKanban,
  Kanban, Users, MessagesSquare, Target, Gauge, PiggyBank, Inbox,
} from 'lucide-react'

export type NavItem = { href: string; label: string; icon: LucideIcon }

export const NAV_ITEMS: NavItem[] = [
  { href: '/dashboard',          label: 'Dashboard',      icon: LayoutDashboard },
  { href: '/tasks',              label: 'Tasks',          icon: CheckSquare },
  { href: '/projects',           label: 'Projects',       icon: FolderKanban },
  { href: '/capex',              label: 'CapEx',          icon: Wrench },
  { href: '/renewals',           label: 'Renewals',       icon: CalendarClock },
  // PM Performance hidden for now (Nick, 2026-09-01) — the /performance
  // page still exists and is directly routable; to restore it, re-add
  // { href: '/performance', label: 'PM Performance', icon: TrendingUp }
  // here (and TrendingUp to the lucide import above).
  { href: '/documents',          label: 'Contracts',      icon: FileSignature },
  { href: '/insurance/policies', label: 'Insurance',      icon: Shield },
  { href: '/litigation',         label: 'Litigation',     icon: Scale },
  { href: '/reports',            label: 'Reports',        icon: FileBarChart },
  { href: '/inspections',        label: 'Inspections',    icon: ClipboardCheck },
  { href: '/calls',              label: 'Calls',          icon: Phone },
  { href: '/settings',           label: 'Settings',       icon: Settings },
]

// ── Modes ────────────────────────────────────────────────────
// The app has two modes, picked from the dropdown under the logo.
// The mode follows the address: everything under /acquisitions is
// Acquisitions, everything else is Asset Management, so a shared link
// always opens in the right mode and there is no stored setting to
// drift.

export type AppMode = 'asset' | 'acquisitions'

export const MODES: { key: AppMode; label: string; home: string }[] = [
  { key: 'asset',        label: 'Asset Management', home: '/dashboard' },
  { key: 'acquisitions', label: 'Acquisitions',     home: '/acquisitions' },
]

export function modeOf(pathname: string): AppMode {
  return pathname === '/acquisitions' || pathname.startsWith('/acquisitions/') ? 'acquisitions' : 'asset'
}

export const ACQ_NAV_ITEMS: NavItem[] = [
  { href: '/acquisitions/inbox',    label: 'Inbox',    icon: Inbox },
  { href: '/acquisitions',          label: 'Pipeline', icon: Kanban },
  { href: '/acquisitions/overview', label: 'Overview', icon: Gauge },
  { href: '/acquisitions/contacts', label: 'Contacts', icon: Users },
  { href: '/acquisitions/capital',  label: 'Capital',  icon: PiggyBank },
  { href: '/acquisitions/activity', label: 'Activity', icon: MessagesSquare },
  { href: '/acquisitions/buy-box',  label: 'Buy box',  icon: Target },
]
