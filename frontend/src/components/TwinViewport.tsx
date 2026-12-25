import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { ContactShadows, Html, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { useView } from '../lib/derive'
import { STATUS_BG, STATUS_COLOR, formatClock, signed } from '../lib/format'
import { useTwinStore } from '../store/useTwinStore'
import type { NodeInfo, NodeKey } from '../types'

function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)').matches : false,
  )
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const handler = () => setReduced(mq.matches)
    mq.addEventListener('change', handler)
    return () => mq.removeEventListener('change', handler)
  }, [])
  return reduced
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas')
    return Boolean(window.WebGLRenderingContext && (canvas.getContext('webgl2') || canvas.getContext('webgl')))
  } catch {
    return false
  }
}

const CLAY = '#EFEAE2'
const INK = '#101828'

interface PartProps {
  geometry: THREE.BufferGeometry
  position: [number, number, number]
  rotation?: [number, number, number]
  scale?: number | [number, number, number]
  regions: NodeKey[]
  activeNode: NodeKey | null
  activeColor: string
  wireframe: boolean
}

function BodyPart({ geometry, position, rotation, scale, regions, activeNode, activeColor, wireframe }: PartProps) {
  const highlighted = activeNode !== null && regions.includes(activeNode)
  return (
    <group position={position} rotation={rotation} scale={scale}>
      <mesh geometry={geometry} castShadow receiveShadow>
        <meshPhysicalMaterial
          color={CLAY}
          roughness={0.52}
          metalness={0}
          clearcoat={0.18}
          clearcoatRoughness={0.65}
          sheen={0.35}
          sheenRoughness={0.8}
          sheenColor="#ffffff"
          emissive={highlighted ? activeColor : '#000000'}
          emissiveIntensity={highlighted ? 0.32 : 0}
        />
      </mesh>
      <mesh geometry={geometry} scale={1.004}>
        <meshBasicMaterial color={INK} wireframe transparent opacity={highlighted ? 0.2 : 0.065} depthWrite={false} />
      </mesh>
      {wireframe && (
        <mesh geometry={geometry} scale={1.008}>
          <meshBasicMaterial color="#5B6B8C" wireframe transparent opacity={highlighted ? 0.5 : 0.24} depthWrite={false} />
        </mesh>
      )}
    </group>
  )
}

function StressRings({ color, score, reducedMotion }: { color: string; score: number; reducedMotion: boolean }) {
  const group = useRef<THREE.Group>(null)
  const speed = 0.18 + (Math.max(0, Math.min(100, score)) / 100) * 0.85
  useFrame((_, delta) => {
    if (!group.current || reducedMotion) return
    group.current.children.forEach((child, index) => {
      child.rotation.z += delta * speed * (index % 2 === 0 ? 1 : -1.25)
    })
  })
  const rings = [0.36, 0.46, 0.56]
  return (
    <group ref={group} position={[0, 1.22, 0]} rotation={[Math.PI / 2, 0, 0]}>
      {rings.map((radius, index) => (
        <mesh key={radius} rotation={[0, 0, index * 0.85]}>
          <torusGeometry args={[radius, 0.0045, 8, 96, Math.PI * 1.15]} />
          <meshBasicMaterial color={color} transparent opacity={0.55 - index * 0.12} />
        </mesh>
      ))}
    </group>
  )
}

function RadialFloor() {
  const geometry = useMemo(() => {
    const points: number[] = []
    const radii = [0.55, 0.95, 1.35, 1.75, 2.15, 2.55]
    const segments = 72
    for (const radius of radii) {
      for (let i = 0; i < segments; i++) {
        const a0 = (i / segments) * Math.PI * 2
        const a1 = ((i + 1) / segments) * Math.PI * 2
        points.push(Math.cos(a0) * radius, 0, Math.sin(a0) * radius, Math.cos(a1) * radius, 0, Math.sin(a1) * radius)
      }
    }
    for (let i = 0; i < 18; i++) {
      const angle = (i / 18) * Math.PI * 2
      points.push(Math.cos(angle) * 0.55, 0, Math.sin(angle) * 0.55, Math.cos(angle) * 2.55, 0, Math.sin(angle) * 2.55)
    }
    const buffer = new THREE.BufferGeometry()
    buffer.setAttribute('position', new THREE.Float32BufferAttribute(points, 3))
    return buffer
  }, [])
  return (
    <lineSegments geometry={geometry} position={[0, 0.002, 0]}>
      <lineBasicMaterial color="#D3D9E2" transparent opacity={0.9} />
    </lineSegments>
  )
}

