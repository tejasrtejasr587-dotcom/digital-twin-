import { lazy, Suspense, useEffect, useState } from 'react'
import { AnimatePresence, MotionConfig, motion } from 'framer-motion'
import { ChevronUp } from 'lucide-react'
import { Atmosphere } from './components/Atmosphere'
import { BootSequence } from './components/BootSequence'
import { BottomNav } from './components/BottomNav'
import { HoloSkeleton } from './components/HoloSkeleton'
import { ImportModal } from './components/ImportModal'
import { LeftRail } from './components/LeftRail'
import { LogEntryModal } from './components/LogEntryModal'
import { TopBar } from './components/TopBar'
import { useMobileHud } from './lib/device'
import { playClick } from './lib/ProceduralAudio'
import { useTwinStore } from './store/useTwinStore'

const TwinViewport3D = lazy(() => import('./components/TwinViewport3D').then((m) => ({ default: m.TwinViewport3D })))
const RightInspector = lazy(() => import('./components/RightInspector').then((m) => ({ default: m.RightInspector })))
const VaultView = lazy(() => import('./components/VaultView').then((m) => ({ default: m.VaultView })))
const MathDrawer = lazy(() => import('./components/MathDrawer').then((m) => ({ default: m.MathDrawer })))

function Toast() {
  const toast = useTwinStore((s) => s.toast)
  if (!toast) return null
  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 rounded-full border px-4 py-2 text-[12.5px] font-medium shadow-float backdrop-blur-xl lg:bottom-5 ${
        toast.tone === 'error'
          ? 'border-overload/50 bg-[rgba(76,5,25,0.85)] text-[#FFE4E6]'
          : 'border-holo/50 bg-[rgba(8,22,44,0.9)] text-ink'
      }`}
      style={{
        boxShadow: toast.tone === 'error' ? '0 0 24px rgba(244,63,94,0.35)' : '0 0 24px rgba(56,189,248,0.3)',
      }}
    >
      {toast.text}
    </div>
  )
}

function LoadingScreen() {
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-canvas">
      <div className="flex flex-col items-center gap-3">
        <div className="flex h-12 w-12 animate-pulse items-center justify-center rounded-2xl border border-holo/60 bg-[#081428] font-display text-lg font-bold text-holo shadow-holo">
          A<span className="text-sim">//</span>T
        </div>
        <div className="font-mono text-[11px] uppercase tracking-[0.22em] text-ink-2">Calibrating digital twin…</div>
      </div>
    </div>
  )
}

function ErrorScreen({ message }: { message: string }) {
  const retry = useTwinStore((s) => s.retry)
  return (
    <div className="flex min-h-[100dvh] items-center justify-center bg-canvas p-6">
      <div className="card hud-corners max-w-md p-6 text-center">
        <div className="font-display text-[16px] font-semibold text-ink">The twin could not load</div>
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{message}</p>
        <p className="mt-2 text-[12px] leading-relaxed text-muted">
          Start the API with <code className="num text-holo">backend/.venv/Scripts/python.exe -m uvicorn backend.main:app --port 8000</code> and
          retry.
        </p>
        <button type="button" className="btn-primary mt-4" onClick={() => void retry()}>
          Retry
        </button>
      </div>
    </div>
  )
}

function MobileInspectorSheet() {
  const open = useTwinStore((s) => s.sheetOpen)
  const setOpen = useTwinStore((s) => s.setSheetOpen)
  const tab = useTwinStore((s) => s.inspectorTab)
  const mode = useTwinStore((s) => s.mode)
  const label =
    mode === 'live' && tab === 'simulate'
      ? 'Live Twin'
      : tab === 'simulate'
        ? 'What-If Simulator'
        : tab === 'insights'
          ? 'Anomaly Radar'
          : 'Copilot'

  return (
    <div
      className="relative z-20 flex shrink-0 flex-col overflow-hidden rounded-t-2xl border-t border-line/80 bg-[rgba(5,11,23,0.97)] shadow-[0_-12px_40px_rgba(0,0,0,0.55)] lg:hidden"
      style={{
        height: open ? 'min(56dvh, 540px)' : '48px',
        transition: 'height 280ms cubic-bezier(0.2, 0.8, 0.2, 1)',
      }}
    >
      <button
        type="button"
        className="tap flex shrink-0 items-center justify-between border-b border-line/60 px-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-2"
        aria-expanded={open}
        aria-label={open ? 'Collapse inspector sheet' : 'Expand inspector sheet'}
        onClick={() => {
          playClick()
          setOpen(!open)
        }}
      >
        <span>{label}</span>
        <ChevronUp
          size={18}
          className="transition-transform duration-300"
          style={{ transform: open ? 'rotate(180deg)' : 'rotate(0deg)' }}
        />
      </button>
      <div
        className={`min-h-0 flex-1 overflow-hidden ${open ? '' : 'pointer-events-none invisible'}`}
        aria-hidden={!open}
      >
        <Suspense fallback={<HoloSkeleton className="m-3 h-[80%]" lines={6} />}>
          <RightInspector />
        </Suspense>
      </div>
    </div>
  )
}

export default function App() {
  const bootstrap = useTwinStore((s) => s.bootstrap)
  const loading = useTwinStore((s) => s.loading)
  const error = useTwinStore((s) => s.error)
  const mode = useTwinStore((s) => s.mode)
  const timeline = useTwinStore((s) => s.timeline)
  const motionMode = useTwinStore((s) => s.motion)
  const selectedNode = useTwinStore((s) => s.selectedNode)
  const selectNode = useTwinStore((s) => s.selectNode)
  const mobile = useMobileHud()
  const [booting, setBooting] = useState(true)

  useEffect(() => {
    void bootstrap()
  }, [bootstrap])

  // Reflect the Motion toggle on <html> so CSS animations follow too.
  useEffect(() => {
    document.documentElement.classList.toggle('motion-reduced', motionMode === 'reduced')
  }, [motionMode])

  // Escape clears the selected 3D node.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && selectedNode) selectNode(null)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [selectedNode, selectNode])

  if (loading && !timeline) return <LoadingScreen />
  if (error && !timeline) return <ErrorScreen message={error} />

  return (
    <MotionConfig reducedMotion={motionMode === 'reduced' ? 'always' : 'user'}>
      <div className="app-shell relative flex h-[100dvh] flex-col overflow-hidden" data-mode={mode}>
        <Atmosphere />
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[2] transition-opacity duration-700 ease-out"
          style={{
            background: 'radial-gradient(ellipse 70% 55% at 50% 35%, rgba(124,58,237,0.12), transparent 72%)',
            opacity: mode === 'whatif' ? 1 : 0,
          }}
        />
        <AnimatePresence>{booting && <BootSequence reduced={motionMode === 'reduced'} onDone={() => setBooting(false)} />}</AnimatePresence>
        <div className={`relative z-[3] flex min-h-0 flex-1 flex-col ${booting ? 'invisible' : ''}`}>
          <TopBar />
          <AnimatePresence mode="wait" initial={false}>
            {mode === 'vault' ? (
              <motion.div
                key="vault"
                className="min-h-0 flex-1 overflow-y-auto"
                initial={{ opacity: 0, y: 10, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.995 }}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              >
                <Suspense fallback={<HoloSkeleton className="mx-4 mt-4 h-[60dvh]" lines={8} />}>
                  <VaultView />
                </Suspense>
              </motion.div>
            ) : (
              <motion.main
                key="console"
                className="mx-auto grid min-h-0 w-full max-w-[1720px] flex-1 grid-cols-1 gap-3 overflow-y-auto p-3 sm:p-4 lg:grid-cols-[310px_minmax(0,1fr)_390px] lg:overflow-hidden"
                initial={{ opacity: 0, y: 10, scale: 0.995 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.995 }}
                transition={{ type: 'spring', stiffness: 380, damping: 34 }}
              >
                <div className="order-2 min-w-0 lg:order-1 lg:min-h-0">
                  <LeftRail />
                </div>
                <div className="order-1 min-w-0 lg:order-2 lg:min-h-0">
                  <Suspense fallback={<HoloSkeleton className="h-[min(60dvh,600px)] min-h-[340px] w-full lg:h-full" lines={5} />}>
                    <TwinViewport3D />
                  </Suspense>
                </div>
                {!mobile && (
                  <div className="order-3 min-w-0 lg:min-h-0">
                    <Suspense fallback={<HoloSkeleton className="h-[70dvh] lg:h-full" lines={6} />}>
                      <RightInspector />
                    </Suspense>
                  </div>
                )}
              </motion.main>
            )}
          </AnimatePresence>
          {mobile && mode !== 'vault' && <MobileInspectorSheet />}
          <BottomNav />
        </div>
        <Suspense fallback={null}>
          <MathDrawer />
        </Suspense>
        <LogEntryModal />
        <ImportModal />
        <Toast />
      </div>
    </MotionConfig>
  )
}
