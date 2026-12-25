import { Activity, Database, MessageSquare, Radar, SlidersHorizontal } from 'lucide-react'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'

export function BottomNav() {
  const mode = useTwinStore((s) => s.mode)
  const setMode = useTwinStore((s) => s.setMode)
  const tab = useTwinStore((s) => s.inspectorTab)
  const setInspectorTab = useTwinStore((s) => s.setInspectorTab)
  const sheetOpen = useTwinStore((s) => s.sheetOpen)
  const setSheetOpen = useTwinStore((s) => s.setSheetOpen)

  const openTab = (next: 'simulate' | 'insights' | 'copilot') => {
    playClick()
    if (mode === 'vault') setMode('live')
    if (next === 'simulate') setMode('whatif')
    setInspectorTab(next)
    setSheetOpen(true)
  }

  const items = [
    {
      id: 'live',
      label: 'Live',
      icon: Activity,
      active: mode !== 'vault' && !sheetOpen,
      onClick: () => {
        playClick()
        setSheetOpen(false)
        if (mode === 'vault') setMode('live')
      },
    },
    {
      id: 'whatif',
      label: 'What-If',
      icon: SlidersHorizontal,
      active: mode === 'whatif' && sheetOpen && tab === 'simulate',
      onClick: () => openTab('simulate'),
    },
    {
      id: 'radar',
      label: 'Radar',
      icon: Radar,
      active: mode !== 'vault' && sheetOpen && tab === 'insights',
      onClick: () => openTab('insights'),
    },
    {
      id: 'copilot',
      label: 'Copilot',
      icon: MessageSquare,
      active: mode !== 'vault' && sheetOpen && tab === 'copilot',
      onClick: () => openTab('copilot'),
    },
    {
      id: 'vault',
      label: 'Vault',
      icon: Database,
      active: mode === 'vault',
      onClick: () => {
        playClick()
        setSheetOpen(false)
        setMode('vault')
      },
    },
  ]

  return (
    <nav
      aria-label="Primary"
      className="relative z-40 shrink-0 border-t border-line/70 bg-[rgba(4,10,22,0.96)] shadow-[0_-8px_30px_rgba(0,0,0,0.45)] lg:hidden"
      style={{ paddingBottom: 'max(0.35rem, env(safe-area-inset-bottom, 0px))' }}
    >
      <div className="mx-auto grid max-w-[560px] grid-cols-5 px-1 pt-1">
        {items.map((item) => {
          const Icon = item.icon
          return (
            <button
              key={item.id}
              type="button"
              className={`tap relative flex min-h-[48px] flex-col items-center justify-center gap-0.5 rounded-control px-1 text-[10.5px] font-medium transition ${
                item.active ? 'text-holo' : 'text-ink-2 hover:text-ink'
              }`}
              aria-current={item.active ? 'page' : undefined}
              aria-label={item.label}
              onClick={item.onClick}
            >
              <Icon size={19} strokeWidth={item.active ? 2.4 : 1.9} />
              <span>{item.label}</span>
              {item.active && (
                <span
                  aria-hidden
                  className="absolute inset-x-3 top-0 h-0.5 rounded-full bg-holo"
                  style={{ boxShadow: '0 0 12px rgba(56,189,248,0.8)' }}
                />
              )}
            </button>
          )
        })}
      </div>
    </nav>
  )
}