interface HotspotProps {
  nodeKey: NodeKey
  position: [number, number, number]
  node: NodeInfo
  selected: boolean
  reducedMotion: boolean
}

function Hotspot({ nodeKey, position, node, selected, reducedMotion }: HotspotProps) {
  const selectNode = useTwinStore((s) => s.selectNode)
  const color = STATUS_COLOR[node.status]
  const radius = 17
  const circumference = 2 * Math.PI * radius
  const dash = (Math.max(0, Math.min(100, node.score)) / 100) * circumference
  const pulse = node.status !== 'optimal' && !reducedMotion
  return (
    <Html position={position} center zIndexRange={[25, 0]}>
      <button
        type="button"
        onClick={(event) => {
          event.stopPropagation()
          selectNode(selected ? null : nodeKey)
        }}
        aria-label={`${node.label}: score ${node.score.toFixed(0)}, ${node.status}`}
        aria-pressed={selected}
        title={`${node.label} — ${node.primary_metric}`}
        className={`relative flex h-11 w-11 items-center justify-center rounded-full border bg-white/95 shadow-float transition hover:scale-105 focus:outline-none focus-visible:ring-2 focus-visible:ring-ink/50 ${
          pulse ? 'hotspot-pulse' : ''
        }`}
        style={{ color, borderColor: selected ? INK : '#E4E7EC' }}
      >
        <svg width="40" height="40" viewBox="0 0 44 44" className="absolute inset-0 m-auto" aria-hidden="true">
          <circle cx="22" cy="22" r={radius} fill="none" stroke="#E4E7EC" strokeWidth="3.5" />
          <circle
            cx="22"
            cy="22"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeDasharray={`${dash} ${circumference}`}
            transform="rotate(-90 22 22)"
          />
        </svg>
        <span className="num relative text-[12px] font-semibold text-ink">{Math.round(node.score)}</span>
      </button>
    </Html>
  )
}

interface SceneProps {
  nodes: Record<NodeKey, NodeInfo>
  activeNode: NodeKey | null
  selectedNode: NodeKey | null
  reducedMotion: boolean
  wireframe: boolean
  autoRotate: boolean
  resetSignal: number
}

