'use client'

// Mobile bottom tab bar (below md): the four everyday destinations one
// thumb-tap away — Dashboard, Tasks, Inspections, and Properties.
// "Properties" is a list, not a single page, so its tab TOGGLES the
// existing drawer (scrolling the sidebar reveals the property links;
// a second tap closes it); the hamburger stays for the long tail
// (CapEx, Insurance, …).
// Fixed to the viewport bottom with safe-area padding; the shell gives
// <main> matching bottom padding so content never hides behind it.

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, ACQ_NAV_ITEMS, type AppMode } from '@/lib/nav'
import { Building2, Briefcase } from 'lucide-react'

// The three everyday destinations, picked from the shared nav list by
// href (NAV_ITEMS order already matches: Dashboard, Tasks, Inspections).
const TAB_HREFS = ['/dashboard', '/tasks', '/inspections']
const TABS = NAV_ITEMS.filter(n => TAB_HREFS.includes(n.href))
// Acquisitions mode: Pipeline, Overview (deadlines and equity), Contacts; the fourth button
// opens the drawer, which lists live deals in that mode.
const ACQ_TAB_HREFS = ['/acquisitions', '/acquisitions/overview', '/acquisitions/contacts']
const ACQ_TABS = ACQ_NAV_ITEMS.filter(n => ACQ_TAB_HREFS.includes(n.href))

export function BottomTabBar({ onToggleProperties, mode = 'asset' }: {
  onToggleProperties: () => void
  mode?: AppMode
}) {
  const pathname = usePathname()
  const acq = mode === 'acquisitions'
  const tabs = acq ? ACQ_TABS : TABS
  const tabActive = (href: string) => href === '/acquisitions'
    ? pathname === href || pathname.startsWith('/acquisitions/deals')
    : pathname.startsWith(href)

  return (
    <nav
      aria-label="Primary"
      className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-[#1a2332] border-t border-white/10 pb-[env(safe-area-inset-bottom)]">
      <div className="grid grid-cols-4">
        {tabs.map(tab => {
          const Icon = tab.icon
          const active = tabActive(tab.href)
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={cn(
                'flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors',
                active ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
              )}>
              <Icon size={18} />
              {tab.label}
            </Link>
          )
        })}
        <button
          onClick={onToggleProperties}
          className={cn(
            'flex flex-col items-center gap-0.5 py-2 text-[10px] font-medium transition-colors',
            !acq && pathname.startsWith('/properties') ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
          )}>
          {acq ? <Briefcase size={18} /> : <Building2 size={18} />}
          {acq ? 'Deals' : 'Properties'}
        </button>
      </div>
    </nav>
  )
}
