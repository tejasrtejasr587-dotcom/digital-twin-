import { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import { Check, Send, Sparkles, Trash2, Wand2 } from 'lucide-react'
import { signed } from '../lib/format'
import { playClick } from '../lib/ProceduralAudio'
import { useTwinStore } from '../store/useTwinStore'
import type { ChatMessage, SupportingMetric } from '../types'

const STARTER_SUGGESTIONS = [
  'Why did my recovery dip?',
  'Simulate 5h sleep and 200mg caffeine at 5 PM',
  'Check my ACWR injury risk',
  "Build tomorrow's recovery protocol",
]

function MetricPills({ metrics }: { metrics: SupportingMetric[] }) {
  if (!metrics.length) return null
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {metrics.map((m, i) => {
        const status = (m.status ?? '').toLowerCase()
        const color = status.includes('overload') || status.includes('critical')
          ? '#F43F5E'
          : status.includes('caution')
            ? '#F59E0B'
            : status.includes('optimal')
              ? '#2DD4BF'
              : status.includes('elevated')
                ? '#F59E0B'
                : '#38BDF8'
        const value = typeof m.value === 'number' ? m.value : typeof m.simulated === 'number' ? m.simulated : undefined
        return (
          <span
            key={`${m.key}-${i}`}
            className="inline-flex items-baseline gap-1.5 rounded-lg border px-2 py-1 text-[11px]"
            style={{ borderColor: `${color}55`, background: `${color}14`, boxShadow: `0 0 12px ${color}22` }}
            title={m.label}
          >
            <span className="text-ink-2">{m.label}</span>
            {value !== undefined && (
              <span className="num font-semibold text-ink">
                {Number.isInteger(value) ? value.toFixed(0) : value.toFixed(1)}
                {m.unit ? <span className="ml-0.5 font-normal text-muted">{m.unit}</span> : null}
              </span>
            )}
            {typeof m.delta === 'number' && Math.abs(m.delta) >= 0.05 && (
              <span className="num font-medium" style={{ color: m.delta > 0 ? '#2DD4BF' : '#F43F5E' }}>
                {signed(m.delta, 1)}
              </span>
            )}
          </span>
        )
      })}
    </div>
  )
}

