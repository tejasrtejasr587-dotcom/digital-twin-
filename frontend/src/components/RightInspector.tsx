import { lazy, Suspense } from 'react'
import { motion } from 'framer-motion'
import { MessageSquare, Radar, SlidersHorizontal } from 'lucide-react'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { InspectorTab } from '../types'
import { HoloSkeleton } from './HoloSkeleton'

const WhatIfPanel = lazy(() => import('./WhatIfPanel').then((m) => ({ default: m.WhatIfPanel })))
const InsightsPanel = lazy(() => import('./InsightsPanel').then((m) => ({ default: m.InsightsPanel })))
const CopilotPanel = lazy(() => import('./CopilotPanel').then((m) => ({ default: m.CopilotPanel })))

const TABS: { id: InspectorTab; label: string; icon: typeof Radar }[] = [
  { id: 'simulate', label: 'What-If', icon: SlidersHorizontal },
  { id: 'insights', label: 'Anomalies', icon: Radar },
  { id: 'copilot', label: 'Copilot', icon: MessageSquare },
]

export function RightInspector() {
  const tab = useTwinStore((s) => s.inspectorTab)
  const setTab = useTwinStore((s) => s.setInspectorTab)
  const alertCount = useTwinStore((s) => s.anomalies?.alerts.length ?? s.twinState?.anomalies.length ?? 0)

  return (
    <aside className="card hud-corners flex h-full min-w-0 flex-col p-0">
      <div role="tablist" aria-label="Inspector sections" className="flex shrink-0 gap-1 border-b border-line p-2">
        {TABS.map((item) => {
          const Icon = item.icon
          const active = tab === item.id
          return (
            <button
              key={item.id}
              role="tab"
              aria-selected={active}
              onClick={() => {
                playClick()
                setTab(item.id)
              }}
              className={`relative flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-control px-2 py-1.5 text-[12.5px] font-medium transition ${
                active ? 'text-ink' : 'text-ink-2 hover:text-ink'
              }`}
            >
              {active && (
                <motion.span
                  layoutId="inspector-plasma-pill"
                  className="absolute inset-0 rounded-control border border-holo/55"
                  style={{
                    background: 'linear-gradient(120deg, rgba(56,189,248,0.22), rgba(167,139,250,0.16))',
                    boxShadow: '0 0 16px rgba(56,189,248,0.28), inset 0 1px 0 rgba(255,255,255,0.14)',
                  }}
                  transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                />
              )}
              <span className="relative z-10 flex items-center gap-1.5">
                <Icon size={13} />
                {item.label}
                {item.id === 'insights' && alertCount > 0 && (
                  <span
                    className={`num rounded-full px-1.5 text-[10px] leading-4 ${
                      active ? 'bg-overload/25 text-overload' : 'bg-overload/15 text-overload'
                    }`}
                  >
                    {alertCount}
                  </span>
                )}
              </span>
            </button>
          )
        })}
      </div>
      <div className="thin-scroll min-h-0 flex-1 overflow-y-auto p-3">
        <Suspense fallback={<HoloSkeleton className="h-48" lines={5} />}>
          {tab === 'simulate' && <WhatIfPanel />}
          {tab === 'insights' && <InsightsPanel />}
          {tab === 'copilot' && <CopilotPanel />}
        </Suspense>
      </div>
    </aside>
  )
}