function Scene({ nodes, activeNode, selectedNode, reducedMotion, wireframe, autoRotate, resetSignal }: SceneProps) {
  const controls = useThree((state) => state.controls) as { reset?: () => void } | null
  useEffect(() => {
    if (resetSignal > 0 && controls && typeof controls.reset === 'function') controls.reset()
  }, [resetSignal, controls])
  const geometries = useMemo(() => {
    const torsoProfile: [number, number][] = [
      [0.115, 0.84],
      [0.175, 0.87],
      [0.185, 0.95],
      [0.16, 1.05],
      [0.148, 1.15],
      [0.172, 1.29],
      [0.192, 1.41],
      [0.178, 1.49],
      [0.115, 1.53],
      [0.062, 1.555],
    ]
    return {
      torso: new THREE.LatheGeometry(
        torsoProfile.map(([x, y]) => new THREE.Vector2(x, y)),
        56,
      ),
      head: new THREE.SphereGeometry(0.112, 44, 32),
      neck: new THREE.CylinderGeometry(0.048, 0.058, 0.09, 28),
      shoulder: new THREE.SphereGeometry(0.072, 32, 24),
      upperArm: new THREE.CapsuleGeometry(0.048, 0.24, 8, 24),
      lowerArm: new THREE.CapsuleGeometry(0.04, 0.22, 8, 24),
      hand: new THREE.SphereGeometry(0.045, 24, 20),
      pelvis: new THREE.SphereGeometry(0.15, 36, 24),
      thigh: new THREE.CapsuleGeometry(0.072, 0.3, 8, 24),
      calf: new THREE.CapsuleGeometry(0.052, 0.28, 8, 24),
      foot: new THREE.SphereGeometry(0.06, 24, 18),
    }
  }, [])

  const active = activeNode ? nodes[activeNode] : null
  const activeColor = active ? STATUS_COLOR[active.status] : '#667085'

  const hotspots: { key: NodeKey; position: [number, number, number] }[] = [
    { key: 'cns', position: [0.0, 1.97, 0.0] },
    { key: 'cardiovascular', position: [0.31, 1.42, 0.1] },
    { key: 'respiratory', position: [-0.31, 1.46, 0.1] },
    { key: 'metabolic', position: [0.0, 1.07, 0.36] },
    { key: 'musculoskeletal', position: [0.33, 0.6, 0.08] },
  ]

  const parts: {
    id: string
    geometry: THREE.BufferGeometry
    position: [number, number, number]
    rotation?: [number, number, number]
    scale?: number | [number, number, number]
    regions: NodeKey[]
  }[] = [
    { id: 'torso', geometry: geometries.torso, position: [0, 0, 0], scale: [1, 1, 0.62], regions: ['cardiovascular', 'respiratory'] },
    { id: 'neck', geometry: geometries.neck, position: [0, 1.575, 0], regions: ['cns'] },
    { id: 'head', geometry: geometries.head, position: [0, 1.705, 0], scale: [0.92, 1.14, 0.98], regions: ['cns'] },
    { id: 'pelvis', geometry: geometries.pelvis, position: [0, 0.855, 0], scale: [1.12, 0.72, 0.7], regions: ['metabolic'] },
    { id: 'shoulder-l', geometry: geometries.shoulder, position: [-0.198, 1.445, 0], regions: ['musculoskeletal'] },
    { id: 'shoulder-r', geometry: geometries.shoulder, position: [0.198, 1.445, 0], regions: ['musculoskeletal'] },
    { id: 'upper-arm-l', geometry: geometries.upperArm, position: [-0.243, 1.27, 0], rotation: [0, 0, 0.1], regions: ['musculoskeletal'] },
    { id: 'upper-arm-r', geometry: geometries.upperArm, position: [0.243, 1.27, 0], rotation: [0, 0, -0.1], regions: ['musculoskeletal'] },
    { id: 'lower-arm-l', geometry: geometries.lowerArm, position: [-0.27, 0.985, 0.01], rotation: [0, 0, 0.03], regions: ['musculoskeletal'] },
    { id: 'lower-arm-r', geometry: geometries.lowerArm, position: [0.27, 0.985, 0.01], rotation: [0, 0, -0.03], regions: ['musculoskeletal'] },
    { id: 'hand-l', geometry: geometries.hand, position: [-0.278, 0.83, 0.02], regions: ['musculoskeletal'] },
    { id: 'hand-r', geometry: geometries.hand, position: [0.278, 0.83, 0.02], regions: ['musculoskeletal'] },
    { id: 'thigh-l', geometry: geometries.thigh, position: [-0.098, 0.6, 0], regions: ['musculoskeletal'] },
    { id: 'thigh-r', geometry: geometries.thigh, position: [0.098, 0.6, 0], regions: ['musculoskeletal'] },
    { id: 'calf-l', geometry: geometries.calf, position: [-0.102, 0.24, 0], regions: ['musculoskeletal'] },
    { id: 'calf-r', geometry: geometries.calf, position: [0.102, 0.24, 0], regions: ['musculoskeletal'] },
    { id: 'foot-l', geometry: geometries.foot, position: [-0.102, 0.04, 0.06], scale: [0.85, 0.5, 1.7], regions: ['musculoskeletal'] },
    { id: 'foot-r', geometry: geometries.foot, position: [0.102, 0.04, 0.06], scale: [0.85, 0.5, 1.7], regions: ['musculoskeletal'] },
  ]

  return (
    <>
      <color attach="background" args={['#F7F8FA']} />
      <hemisphereLight args={['#ffffff', '#e7e2d9', 0.8]} />
      <directionalLight
        position={[3.5, 5, 4]}
        intensity={2.3}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
        shadow-bias={-0.0005}
      />
      <directionalLight position={[-4, 2.5, 1.5]} intensity={0.85} color="#dbe6ff" />
      <directionalLight position={[-1, 3.2, -4.5]} intensity={1.6} color="#fff1dc" />

      <group position={[0, 0, 0]}>
        {parts.map((part) => (
          <BodyPart
            key={part.id}
            geometry={part.geometry}
            position={part.position}
            rotation={part.rotation}
            scale={part.scale}
            regions={part.regions}
            activeNode={activeNode}
            activeColor={activeColor}
            wireframe={wireframe}
          />
        ))}
        <StressRings color={activeColor} score={active ? active.score : 55} reducedMotion={reducedMotion} />
      </group>

      <RadialFloor />
      <ContactShadows position={[0, 0.001, 0]} opacity={0.3} scale={5} blur={2.6} far={4.5} resolution={512} color={INK} />

      {hotspots.map((spot) => (
        <Hotspot
          key={spot.key}
          nodeKey={spot.key}
          position={spot.position}
          node={nodes[spot.key]}
          selected={selectedNode === spot.key}
          reducedMotion={reducedMotion}
        />
      ))}

      <OrbitControls
        makeDefault
        target={[0, 1.02, 0]}
        enablePan={false}
        enableDamping
        dampingFactor={0.08}
        minDistance={2.5}
        maxDistance={6}
        minPolarAngle={Math.PI * 0.28}
        maxPolarAngle={Math.PI * 0.56}
        autoRotate={autoRotate && !reducedMotion}
        autoRotateSpeed={0.9}
      />
    </>
  )
}