function SimulationPreviewCard({ message }: { message: ChatMessage }) {
  const preview = message.simulation_preview
  const applySimulationPreview = useTwinStore((s) => s.applySimulationPreview)
  const [applied, setApplied] = useState(false)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  if (!preview) return null
  const delta = preview.readiness_delta
  const color = delta > 0.05 ? '#2DD4BF' : delta < -0.05 ? '#F43F5E' : '#A78BFA'
  return (
    <motion.div
      initial={reduced ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      className="mt-2 rounded-control border border-sim/40 bg-sim/[0.08] p-2.5"
      style={{ boxShadow: '0 0 22px rgba(167,139,250,0.18)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="label flex items-center gap-1 text-sim">
          <Wand2 size={11} /> Simulation preview
        </span>
        <span className="num text-[13px] font-semibold" style={{ color, textShadow: `0 0 12px ${color}88` }}>
          {signed(delta, 1)} readiness
        </span>
      </div>
      <div className="mt-1 grid grid-cols-3 gap-1.5 text-center">
        <div className="rounded-md border border-line/60 bg-[rgba(3,7,18,0.5)] px-1 py-1">
          <div className="text-[9.5px] uppercase tracking-[0.12em] text-muted">Projected ACWR</div>
          <div className="num text-[13px] font-semibold text-ink">{preview.projected_acwr.toFixed(2)}</div>
        </div>
        <div className="rounded-md border border-line/60 bg-[rgba(3,7,18,0.5)] px-1 py-1">
          <div className="text-[9.5px] uppercase tracking-[0.12em] text-muted">Recovery delay</div>
          <div className="num text-[13px] font-semibold text-ink">{preview.recovery_delay_hours.toFixed(1)} h</div>
        </div>
        <div className="rounded-md border border-line/60 bg-[rgba(3,7,18,0.5)] px-1 py-1">
          <div className="text-[9.5px] uppercase tracking-[0.12em] text-muted">Sleep penalty</div>
          <div className="num text-[13px] font-semibold text-ink">{preview.sleep_efficiency_penalty_pct.toFixed(1)} pp</div>
        </div>
      </div>
      <button
        type="button"
        className="btn-sim mt-2 w-full !py-1.5"
        onClick={() => {
          playClick()
          void applySimulationPreview(preview.params).then(() => setApplied(true))
        }}
      >
        {applied ? <Check size={13} /> : <Sparkles size={13} />} {applied ? 'Applied to 3D Simulator' : 'Apply to 3D Simulator'}
      </button>
    </motion.div>
  )
}

export function CopilotPanel() {
  const messages = useTwinStore((s) => s.messages)
  const chatLoading = useTwinStore((s) => s.chatLoading)
  const sendChat = useTwinStore((s) => s.sendChat)
  const clearChat = useTwinStore((s) => s.clearChat)
  const [input, setInput] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages])

  const submit = (text: string) => {
    const trimmed = text.trim()
    if (!trimmed || chatLoading) return
    playClick()
    void sendChat(trimmed)
    setInput('')
  }

  const lastAssistant = [...messages].reverse().find((m) => m.role === 'assistant' && !m.pending)
  const suggestions = lastAssistant?.suggestions?.length ? lastAssistant.suggestions : STARTER_SUGGESTIONS

  return (
    <div className="flex h-full min-h-[420px] flex-col gap-2">
      <div className="flex items-center justify-between">
        <div>
          <div className="label">Twin Copilot</div>
          <div className="text-[12px] text-ink-2">Grounded answers computed from live twin engines — no hallucinations.</div>
        </div>
        {messages.length > 0 && (
          <button
            type="button"
            className="btn !py-1 text-[12px]"
            onClick={() => {
              playClick()
              void clearChat()
            }}
          >
            <Trash2 size={12} /> Clear
          </button>
        )}
      </div>

      <div
        ref={scrollRef}
        className="thin-scroll flex-1 space-y-2.5 overflow-y-auto rounded-control border border-line bg-[rgba(4,10,22,0.6)] p-2.5"
      >
        {messages.length === 0 && (
          <div className="rounded-control border border-dashed border-sim/35 bg-sim/[0.06] p-3 text-[12px] leading-relaxed text-ink-2">
            Ask about your readiness, biomarkers, training load, anomalies, or run a what-if scenario. Example:{' '}
            <span className="text-ink">&quot;What if I sleep 5.5 hours and take 300 mg caffeine at 9 pm?&quot;</span>
          </div>
        )}
        {messages.map((message) => (
          <div key={message.id} className={`flex ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
            <div
              className={`max-w-[94%] rounded-2xl px-3 py-2 text-[12.5px] leading-relaxed ${
                message.role === 'user'
                  ? 'border border-holo/50 bg-holo/15 text-ink'
                  : 'border border-line bg-[rgba(10,18,34,0.85)] text-ink'
              }`}
            >
              {message.pending ? (
                <span className="flex items-center gap-2 text-ink-2">
                  <span className="sonar inline-block h-1.5 w-1.5 rounded-full bg-holo text-holo" /> Querying twin engines…
                </span>
              ) : (
                <>
                  {message.intent && message.role === 'assistant' && (
                    <div className="mb-1 font-mono text-[9.5px] uppercase tracking-[0.16em] text-sim">intent · {message.intent}</div>
                  )}
                  <div className="whitespace-pre-wrap">{message.content}</div>
                  {message.supporting_metrics && message.supporting_metrics.length > 0 && (
                    <MetricPills metrics={message.supporting_metrics} />
                  )}
                  {message.simulation_preview && <SimulationPreviewCard message={message} />}
                  {message.tool_calls && message.tool_calls.length > 0 && (
                    <div className="mt-1.5 flex flex-wrap gap-1">
                      {message.tool_calls.map((call, index) => (
                        <span
                          key={index}
                          className="num inline-flex items-center gap-1 rounded-full border border-holo/25 bg-holo/[0.07] px-2 py-0.5 text-[10px] text-ink-2"
                          title={JSON.stringify(call.arguments)}
                        >
                          <span className="h-1.5 w-1.5 rounded-full bg-holo" style={{ boxShadow: '0 0 6px #38BDF8' }} />
                          {call.tool}
                        </span>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        ))}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {suggestions.slice(0, 4).map((suggestion) => (
          <button
            key={suggestion}
            type="button"
            className="quick-chip rounded-full border border-line bg-[rgba(10,18,34,0.7)] px-2.5 py-1 text-[11.5px] text-ink-2 transition hover:border-sim/60 hover:text-ink hover:shadow-sim"
            onClick={() => submit(suggestion)}
            disabled={chatLoading}
          >
            {suggestion}
          </button>
        ))}
      </div>

      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault()
          submit(input)
        }}
      >
        <input
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask your twin…"
          aria-label="Message the twin copilot"
          className="field min-w-0 flex-1 !rounded-control !px-3 !py-2 !text-[13px]"
        />
        <button type="submit" className="btn-primary" disabled={chatLoading || !input.trim()}>
          <Send size={13} /> Send
        </button>
      </form>
    </div>
  )
}
