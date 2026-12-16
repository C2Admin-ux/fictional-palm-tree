'use client'

// Mode dropdown under the logo: Asset Management / Acquisitions.
// Picking a mode goes to that mode's home page; the sidebar and tab bar
// follow the address (lib/nav.ts modeOf), so nothing is stored.

import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, Check } from 'lucide-react'
import { MODES, type AppMode } from '@/lib/nav'
import { useClickOutside } from '@/components/ui/inline-edit'
import { cn } from '@/lib/utils'

export function ModeSwitch({ mode }: { mode: AppMode }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useClickOutside(ref, () => setOpen(false), open)
  const current = MODES.find(m => m.key === mode) ?? MODES[0]

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen(o => !o)}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="flex items-center gap-1 text-slate-400 hover:text-white text-xs mt-0.5 transition-colors">
        {current.label}
        <ChevronDown size={12} className={cn('transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div role="listbox"
          className="absolute left-0 top-full mt-1.5 z-50 w-44 rounded-lg border border-white/10 bg-[#1a2332] shadow-xl py-1">
          {MODES.map(m => (
            <button key={m.key} role="option" aria-selected={m.key === mode}
              onClick={() => { setOpen(false); if (m.key !== mode) router.push(m.home) }}
              className="w-full flex items-center justify-between px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 hover:text-white">
              {m.label}
              {m.key === mode && <Check size={12} className="text-blue-400" />}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