function Scrubber() {
  const timeline = useTwinStore((s) => s.timeline)
  const scrubIndex = useTwinStore((s) => s.scrubIndex)
  const setScrubIndex = useTwinStore((s) => s.setScrubIndex)
  const view = useView()
  const [playing, setPlaying] = useState(false)

  const total = timeline ? timeline.days.length + timeline.forecast.length : 1
  const dayCount = timeline?.days.length ?? 0

  useEffect(() => {
    if (!playing || !timeline) return
    const timer = window.setInterval(() => {
      const next = useTwinStore.getState().scrubIndex + 1
      if (next >= total) {
        setPlaying(false)
        return
      }
      void useTwinStore.getState().setScrubIndex(next)
    }, 650)
    return () => window.clearInterval(timer)
  }, [playing, timeline, total])

  if (!timeline || !view) return null

  const forecast = view.forecast
  const sub = forecast
    ? `${forecast.label} · ${formatClock(forecast.clock_hour)} · Alertness ${forecast.alertness.toFixed(0)}`
    : view.isWhatIf
      ? `Simulated · ${view.dateLabel}`
      : `${view.dateLabel} · ${view.subLabel}`

  return (
    <div className="frost pointer-events-auto absolute bottom-3 left-1/2 z-20 w-[min(94%,660px)] -translate-x-1/2 px-4 py-3">
      <div className="mb-2 flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <button
            type="button"
            className="btn h-7 w-7 !p-0"
            onClick={() => setPlaying((p) => !p)}
            aria-label={playing ? 'Pause timeline' : 'Play timeline'}
          >
            {playing ? (
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <rect x="1.5" y="1" width="2.5" height="8" fill="currentColor" />
                <rect x="6" y="1" width="2.5" height="8" fill="currentColor" />
              </svg>
            ) : (
              <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
                <path d="M2 1l7 4-7 4z" fill="currentColor" />
              </svg>
            )}
          </button>
          <div className="min-w-0">
            <div className="truncate text-[13px] font-semibold text-ink">{sub}</div>
          </div>
        </div>
        <div className="flex items-center gap-1.5">
          <span className="num text-[18px] font-semibold text-ink">{view.readiness.score.toFixed(1)}</span>
          <span className={`chip ${STATUS_BG[view.readiness.status]}`}>{view.readiness.label}</span>
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={total - 1}
        step={1}
        value={scrubIndex}
        aria-label="Timeline scrubber: 30 past days and 72 hour forecast"
        onChange={(event) => void setScrubIndex(Number(event.target.value))}
        className="h-1.5 w-full cursor-pointer appearance-none rounded-full"
        style={{
          background: `linear-gradient(to right, #101828 0%, #101828 ${(scrubIndex / (total - 1)) * 100}%, #D0D5DD ${
            (scrubIndex / (total - 1)) * 100
          }%, #D0D5DD ${((dayCount - 1) / (total - 1)) * 100}%, #BFDBFE ${((dayCount - 1) / (total - 1)) * 100}%, #BFDBFE 100%)`,
        }}
      />
      <div className="mt-1.5 flex items-center justify-between text-[10.5px] text-muted">
        <span>{timeline.days[0]?.label ?? ''}</span>
        <span>Today</span>
        <span className="text-[#1D4ED8]">Forecast +72h</span>
      </div>
    </div>
  )
}

