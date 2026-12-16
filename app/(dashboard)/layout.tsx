'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase/client'
import type { Property } from '@/lib/supabase/types'
import { cn, propertyAbbr, propertyColor } from '@/lib/utils'
import { isOverlayOpen } from '@/lib/ui/overlay'
import { Toaster } from '@/components/ui/toast'
import { GlobalQuickAdd } from '@/components/tasks/global-quick-add'
import { CommandPalette } from '@/components/ui/command-palette'
import { BottomTabBar } from '@/components/ui/bottom-tab-bar'
import { NAV_ITEMS, ACQ_NAV_ITEMS, modeOf } from '@/lib/nav'
import { Building2, LogOut, ChevronRight, ChevronDown, Menu, X, Plus, Archive } from 'lucide-react'
import { withoutArchived } from '@/lib/properties'
import { ModeSwitch } from '@/components/ui/mode-switch'
import { LIVE_STAGES, STAGE_LABEL, type DealStage } from '@/lib/acquisitions/vocab'

// Pipeline moved out of "coming soon" into the Acquisitions mode.
const NAV_SOON = [
  { href: '/underwriting', label: 'Underwriting' },
]

type SidebarDeal = { id: string; name: string; stage: DealStage }

type SidebarProperty = { id: string; name: string; status: Property['status'] }

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const router = useRouter()
  const supabase = createClient()
  const [properties, setProperties] = useState<SidebarProperty[]>([])
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const [quickAddOpen, setQuickAddOpen] = useState(false)
  const [userId, setUserId] = useState<string | null>(null)
  const [archivedOpen, setArchivedOpen] = useState(false)
  const mode = modeOf(pathname)
  const [deals, setDeals] = useState<SidebarDeal[] | null>(null)

  // Live deals for the Acquisitions sidebar — fetched the first time the
  // mode is entered and refreshed on each navigation inside it. A
  // missing table (migration 0031 not run yet) just leaves the list empty.
  useEffect(() => {
    if (mode !== 'acquisitions') return
    supabase.from('deals').select('id, name, stage').in('stage', LIVE_STAGES).order('name')
      .then(({ data, error }) => setDeals(error ? [] : ((data ?? []) as SidebarDeal[])))
  }, [mode, pathname])

  useEffect(() => {
    // Full list on purpose: archived properties render in their own
    // collapsed group at the bottom so they stay reachable.
    supabase.from('properties').select('id, name, status').order('name')
      .then(({ data }) => setProperties(data ?? []))
    supabase.auth.getUser().then(({ data }) => setUserId(data.user?.id ?? null))
  }, [])

  // The sidebar lists every LIVE property (archived ones sit in a
  // collapsed group below), but capture (sheet + palette matching pool)
  // only offers active ones — mirroring the /tasks quick-add, so the
  // same text can't land a task on a disposition or watchlist property
  // here and an active one there.
  const liveProperties = useMemo(() => withoutArchived(properties), [properties])
  const archivedProperties = useMemo(() => properties.filter(p => p.status === 'archived'), [properties])
  const captureProperties = useMemo(
    () => properties.filter(p => p.status === 'active'),
    [properties]
  )

  // Close the mobile drawer whenever navigation happens
  useEffect(() => {
    setSidebarOpen(false)
  }, [pathname])

  // Global `n` → open the capture sheet from any page (desktop). The
  // tasks page owns its own `n` (focuses its inline quick-add bar), so
  // it wins there; everywhere else this light listener takes it.
  const pathnameRef = useRef(pathname); pathnameRef.current = pathname
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'n' || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return
      if (pathnameRef.current.startsWith('/tasks')) return
      if (window.matchMedia('(pointer: coarse)').matches) return
      // Never stack the sheet on an open modal / palette / sheet.
      if (isOverlayOpen()) return
      const el = document.activeElement as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)) return
      e.preventDefault()
      setQuickAddOpen(true)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  async function signOut() {
    await supabase.auth.signOut()
    router.push('/auth/login')
  }

  function isActive(href: string) {
    if (href === '/dashboard') return pathname === '/dashboard'
    if (href === '/acquisitions') return pathname === '/acquisitions' || pathname.startsWith('/acquisitions/deals')
    return pathname.startsWith(href)
  }

  return (
    // print: overrides let printable pages (the property walk sheet) flow
    // onto paper — the locked-viewport shell would otherwise clip
    // everything past page one, and the chrome would print with it.
    <div className="flex h-screen overflow-hidden bg-slate-50 print:h-auto print:overflow-visible print:bg-white">
      {/* Mobile drawer backdrop — above the bottom tab bar (z-40) so
          the bar is dimmed and a tap in that strip closes the drawer;
          the drawer itself stays above the backdrop at z-50 */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-[45] bg-black/50 md:hidden"
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Sidebar: fixed drawer on mobile, static column on md+ */}
      <aside className={cn(
        'fixed inset-y-0 left-0 z-50 w-56 bg-[#1a2332] flex flex-col overflow-hidden print:hidden',
        'transition-transform duration-200 ease-out',
        'md:static md:z-auto md:flex-shrink-0 md:translate-x-0 md:transition-none',
        sidebarOpen ? 'translate-x-0' : '-translate-x-full',
      )}>
        {/* Logo */}
        <div className="px-4 py-4 border-b border-white/10 flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-blue-500 flex items-center justify-center flex-shrink-0">
              <Building2 size={14} className="text-white" />
            </div>
            <div className="flex-1">
              <div className="text-white font-semibold text-sm leading-none">C2 Capital</div>
              <ModeSwitch mode={mode} />
            </div>
            <button
              onClick={() => setSidebarOpen(false)}
              className="md:hidden p-1.5 -mr-1 text-slate-400 hover:text-white"
              aria-label="Close menu"
            >
              <X size={18} />
            </button>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto scrollbar-thin py-3 px-2 space-y-0.5">
          {mode === 'acquisitions' ? (
            <>
              <div className="px-2 py-1">
                <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Acquisitions</span>
              </div>
              {ACQ_NAV_ITEMS.map(item => {
                const Icon = item.icon
                const active = isActive(item.href)
                return (
                  <Link key={item.href} href={item.href}
                    className={cn('sidebar-item', active && 'sidebar-item-active')}>
                    <Icon size={14} className="flex-shrink-0" />
                    {item.label}
                  </Link>
                )
              })}

              {/* Live deals: where the property list sits in asset mode */}
              <div className="px-2 pt-4 pb-1">
                <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Live deals</span>
              </div>
              {deals && deals.length === 0 && (
                <div className="px-2.5 py-1.5 text-xs text-slate-600">No live deals yet</div>
              )}
              {(deals ?? []).map(d => {
                const active = pathname === `/acquisitions/deals/${d.id}`
                return (
                  <Link key={d.id} href={`/acquisitions/deals/${d.id}`}
                    className={cn('sidebar-item', active && 'sidebar-item-active')}>
                    <span className="w-5 h-5 rounded flex-shrink-0 flex items-center justify-center text-white text-xs font-bold"
                      style={{ background: propertyColor(d.name) }}>
                      {propertyAbbr(d.name)}
                    </span>
                    <span className="truncate text-xs flex-1">{d.name}</span>
                    <span className="text-[10px] text-slate-500 flex-shrink-0">{STAGE_LABEL[d.stage]}</span>
                  </Link>
                )
              })}
            </>
          ) : (
            <>
          {/* Portfolio nav */}
          <div className="px-2 py-1">
            <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Portfolio</span>
          </div>
          {NAV_ITEMS.map(item => {
            const Icon = item.icon
            const active = isActive(item.href)
            return (
              <Link key={item.href} href={item.href}
                className={cn('sidebar-item', active && 'sidebar-item-active')}>
                <Icon size={14} className="flex-shrink-0" />
                {item.label}
              </Link>
            )
          })}

          {/* Properties */}
          <div className="px-2 pt-4 pb-1">
            <span className="text-xs font-medium text-slate-500 uppercase tracking-wider">Properties</span>
          </div>
          {liveProperties.map(prop => {
            const active = pathname === `/properties/${prop.id}`
            return (
              <Link key={prop.id} href={`/properties/${prop.id}`}
                className={cn('sidebar-item', active && 'sidebar-item-active')}>
                <span className="w-5 h-5 rounded flex-shrink-0 flex items-center justify-center text-white text-xs font-bold"
                  style={{ background: propertyColor(prop.name) }}>
                  {propertyAbbr(prop.name)}
                </span>
                <span className="truncate text-xs">{prop.name}</span>
              </Link>
            )
          })}

          {/* Archived: collapsed, muted, still navigable */}
          {archivedProperties.length > 0 && (
            <>
              <button onClick={() => setArchivedOpen(o => !o)}
                className="w-full flex items-center gap-1.5 px-2 pt-3 pb-1 text-xs font-medium text-slate-600 uppercase tracking-wider hover:text-slate-400">
                {archivedOpen ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                Archived
                <span className="normal-case tracking-normal font-normal">({archivedProperties.length})</span>
              </button>
              {archivedOpen && archivedProperties.map(prop => {
                const active = pathname === `/properties/${prop.id}`
                return (
                  <Link key={prop.id} href={`/properties/${prop.id}`}
                    className={cn('sidebar-item opacity-60', active && 'sidebar-item-active opacity-100')}>
                    <span className="w-5 h-5 rounded flex-shrink-0 flex items-center justify-center text-slate-400 border border-slate-600">
                      <Archive size={11} />
                    </span>
                    <span className="truncate text-xs">{prop.name}</span>
                  </Link>
                )
              })}
            </>
          )}

            </>
          )}

          {/* Coming soon */}
          {mode === 'asset' && <>
          <div className="px-2 pt-4 pb-1">
            <span className="text-xs font-medium text-slate-600 uppercase tracking-wider">Coming Soon</span>
          </div>
          {NAV_SOON.map(item => (
            <div key={item.href}
              className="flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm text-slate-600 cursor-default">
              <ChevronRight size={14} className="flex-shrink-0" />
              {item.label}
            </div>
          ))}
          </>}
        </nav>

        {/* Footer */}
        <div className="px-2 py-3 border-t border-white/10 flex-shrink-0">
          <button onClick={signOut}
            className="sidebar-item w-full">
            <LogOut size={14} className="flex-shrink-0" />
            Sign out
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 flex flex-col overflow-hidden min-w-0 print:overflow-visible">
        {/* Mobile top bar */}
        <header className="md:hidden print:hidden flex items-center gap-3 px-4 py-3 bg-[#1a2332] flex-shrink-0">
          <button
            onClick={() => setSidebarOpen(true)}
            className="p-1 -ml-1 text-white"
            aria-label="Open menu"
          >
            <Menu size={20} />
          </button>
          <div className="w-6 h-6 rounded-md bg-blue-500 flex items-center justify-center flex-shrink-0">
            <Building2 size={12} className="text-white" />
          </div>
          <span className="text-white font-semibold text-sm flex-1">C2 Capital</span>
          <button
            onClick={() => setQuickAddOpen(true)}
            className="p-1.5 -mr-1.5 text-white/90 hover:text-white"
            aria-label="Quick add task"
          >
            <Plus size={20} />
          </button>
        </header>

        {/* Bottom padding below md reserves room for the fixed tab bar,
            so page footers/sticky bars land above it, not behind it */}
        <main className="flex-1 overflow-y-auto pb-[calc(3.5rem_+_env(safe-area-inset-bottom))] md:pb-0 print:overflow-visible print:pb-0">
          {children}
        </main>
      </div>

      {/* display:contents on screen; the wrapper exists only so the fixed
          tab bar can be print-hidden without touching its component. */}
      <div className="contents print:hidden">
        <BottomTabBar mode={mode} onToggleProperties={() => setSidebarOpen(o => !o)} />
      </div>

      <GlobalQuickAdd
        open={quickAddOpen}
        onClose={() => setQuickAddOpen(false)}
        userId={userId}
        properties={captureProperties}
      />

      <CommandPalette properties={captureProperties} userId={userId} />

      <Toaster />
    </div>
  )
}