function NodeInspectorCard() {
  const view = useView()
  const selectedNode = useTwinStore((s) => s.selectedNode)
  const selectNode = useTwinStore((s) => s.selectNode)
  const whatIf = useTwinStore((s) => s.whatIf)
  if (!view || !selectedNode) return null
  const node = view.nodes[selectedNode]
  const delta = view.isWhatIf && whatIf ? whatIf.deltas.nodes[selectedNode]?.score : null
  return (
    <div className="frost pointer-events-auto absolute left-3 top-3 z-20 w-[min(88%,300px)] p-3.5 sm:left-4 sm:top-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="label">Node Inspector</div>
          <div className="mt-0.5 text-[15px] font-semibold text-ink">{node.label}</div>
        </div>
        <button className="btn h-6 w-6 !p-0 text-muted" onClick={() => selectNode(null)} aria-label="Close node inspector">
          ×
        </button>
      </div>
      <div className="mt-2 flex items-center gap-2">
        <span className="num text-[28px] font-semibold leading-none text-ink">{node.score.toFixed(1)}</span>
        <span className={`chip ${STATUS_BG[node.status]}`}>{node.status === 'optimal' ? 'Optimal' : node.status === 'caution' ? 'Caution' : 'Overload'}</span>
        {delta !== null && delta !== undefined && (
          <span className={`num chip ${delta >= 0 ? 'bg-[#ECFDF3] text-optimal' : 'bg-[#FFF1F3] text-overload'}`}>{signed(delta, 1)} what-if</span>
        )}
      </div>
      {node.primary_metric && <div className="num mt-2 text-[12px] text-ink-2">{node.primary_metric}</div>}
      {node.explanation && <p className="mt-1.5 text-[12px] leading-relaxed text-ink-2">{node.explanation}</p>}
    </div>
  )
}

interface BoundaryProps {
  children: ReactNode
  fallback: ReactNode
}

class TwinErrorBoundary extends Component<BoundaryProps, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: unknown) {
    console.warn('3D twin render failed; showing the 2D anatomical fallback.', error)
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

const SVG_SPOTS: { key: NodeKey; x: number; y: number }[] = [
  { key: 'cns', x: 100, y: 52 },
  { key: 'cardiovascular', x: 84, y: 122 },
  { key: 'respiratory', x: 116, y: 122 },
  { key: 'metabolic', x: 100, y: 176 },
  { key: 'musculoskeletal', x: 142, y: 290 },
]

function SvgTwinFallback({
  nodes,
  selectedNode,
  onSelect,
}: {
  nodes: Record<NodeKey, NodeInfo>
  selectedNode: NodeKey | null
  onSelect: (key: NodeKey) => void
}) {
  return (
    <div className="flex h-full w-full items-center justify-center p-4">
      <svg
        viewBox="0 0 200 420"
        role="img"
        aria-label="2D anatomical twin fallback with five interactive physiological nodes"
        className="h-full max-h-[520px] w-auto"
      >
        <defs>
          <radialGradient id="twin-floor" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#E4E7EC" stopOpacity="0.75" />
            <stop offset="100%" stopColor="#F7F8FA" stopOpacity="0" />
          </radialGradient>
          <linearGradient id="twin-clay" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#F6F3EE" />
            <stop offset="100%" stopColor="#E2DDD4" />
          </linearGradient>
        </defs>
        <ellipse cx="100" cy="392" rx="80" ry="16" fill="url(#twin-floor)" />
        <g fill="url(#twin-clay)" stroke="#C9D1DC" strokeWidth="1.2" strokeLinejoin="round">
          <ellipse cx="100" cy="52" rx="23" ry="28" />
          <rect x="92" y="78" width="16" height="16" rx="4" />
          <path d="M64 98 Q100 88 136 98 L142 124 Q138 162 126 198 L122 222 L78 222 L74 198 Q62 162 58 124 Z" />
          <path d="M64 100 Q48 114 44 152 L40 196 Q40 207 48 207 Q55 207 56 196 L61 152 Q65 124 73 108 Z" />
          <path d="M136 100 Q152 114 156 152 L160 196 Q160 207 152 207 Q145 207 144 196 L139 152 Q135 124 127 108 Z" />
          <path d="M78 218 L99 218 L97 302 L95 380 Q95 391 86 391 Q78 391 78 380 L78 302 Z" />
          <path d="M101 218 L122 218 L122 302 L122 380 Q122 391 114 391 Q105 391 105 380 L103 302 Z" />
        </g>
        {SVG_SPOTS.map((spot) => {
          const node = nodes[spot.key]
          if (!node) return null
          const color = STATUS_COLOR[node.status]
          const selected = selectedNode === spot.key
          const label = `${node.label}: score ${node.score.toFixed(0)} of 100, ${node.status}`
          return (
            <g
              key={spot.key}
              role="button"
              tabIndex={0}
              aria-label={label}
              aria-pressed={selected}
              onClick={() => onSelect(spot.key)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                  event.preventDefault()
                  onSelect(spot.key)
                }
              }}
              style={{ cursor: 'pointer', outline: 'none' }}
            >
              <circle cx={spot.x} cy={spot.y} r={selected ? 22 : 17} fill={color} opacity={selected ? 0.2 : 0.12} />
              <circle cx={spot.x} cy={spot.y} r={selected ? 9 : 7.5} fill="#FFFFFF" stroke={color} strokeWidth={3}>
                <animate attributeName="r" values={selected ? '8;10;8' : '7;8.5;7'} dur="2.4s" repeatCount="indefinite" />
              </circle>
              <circle cx={spot.x} cy={spot.y} r={3} fill={color} />
            </g>
          )
        })}
      </svg>
    </div>
  )
}

export function TwinViewport() {
  const view = useView()
  const selectedNode = useTwinStore((s) => s.selectedNode)
  const selectNode = useTwinStore((s) => s.selectNode)
  const activeSystem = useTwinStore((s) => s.activeSystem)
  const reducedMotion = usePrefersReducedMotion()
  const webgl = useMemo(supportsWebGL, [])
  const [wireframe, setWireframe] = useState(false)
  const [autoRotate, setAutoRotate] = useState(false)
  const [resetSignal, setResetSignal] = useState(0)

  if (!view) return null

  const activeNode: NodeKey | null = selectedNode ?? (activeSystem === 'all' ? null : activeSystem)
  const fallback = <SvgTwinFallback nodes={view.nodes} selectedNode={selectedNode} onSelect={selectNode} />

  return (
    <section className="relative min-h-[540px] overflow-hidden rounded-card border border-line bg-canvas shadow-card lg:h-full">
      {webgl ? (
        <div
          className="absolute inset-0"
          role="img"
          aria-label={`3D physiological twin. Readiness ${view.readiness.score.toFixed(0)} of 100, ${view.readiness.label}.`}
        >
          <TwinErrorBoundary fallback={fallback}>
            <Canvas
              shadows
              dpr={[1, 2]}
              camera={{ fov: 30, position: [0.7, 1.38, 3.95], near: 0.1, far: 30 }}
              gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
            >
              <Scene
                nodes={view.nodes}
                activeNode={activeNode}
                selectedNode={selectedNode}
                reducedMotion={reducedMotion}
                wireframe={wireframe}
                autoRotate={autoRotate}
                resetSignal={resetSignal}
              />
            </Canvas>
          </TwinErrorBoundary>
        </div>
      ) : (
        <div className="absolute inset-0">{fallback}</div>
      )}

      {webgl && (
        <div className="absolute left-3 top-3 z-10 flex flex-wrap gap-1.5 sm:left-4 sm:top-4">
          <button type="button" className="btn h-8 px-2.5 text-[12px]" onClick={() => setResetSignal((value) => value + 1)}>
            Camera Reset
          </button>
          <button
            type="button"
            aria-pressed={wireframe}
            className={`btn h-8 px-2.5 text-[12px] ${wireframe ? 'border-ink/70 text-ink' : ''}`}
            onClick={() => setWireframe((value) => !value)}
          >
            Wireframe
          </button>
          <button
            type="button"
            aria-pressed={autoRotate}
            className={`btn h-8 px-2.5 text-[12px] ${autoRotate ? 'border-ink/70 text-ink' : ''}`}
            onClick={() => setAutoRotate((value) => !value)}
            disabled={reducedMotion}
            title={reducedMotion ? 'Auto-rotate is off because reduced motion is preferred' : undefined}
          >
            Auto-Rotate
          </button>
        </div>
      )}

      <NodeInspectorCard />

      <div className="pointer-events-none absolute right-3 top-3 z-10 sm:right-4 sm:top-4">
        <div className="frost px-3 py-2 text-right">
          <div className="label">{view.isForecast ? 'Forecast' : view.isWhatIf ? 'Simulated' : 'Live Twin'}</div>
          <div className="num text-[13px] font-semibold text-ink">{view.dateLabel}</div>
          {view.alertness !== null && checkAlertness(view.alertness) && (
            <div className="num text-[11px] text-ink-2">Alertness {view.alertness.toFixed(0)}</div>
          )}
        </div>
      </div>

      <Scrubber />
    </section>
  )
}

function checkAlertness(value: number): boolean {
  return Number.isFinite(value)
}
