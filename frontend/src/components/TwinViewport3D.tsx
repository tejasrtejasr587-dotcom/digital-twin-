import { Component, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html, OrbitControls } from '@react-three/drei'
import * as THREE from 'three'
import { motion } from 'framer-motion'
import {
  Activity,
  Box,
  Brain,
  Camera,
  Crosshair,
  HeartPulse,
  RotateCw,
  Wind,
  X,
  Flame,
  Bone,
  Layers,
} from 'lucide-react'
import { useView } from '../lib/derive'
import { deviceProfile, useMediaQuery, usePageVisible } from '../lib/device'
import { STATUS_COLOR, formatDateLabel } from '../lib/format'
import { startScanHum, stopScanHum } from '../lib/ProceduralAudio'
import { useTwinStore, type CameraPreset } from '../store/useTwinStore'
import type { NodeInfo, NodeKey, Status } from '../types'
import { AnimatedNumber } from './AnimatedNumber'

/* ------------------------------------------------------------------ *
 *  Anatomical geometry: a multi-part sculpted human (no bare capsule)
 * ------------------------------------------------------------------ */

type GeoSpec =
  | { kind: 'sphere'; args: [radius: number, widthSeg: number, heightSeg: number] }
  | { kind: 'capsule'; args: [radius: number, length: number, capSeg: number, radialSeg: number] }
  | { kind: 'cylinder'; args: [rTop: number, rBottom: number, height: number, radialSeg: number] }
  | { kind: 'box'; args: [w: number, h: number, d: number] }
  | { kind: 'lathe'; args: [radius: number, y: number][] }

interface BodyPart {
  name: string
  spec: GeoSpec
  pos: [number, number, number]
  rot?: [number, number, number]
  scale?: [number, number, number]
}

/** Sculpted torso profile (radius, height) revolved around the Y axis. */
const TORSO_PROFILE: [number, number][] = [
  [0.0, -0.21],
  [0.1, -0.205],
  [0.195, -0.15],
  [0.228, -0.05],
  [0.218, 0.06],
  [0.185, 0.18],
  [0.163, 0.3],
  [0.19, 0.44],
  [0.24, 0.58],
  [0.272, 0.72],
  [0.268, 0.84],
  [0.228, 0.93],
  [0.15, 1.0],
  [0.075, 1.035],
  [0.0, 1.04],
]

function mirror(part: BodyPart, side: 1 | -1, suffix: string): BodyPart {
  return {
    ...part,
    name: `${part.name}-${suffix}`,
    pos: [part.pos[0] * side, part.pos[1], part.pos[2]],
    rot: part.rot ? [part.rot[0], part.rot[1] * side, part.rot[2] * side] : undefined,
  }
}

const BODY_PARTS: BodyPart[] = [
  { name: 'cranium', spec: { kind: 'sphere', args: [1, 44, 32] }, pos: [0, 1.44, 0], scale: [0.212, 0.258, 0.235] },
  { name: 'jaw', spec: { kind: 'sphere', args: [1, 36, 24] }, pos: [0, 1.315, 0.028], scale: [0.162, 0.142, 0.17] },
  { name: 'neck', spec: { kind: 'cylinder', args: [0.068, 0.095, 0.21, 28] }, pos: [0, 1.15, -0.005] },
  { name: 'torso', spec: { kind: 'lathe', args: TORSO_PROFILE }, pos: [0, 0, 0], scale: [1, 1, 0.68] },
  { name: 'shoulders', spec: { kind: 'cylinder', args: [0.072, 0.088, 0.6, 28] }, pos: [0, 0.925, 0], rot: [0, 0, Math.PI / 2] },
  mirror({ name: 'deltoid', spec: { kind: 'sphere', args: [1, 28, 22] }, pos: [0.365, 0.905, 0], scale: [0.108, 0.102, 0.108] }, 1, 'R'),
  mirror({ name: 'deltoid', spec: { kind: 'sphere', args: [1, 28, 22] }, pos: [0.365, 0.905, 0], scale: [0.108, 0.102, 0.108] }, -1, 'L'),
  mirror({ name: 'biceps', spec: { kind: 'capsule', args: [0.062, 0.25, 8, 22] }, pos: [0.402, 0.7, 0], rot: [0, 0, 0.1] }, 1, 'R'),
  mirror({ name: 'biceps', spec: { kind: 'capsule', args: [0.062, 0.25, 8, 22] }, pos: [0.402, 0.7, 0], rot: [0, 0, 0.1] }, -1, 'L'),
  mirror({ name: 'elbow', spec: { kind: 'sphere', args: [0.06, 24, 18] }, pos: [0.43, 0.53, 0] }, 1, 'R'),
  mirror({ name: 'elbow', spec: { kind: 'sphere', args: [0.06, 24, 18] }, pos: [0.43, 0.53, 0] }, -1, 'L'),
  mirror({ name: 'forearm', spec: { kind: 'capsule', args: [0.052, 0.235, 8, 20] }, pos: [0.452, 0.36, 0.005], rot: [0, 0, 0.045] }, 1, 'R'),
  mirror({ name: 'forearm', spec: { kind: 'capsule', args: [0.052, 0.235, 8, 20] }, pos: [0.452, 0.36, 0.005], rot: [0, 0, 0.045] }, -1, 'L'),
  mirror({ name: 'hand', spec: { kind: 'sphere', args: [1, 22, 18] }, pos: [0.47, 0.17, 0.01], scale: [0.05, 0.088, 0.03] }, 1, 'R'),
  mirror({ name: 'hand', spec: { kind: 'sphere', args: [1, 22, 18] }, pos: [0.47, 0.17, 0.01], scale: [0.05, 0.088, 0.03] }, -1, 'L'),
  { name: 'pelvis', spec: { kind: 'sphere', args: [1, 36, 26] }, pos: [0, -0.16, 0], scale: [0.228, 0.155, 0.18] },
  mirror({ name: 'thigh', spec: { kind: 'capsule', args: [0.1, 0.4, 10, 24] }, pos: [0.122, -0.48, 0], rot: [0, 0, 0.02] }, 1, 'R'),
  mirror({ name: 'thigh', spec: { kind: 'capsule', args: [0.1, 0.4, 10, 24] }, pos: [0.122, -0.48, 0], rot: [0, 0, 0.02] }, -1, 'L'),
  mirror({ name: 'knee', spec: { kind: 'sphere', args: [0.078, 26, 20] }, pos: [0.132, -0.85, 0.012] }, 1, 'R'),
  mirror({ name: 'knee', spec: { kind: 'sphere', args: [0.078, 26, 20] }, pos: [0.132, -0.85, 0.012] }, -1, 'L'),
  mirror({ name: 'calf', spec: { kind: 'cylinder', args: [0.076, 0.046, 0.44, 26] }, pos: [0.136, -1.13, -0.006] }, 1, 'R'),
  mirror({ name: 'calf', spec: { kind: 'cylinder', args: [0.076, 0.046, 0.44, 26] }, pos: [0.136, -1.13, -0.006] }, -1, 'L'),
  mirror({ name: 'ankle', spec: { kind: 'sphere', args: [0.044, 20, 16] }, pos: [0.136, -1.36, 0] }, 1, 'R'),
  mirror({ name: 'ankle', spec: { kind: 'sphere', args: [0.044, 20, 16] }, pos: [0.136, -1.36, 0] }, -1, 'L'),
  mirror({ name: 'foot', spec: { kind: 'sphere', args: [1, 26, 18] }, pos: [0.136, -1.56, 0.055], scale: [0.06, 0.04, 0.145] }, 1, 'R'),
  mirror({ name: 'foot', spec: { kind: 'sphere', args: [1, 26, 18] }, pos: [0.136, -1.56, 0.055], scale: [0.06, 0.04, 0.145] }, -1, 'L'),
]

function buildGeometry(spec: GeoSpec, lowQuality = false): THREE.BufferGeometry {
  const half = (n: number) => Math.max(8, Math.round(n * (lowQuality ? 0.5 : 1)))
  switch (spec.kind) {
    case 'sphere': {
      const [r, w, h] = spec.args
      return new THREE.SphereGeometry(r, half(w), half(h))
    }
    case 'capsule': {
      const [r, len, cap, radial] = spec.args
      return new THREE.CapsuleGeometry(r, len, Math.max(4, cap >> 1), half(radial))
    }
    case 'cylinder': {
      const [rt, rb, h, radial] = spec.args
      return new THREE.CylinderGeometry(rt, rb, h, half(radial))
    }
    case 'box':
      return new THREE.BoxGeometry(...spec.args)
    case 'lathe':
      return new THREE.LatheGeometry(
        spec.args.map(([r, y]) => new THREE.Vector2(r, y)),
        lowQuality ? 28 : 64,
      )
  }
}

/* ------------------------------------------------------------------ *
 *  GLSL Fresnel hologram shader (scanlines + silhouette glow)
 * ------------------------------------------------------------------ */

const HOLO_VERTEX = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`

const HOLO_FRAGMENT = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  uniform float uTime;
  uniform float uScanSpeed;
  uniform float uIntensity;
  uniform float uOpacity;
  varying vec3 vNormalW;
  varying vec3 vViewDir;
  varying vec3 vWorldPos;

  void main() {
    float ndv = abs(dot(normalize(vNormalW), normalize(vViewDir)));
    float fresnel = pow(1.0 - ndv, 2.35);

    // animated micro-scanlines scrolling across the mesh
    float sweep = 0.5 + 0.5 * sin(vWorldPos.y * 95.0 - uTime * uScanSpeed * 3.0);
    float scanLine = smoothstep(0.84, 1.0, sweep);
    float fine = 0.5 + 0.5 * sin(vWorldPos.y * 440.0 + uTime * 1.6);
    // slow volumetric scan pulse travelling head to toe
    float pulse = smoothstep(0.93, 1.0, 0.5 + 0.5 * sin(vWorldPos.y * 4.2 - uTime * uScanSpeed));

    vec3 col = mix(uCore, uEdge, fresnel);
    col += uEdge * fresnel * 0.95;
    col += uEdge * scanLine * 0.32 * uIntensity;
    col += uCore * fine * 0.07;
    col += uEdge * pulse * 0.45 * uIntensity;

    float alpha = (0.055 + fresnel * 0.72 + scanLine * 0.08 * uIntensity + pulse * 0.1) * uOpacity;
    gl_FragColor = vec4(col * (0.55 + fresnel * 0.9 + scanLine * 0.25), clamp(alpha, 0.0, 1.0));
  }
`

interface HoloPalette {
  core: string
  edge: string
  scan: string
  speed: number
  intensity: number
}

function paletteFor(status: Status, isWhatIf: boolean): HoloPalette {
  if (isWhatIf) {
    return {
      core: '#8B5CF6',
      edge: status === 'overload' ? '#F43F5E' : status === 'caution' ? '#F59E0B' : '#A78BFA',
      scan: '#A78BFA',
      speed: 2.9,
      intensity: 1.35,
    }
  }
  return {
    core: '#38BDF8',
    edge: STATUS_COLOR[status],
    scan: '#38BDF8',
    speed: status === 'overload' ? 3.4 : status === 'caution' ? 2.6 : 1.9,
    intensity: status === 'overload' ? 1.5 : status === 'caution' ? 1.2 : 1,
  }
}

function nodeColor(status: Status, isWhatIf: boolean): string {
  if (isWhatIf) return status === 'overload' ? '#F43F5E' : status === 'caution' ? '#F59E0B' : '#A78BFA'
  return STATUS_COLOR[status]
}

/* ------------------------------------------------------------------ *
 *  Node anchors on the twin
 * ------------------------------------------------------------------ */

const NODE_POS: Record<NodeKey, [number, number, number]> = {
  cns: [0, 1.39, 0.15],
  cardiovascular: [-0.06, 0.7, 0.22],
  respiratory: [0.0, 0.9, 0.13],
  metabolic: [0, 0.22, 0.19],
  musculoskeletal: [0.19, -0.55, 0.12],
}

const NODE_ICON: Record<NodeKey, typeof Brain> = {
  cns: Brain,
  cardiovascular: HeartPulse,
  respiratory: Wind,
  metabolic: Flame,
  musculoskeletal: Bone,
}

const NODE_KEYS: NodeKey[] = ['cns', 'cardiovascular', 'respiratory', 'metabolic', 'musculoskeletal']

/* ------------------------------------------------------------------ *
 *  Scene pieces
 * ------------------------------------------------------------------ */

function HologramBody({
  palette,
  wireframe,
  pulseScale,
  lowQuality = false,
}: {
  palette: HoloPalette
  wireframe: boolean
  pulseScale: number
  lowQuality?: boolean
}) {
  const geometries = useMemo(
    () => BODY_PARTS.map((part) => buildGeometry(part.spec, lowQuality)),
    [lowQuality],
  )

  useEffect(() => () => geometries.forEach((g) => g.dispose()), [geometries])

  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      vertexShader: HOLO_VERTEX,
      fragmentShader: HOLO_FRAGMENT,
      uniforms: {
        uCore: { value: new THREE.Color('#38BDF8') },
        uEdge: { value: new THREE.Color('#2DD4BF') },
        uTime: { value: 0 },
        uScanSpeed: { value: 2 },
        uIntensity: { value: 1 },
        uOpacity: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })
  }, [])

  const wireMaterial = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color('#7DD3FC'),
        wireframe: true,
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    [],
  )

  useEffect(
    () => () => {
      material.dispose()
      wireMaterial.dispose()
    },
    [material, wireMaterial],
  )

  const target = useRef({ core: new THREE.Color(palette.core), edge: new THREE.Color(palette.edge) })

  useFrame((state, delta) => {
    const u = material.uniforms
    u.uTime.value = state.clock.elapsedTime
    u.uScanSpeed.value += (palette.speed - u.uScanSpeed.value) * Math.min(1, delta * 2)
    u.uIntensity.value += (palette.intensity - u.uIntensity.value) * Math.min(1, delta * 2)
    ;(u.uCore.value as THREE.Color).lerp(target.current.core, Math.min(1, delta * 3))
    ;(u.uEdge.value as THREE.Color).lerp(target.current.edge, Math.min(1, delta * 3))
    u.uOpacity.value = 0.92 + 0.08 * Math.sin(state.clock.elapsedTime * 2.2)
  })

  // refresh colour targets when the palette changes
  target.current.core.set(palette.core)
  target.current.edge.set(palette.edge)

  return (
    <group position={[0, -0.05, 0]} scale={[pulseScale, pulseScale, pulseScale]}>
      {BODY_PARTS.map((part, i) => (
        <mesh
          key={part.name}
          geometry={geometries[i]}
          position={part.pos}
          rotation={part.rot ?? [0, 0, 0]}
          scale={part.scale ?? [1, 1, 1]}
          material={material}
          renderOrder={1}
        />
      ))}
      {wireframe &&
        BODY_PARTS.map((part, i) => (
          <mesh
            key={`w-${part.name}`}
            geometry={geometries[i]}
            position={part.pos}
            rotation={part.rot ?? [0, 0, 0]}
            scale={part.scale ?? [1, 1, 1]}
            material={wireMaterial}
            renderOrder={2}
          />
        ))}
    </group>
  )
}

function ScanRings({ color, speed, reduced }: { color: string; speed: number; reduced: boolean }) {
  const rings = useRef<(THREE.Mesh | null)[]>([])
  const phases = useMemo(() => [0, 1.1, 2.2], [])
  useFrame((state) => {
    const t = reduced ? 0.6 : state.clock.elapsedTime
    rings.current.forEach((ring, i) => {
      if (!ring) return
      const y = -1.45 + ((t * speed * 0.32 + phases[i]) % 3.2)
      ring.position.y = y
    })
  })
  return (
    <group>
      {phases.map((_, i) => (
        <mesh
          key={i}
          ref={(m) => {
            rings.current[i] = m
          }}
          rotation={[Math.PI / 2, 0, 0]}
          position={[0, -1.2, 0]}
        >
          <torusGeometry args={[0.78 - i * 0.05, 0.0075, 10, 120]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.75 - i * 0.16}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  )
}

function ProjectionBeams({ color }: { color: string }) {
  return (
    <group>
      {/* Volumetric emitter cone rising from the platform */}
      <mesh position={[0, -0.72, 0]}>
        <coneGeometry args={[0.92, 1.9, 64, 1, true]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.05}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      {/* Thin vertical projection energy beams */}
      {[
        [-0.62, -0.22],
        [0.62, -0.22],
        [0, -0.5],
      ].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.1, z]}>
          <cylinderGeometry args={[0.0045, 0.0045, 3.5, 8, 1, true]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.3}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      ))}
    </group>
  )
}

function GyroBase({ color, reduced }: { color: string; reduced: boolean }) {
  const ringA = useRef<THREE.Group>(null)
  const ringB = useRef<THREE.Group>(null)
  const tickRing = useRef<THREE.Group>(null)
  const ticks = useMemo(
    () =>
      Array.from({ length: 36 }, (_, i) => {
        const a = (i / 36) * Math.PI * 2
        const long = i % 3 === 0
        return { x: Math.cos(a) * 0.93, z: Math.sin(a) * 0.93, a, long }
      }),
    [],
  )
  useFrame((_, delta) => {
    if (reduced) return
    if (ringA.current) ringA.current.rotation.y += delta * 0.35
    if (ringB.current) ringB.current.rotation.y -= delta * 0.55
    if (tickRing.current) tickRing.current.rotation.y += delta * 0.12
  })
  return (
    <group position={[0, -1.66, 0]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[1.08, 72]} />
        <meshBasicMaterial color="#071226" transparent opacity={0.85} />
      </mesh>
      <group ref={ringA}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[1.02, 0.009, 10, 128]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.7}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0.01, 0]}>
          <torusGeometry args={[0.86, 0.006, 10, 96, Math.PI * 1.25]} />
          <meshBasicMaterial
            color="#A78BFA"
            transparent
            opacity={0.6}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      <group ref={ringB}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <torusGeometry args={[0.76, 0.006, 10, 96]} />
          <meshBasicMaterial
            color="#2DD4BF"
            transparent
            opacity={0.5}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
      </group>
      <group ref={tickRing}>
        {ticks.map((tick, i) => (
          <mesh
            key={i}
            position={[tick.x, 0.012, tick.z]}
            rotation={[0, -tick.a, 0]}
          >
            <boxGeometry args={[tick.long ? 0.07 : 0.035, 0.004, 0.009]} />
            <meshBasicMaterial color={color} transparent opacity={tick.long ? 0.75 : 0.4} toneMapped={false} />
          </mesh>
        ))}
      </group>
      {/* emitter core */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.01, 0]}>
        <ringGeometry args={[0.16, 0.24, 48]} />
        <meshBasicMaterial
          color={color}
          transparent
          opacity={0.5}
          side={THREE.DoubleSide}
          blending={THREE.AdditiveBlending}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
    </group>
  )
}

/* Deterministic particle seeds (no Math.random) */
function makeParticleSeeds(count: number) {
  const seeds: { r: number; a: number; y: number; speed: number; size: number }[] = []
  for (let i = 0; i < count; i += 1) {
    const a = (i * 0.61803398875) % 1
    const b = (i * 0.75487766625) % 1
    const c = (i * 0.56984029099) % 1
    seeds.push({
      r: 0.55 + b * 0.95,
      a: a * Math.PI * 2,
      y: c * 3.5,
      speed: 0.14 + c * 0.26,
      size: 0.6 + a * 1.4,
    })
  }
  return seeds
}

function BioParticles({
  color,
  strain,
  reduced,
  count = 170,
}: {
  color: string
  strain: number
  reduced: boolean
  count?: number
}) {
  const COUNT = count
  const pointsRef = useRef<THREE.Points>(null)
  const seeds = useMemo(() => makeParticleSeeds(COUNT), [])
  const positions = useMemo(() => new Float32Array(COUNT * 3), [])
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    return g
  }, [positions])
  useEffect(() => () => geometry.dispose(), [geometry])

  useFrame((state) => {
    const t = reduced ? 0 : state.clock.elapsedTime
    const attr = geometry.getAttribute('position') as THREE.BufferAttribute
    for (let i = 0; i < COUNT; i += 1) {
      const s = seeds[i]
      const y = ((s.y + t * s.speed * (0.55 + 0.65 * strain)) % 3.5) - 1.6
      const wobble = reduced ? 0 : Math.sin(t * (0.6 + strain * 0.9) + i * 1.7) * 0.1 * strain
      const angle = s.a + t * 0.12 * (0.5 + 0.5 * strain) + wobble
      attr.setXYZ(i, Math.cos(angle) * s.r, y, Math.sin(angle) * s.r - 0.05)
    }
    attr.needsUpdate = true
    if (pointsRef.current) {
      pointsRef.current.rotation.y = reduced ? 0 : Math.sin(t * 0.15) * 0.15
    }
  })

  return (
    <points ref={pointsRef} geometry={geometry} frustumCulled={false}>
      <pointsMaterial
        color={color}
        size={0.032}
        sizeAttenuation
        transparent
        opacity={0.75}
        blending={THREE.AdditiveBlending}
        depthWrite={false}
        toneMapped={false}
      />
    </points>
  )
}

function LungGlow({ color, rr, reduced }: { color: string; rr: number; reduced: boolean }) {
  const left = useRef<THREE.Mesh>(null)
  const right = useRef<THREE.Mesh>(null)
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color),
        transparent: true,
        opacity: 0.15,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        toneMapped: false,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  )
  useEffect(() => {
    material.color.set(color)
  }, [color, material])
  useEffect(() => () => material.dispose(), [material])
  useFrame((state) => {
    const t = reduced ? 0 : state.clock.elapsedTime
    const phase = (t * Math.max(6, rr)) / 60
    const breath = 1 + 0.2 * Math.sin(phase * Math.PI * 2)
    const set = (m: THREE.Mesh | null) => {
      if (!m) return
      m.scale.set(0.8 * breath, 1.18 * breath, 0.5)
    }
    set(left.current)
    set(right.current)
    material.opacity = 0.13 + 0.07 * (breath - 1) * 5
  })
  return (
    <group position={[0, 0.865, 0.1]}>
      <mesh ref={left} position={[-0.108, 0, 0]} material={material}>
        <sphereGeometry args={[0.085, 24, 18]} />
      </mesh>
      <mesh ref={right} position={[0.108, 0, 0]} material={material}>
        <sphereGeometry args={[0.085, 24, 18]} />
      </mesh>
    </group>
  )
}

interface NodeMarkerProps {
  id: NodeKey
  info: NodeInfo
  color: string
  selected: boolean
  highlighted: boolean
  dimmed: boolean
  hr: number
  rr: number
  acwr: number
  reduced: boolean
  onSelect: (id: NodeKey) => void
}

function NodeMarker({ id, info, color, selected, highlighted, dimmed, hr, rr, acwr, reduced, onSelect }: NodeMarkerProps) {
  const group = useRef<THREE.Group>(null)
  const pulseGroup = useRef<THREE.Group>(null)
  const halo = useRef<THREE.Mesh>(null)
  const [hovered, setHovered] = useState(false)
  const pos = NODE_POS[id]

  useEffect(() => {
    return () => {
      document.body.style.cursor = ''
    }
  }, [])

  useFrame((state, delta) => {
    const t = reduced ? 0 : state.clock.elapsedTime
    // billboard toward the camera
    if (group.current) {
      const cam = state.camera.position
      group.current.lookAt(cam.x, cam.y, cam.z)
    }
    let scale = 1
    let spin = t * 0.4
    if (id === 'cardiovascular') {
      // lub-dub double beat paced to resting HR
      const beat = (t * (hr / 60)) % 1
      const g = (c: number, w: number) => Math.exp(-((beat - c) ** 2) / (2 * w * w))
      scale = 1 + 0.34 * g(0.02, 0.05) + 0.2 * g(0.24, 0.05)
      spin = t * 0.1
    } else if (id === 'respiratory') {
      scale = 1 + 0.22 * Math.sin((t * Math.max(6, rr) * Math.PI * 2) / 60)
      spin = t * 0.15
    } else if (id === 'cns') {
      scale = 1 + 0.12 * Math.sin(t * 2.4)
      spin = t * 0.9
    } else if (id === 'metabolic') {
      scale = 1 + 0.06 * Math.sin(t * 1.6)
      spin = t * (1.1 + Math.min(1.2, Math.abs(acwr - 1) * 1.4))
    } else {
      const strain = Math.max(0, acwr - 1.1)
      scale = 1 + 0.1 * Math.sin(t * (2 + strain * 3))
      spin = t * 0.3
    }
    if (pulseGroup.current) {
      const target = scale * (selected ? 1.28 : hovered || highlighted ? 1.16 : 1)
      pulseGroup.current.scale.setScalar(pulseGroup.current.scale.x + (target - pulseGroup.current.scale.x) * Math.min(1, delta * 10))
      pulseGroup.current.rotation.z = spin
    }
    if (halo.current) {
      halo.current.rotation.z = -spin * 2.2
    }
  })

  const opacity = dimmed ? 0.28 : 1
  const ringColor = selected || hovered || highlighted ? '#F8FAFC' : color
  const Icon = NODE_ICON[id]

  return (
    <group position={pos}>
      <group ref={group}>
        <group ref={pulseGroup}>
          <mesh
            onClick={(e) => {
              e.stopPropagation()
              onSelect(id)
            }}
            onPointerOver={(e) => {
              e.stopPropagation()
              setHovered(true)
              document.body.style.cursor = 'pointer'
            }}
            onPointerOut={() => {
              setHovered(false)
              document.body.style.cursor = ''
            }}
          >
            <circleGeometry args={[0.12, 32]} />
            <meshBasicMaterial transparent opacity={0} depthWrite={false} />
          </mesh>
          <mesh renderOrder={5}>
            <torusGeometry args={[0.078, 0.0105, 12, 56]} />
            <meshBasicMaterial
              color={ringColor}
              transparent
              opacity={0.95 * opacity}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh renderOrder={4}>
            <circleGeometry args={[0.048, 32]} />
            <meshBasicMaterial
              color={color}
              transparent
              opacity={0.42 * opacity}
              blending={THREE.AdditiveBlending}
              depthWrite={false}
              toneMapped={false}
            />
          </mesh>
          <mesh renderOrder={6}>
            <sphereGeometry args={[0.022, 16, 12]} />
            <meshBasicMaterial color="#F8FAFC" transparent opacity={0.9 * opacity} toneMapped={false} />
          </mesh>
        </group>
        <mesh ref={halo} renderOrder={3}>
          <torusGeometry args={[0.115, 0.0035, 8, 64, Math.PI * 1.35]} />
          <meshBasicMaterial
            color={color}
            transparent
            opacity={0.55 * opacity}
            blending={THREE.AdditiveBlending}
            depthWrite={false}
            toneMapped={false}
          />
        </mesh>
        {selected && (
          <mesh rotation={[0, 0, Math.PI / 4]}>
            <ringGeometry args={[0.13, 0.142, 4]} />
            <meshBasicMaterial color="#F8FAFC" transparent opacity={0.8} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        )}
      </group>

      {(hovered || selected) && (
        <Html position={[0, 0.2, 0]} center style={{ pointerEvents: 'none' }} zIndexRange={[20, 0]}>
          <div className="flex flex-col items-center">
            <div className="frost whitespace-nowrap rounded-lg px-2.5 py-1 text-[11px] text-ink shadow-float">
              <span className="mr-1 inline-flex items-center gap-1 font-medium">
                <Icon size={11} color={color} />
                {info.label}
              </span>
              <span className="num text-ink-2">
                {Math.round(info.score)} · {info.status.toUpperCase()}
              </span>
            </div>
            <div className="h-4 w-px" style={{ background: color }} />
          </div>
        </Html>
      )}
    </group>
  )
}

interface CameraRigProps {
  preset: CameraPreset
  resetSignal: number
  focusNode: NodeKey | null
}

function CameraRig({ preset, resetSignal, focusNode }: CameraRigProps) {
  const camera = useThree((s) => s.camera)
  const controls = useThree((s) => s.controls) as { target: THREE.Vector3; update: () => void } | null
  const desired = useRef({ pos: new THREE.Vector3(0, 0.2, 5.6), look: new THREE.Vector3(0, 0, 0), active: false })

  useEffect(() => {
    const d = desired.current
    if (focusNode) {
      const p = NODE_POS[focusNode]
      d.pos.set(p[0] * 0.55 + 0.12, p[1] + 0.06, 2.2)
      d.look.set(p[0], p[1], p[2])
    } else if (preset === 'neurocardiac') {
      d.pos.set(0, 1.02, 2.65)
      d.look.set(0, 1.02, 0)
    } else {
      d.pos.set(0, 0.2, 5.6)
      d.look.set(0, 0, 0)
    }
    d.active = true
  }, [preset, resetSignal, focusNode])

  useFrame((_, delta) => {
    const d = desired.current
    if (!d.active) return
    const k = 1 - Math.pow(0.0008, Math.min(delta, 0.05))
    camera.position.lerp(d.pos, k)
    if (controls) {
      controls.target.lerp(d.look, k)
      controls.update()
    }
    if (camera.position.distanceTo(d.pos) < 0.015) d.active = false
  })
  return null
}

interface SceneProps {
  nodes: Record<NodeKey, NodeInfo>
  status: Status
  isWhatIf: boolean
  hr: number
  rr: number
  acwr: number
  wireframe: boolean
  autoRotate: boolean
  reduced: boolean
  selectedNode: NodeKey | null
  activeSystem: NodeKey | 'all'
  onSelect: (id: NodeKey) => void
  preset: CameraPreset
  resetSignal: number
  lowQuality: boolean
}

function Scene({
  nodes,
  status,
  isWhatIf,
  hr,
  rr,
  acwr,
  wireframe,
  autoRotate,
  reduced,
  selectedNode,
  activeSystem,
  onSelect,
  preset,
  resetSignal,
  lowQuality,
}: SceneProps) {
  const palette = paletteFor(status, isWhatIf)
  const strain = status === 'overload' ? 1.7 : status === 'caution' ? 1.25 : isWhatIf ? 1.2 : 0.85
  const focusNode: NodeKey | null = selectedNode ?? (activeSystem !== 'all' ? activeSystem : null)

  return (
    <>
      <color attach="background" args={['#030712']} />
      <fog attach="fog" args={['#030712', 7, 14]} />
      <ambientLight intensity={0.7} />
      <pointLight position={[2.5, 2.4, 3]} intensity={22} color="#38BDF8" distance={10} />
      <pointLight position={[-2.5, -0.5, 2]} intensity={14} color="#A78BFA" distance={9} />

      <HologramBody palette={palette} wireframe={wireframe} pulseScale={1} lowQuality={lowQuality} />
      <LungGlow color={palette.scan} rr={rr} reduced={reduced} />
      <ScanRings color={palette.scan} speed={palette.speed} reduced={reduced} />
      <ProjectionBeams color={palette.scan} />
      <GyroBase color={palette.scan} reduced={reduced} />
      <BioParticles
        color={isWhatIf ? '#A78BFA' : '#38BDF8'}
        strain={strain}
        reduced={reduced}
        count={lowQuality ? 64 : 170}
      />

      {NODE_KEYS.map((key) => {
        const info = nodes[key]
        if (!info) return null
        const color = nodeColor(info.status, isWhatIf)
        const dimmed = activeSystem !== 'all' && activeSystem !== key && selectedNode !== key
        return (
          <NodeMarker
            key={key}
            id={key}
            info={info}
            color={color}
            selected={selectedNode === key}
            highlighted={activeSystem === key}
            dimmed={dimmed}
            hr={hr}
            rr={rr}
            acwr={acwr}
            reduced={reduced}
            onSelect={onSelect}
          />
        )
      })}

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        enablePan={false}
        minDistance={1.6}
        maxDistance={7.5}
        minPolarAngle={0.35}
        maxPolarAngle={Math.PI * 0.62}
        autoRotate={autoRotate && !reduced}
        autoRotateSpeed={0.9}
      />
      <CameraRig preset={preset} resetSignal={resetSignal} focusNode={focusNode} />
    </>
  )
}

/* ------------------------------------------------------------------ *
 *  High-craft SVG holographic fallback (no WebGL / shader crash)
 * ------------------------------------------------------------------ */

const SVG_SPOTS: Record<NodeKey, { x: number; y: number; r: number }> = {
  cns: { x: 160, y: 64, r: 15 },
  cardiovascular: { x: 150, y: 184, r: 13 },
  respiratory: { x: 171, y: 158, r: 13 },
  metabolic: { x: 160, y: 236, r: 13 },
  musculoskeletal: { x: 131, y: 420, r: 13 },
}

const SVG_BODY =
  'M160 34 C 145 34 134 46 134 62 C 134 76 142 88 152 92 L 152 104 C 130 108 108 116 98 132 L 76 190 C 72 200 76 208 84 212 L 96 216 L 108 300 L 114 360 L 104 430 L 98 520 C 96 536 104 546 116 546 C 128 546 134 538 136 524 L 146 430 L 154 340 L 160 300 L 166 340 L 174 430 L 184 524 C 186 538 192 546 204 546 C 216 546 224 536 222 520 L 216 430 L 206 360 L 212 300 L 224 216 L 236 212 C 244 208 248 200 244 190 L 222 132 C 212 116 190 108 168 104 L 168 92 C 178 88 186 76 186 62 C 186 46 175 34 160 34 Z'

function SvgHologram({
  nodes,
  isWhatIf,
  status,
  hr,
  rr,
  reduced,
  selectedNode,
  activeSystem,
  onSelect,
  label,
}: {
  nodes: Record<NodeKey, NodeInfo>
  isWhatIf: boolean
  status: Status
  hr: number
  rr: number
  reduced: boolean
  selectedNode: NodeKey | null
  activeSystem: NodeKey | 'all'
  onSelect: (id: NodeKey) => void
  label?: string
}) {
  const palette = paletteFor(status, isWhatIf)
  const beatDur = reduced ? undefined : `${Math.max(0.3, 60 / Math.max(40, hr)).toFixed(2)}s`
  const breathDur = reduced ? undefined : `${Math.max(2.4, 60 / Math.max(6, rr)).toFixed(2)}s`

  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <svg
        viewBox="0 0 320 600"
        className="h-full max-h-[640px] w-full"
        role="img"
        aria-label="Animated holographic anatomical twin (2D fallback)"
      >
        <defs>
          <linearGradient id="svg-holo-fill" x1="0" y1="1" x2="0" y2="0">
            <stop offset="0%" stopColor={palette.edge} stopOpacity="0.55" />
            <stop offset="45%" stopColor={palette.core} stopOpacity="0.4" />
            <stop offset="100%" stopColor={isWhatIf ? '#C4B5FD' : '#BAE6FD'} stopOpacity="0.62" />
          </linearGradient>
          <radialGradient id="svg-floor-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor={palette.scan} stopOpacity="0.5" />
            <stop offset="100%" stopColor={palette.scan} stopOpacity="0" />
          </radialGradient>
          <pattern id="svg-scanlines" width="4" height="4" patternUnits="userSpaceOnUse">
            <path d="M0 2 H4" stroke="#030712" strokeOpacity="0.5" strokeWidth="1" />
          </pattern>
          <clipPath id="svg-body-clip">
            <path d={SVG_BODY} />
          </clipPath>
          <filter id="svg-glow" x="-40%" y="-20%" width="180%" height="140%">
            <feGaussianBlur stdDeviation="5" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* floor glow + gyroscopic rings */}
        <ellipse cx="160" cy="556" rx="130" ry="26" fill="url(#svg-floor-glow)" />
        <g fill="none" stroke={palette.scan} strokeOpacity="0.65">
          <ellipse cx="160" cy="556" rx="122" ry="22" strokeWidth="1.4">
            {!reduced && <animate attributeName="stroke-dasharray" values="10 8;40 8;10 8" dur="6s" repeatCount="indefinite" />}
          </ellipse>
          <ellipse cx="160" cy="556" rx="100" ry="17" strokeWidth="1" strokeOpacity="0.45" strokeDasharray="4 9">
            {!reduced && (
              <animateTransform attributeName="transform" type="rotate" from="0 160 556" to="360 160 556" dur="16s" repeatCount="indefinite" />
            )}
          </ellipse>
          <ellipse cx="160" cy="556" rx="78" ry="12" strokeWidth="1" stroke="#A78BFA" strokeOpacity="0.55">
            {!reduced && (
              <animateTransform attributeName="transform" type="rotate" from="360 160 556" to="0 160 556" dur="11s" repeatCount="indefinite" />
            )}
          </ellipse>
        </g>
        <ellipse cx="160" cy="556" rx="30" ry="6" fill={palette.scan} opacity="0.35" />

        {/* twin silhouette */}
        <g filter="url(#svg-glow)">
          <path d={SVG_BODY} fill="url(#svg-holo-fill)" stroke={palette.edge} strokeWidth="1.8" />
          <path d={SVG_BODY} fill="url(#svg-scanlines)" />
          <g clipPath="url(#svg-body-clip)" fill="none" stroke={palette.core} strokeOpacity="0.35" strokeWidth="1">
            <path d="M118 188 Q 132 226 118 268" />
            <path d="M202 188 Q 188 226 202 268" />
            <path d="M146 108 Q 160 118 174 108" />
            <path d="M122 448 Q 134 460 128 500" />
            <path d="M198 448 Q 186 460 192 500" />
          </g>
        </g>

        {/* scrolling scan beam */}
        <g clipPath="url(#svg-body-clip)">
          <rect x="60" width="200" height="3" fill={palette.scan} opacity="0.85">
            {!reduced && (
              <animate attributeName="y" values="18;560;18" dur={isWhatIf ? '3s' : '4.6s'} repeatCount="indefinite" />
            )}
            {reduced && <animate attributeName="y" values="280" dur="1s" />}
          </rect>
        </g>

        {/* animated internal nodes */}
        {NODE_KEYS.map((key) => {
          const info = nodes[key]
          if (!info) return null
          const spot = SVG_SPOTS[key]
          const color = nodeColor(info.status, isWhatIf)
          const active = selectedNode === key || activeSystem === key
          const dim = activeSystem !== 'all' && activeSystem !== key && selectedNode !== key
          const pulseDur = key === 'cardiovascular' ? beatDur : key === 'respiratory' ? breathDur : reduced ? undefined : '2.6s'
          return (
            <g
              key={key}
              role="button"
              tabIndex={0}
              aria-label={`${info.label}: score ${Math.round(info.score)}, ${info.status}`}
              style={{ cursor: 'pointer', opacity: dim ? 0.3 : 1 }}
              onClick={() => onSelect(key)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  onSelect(key)
                }
              }}
            >
              <circle cx={spot.x} cy={spot.y} r={spot.r + 8} fill={color} opacity={0.14}>
                {pulseDur && (
                  <animate attributeName="r" values={`${spot.r};${spot.r + 14};${spot.r}`} dur={pulseDur} repeatCount="indefinite" />
                )}
                {pulseDur && (
                  <animate attributeName="opacity" values="0.3;0.05;0.3" dur={pulseDur} repeatCount="indefinite" />
                )}
              </circle>
              <circle
                cx={spot.x}
                cy={spot.y}
                r={spot.r}
                fill="none"
                stroke={active ? '#F8FAFC' : color}
                strokeWidth={active ? 2 : 1.5}
              />
              <circle cx={spot.x} cy={spot.y} r="5.5" fill={color} stroke="#F8FAFC" strokeWidth="1" />
              {active && (
                <text x={spot.x + spot.r + 8} y={spot.y + 4} fill="#F8FAFC" fontSize="11" fontFamily="JetBrains Mono, monospace">
                  {info.label}
                </text>
              )}
            </g>
          )
        })}

        {/* projection beams */}
        <g stroke={palette.scan} strokeOpacity="0.22" strokeWidth="1">
          <line x1="52" y1="34" x2="52" y2="552" />
          <line x1="268" y1="34" x2="268" y2="552" />
          <line x1="160" y1="14" x2="160" y2="40" />
        </g>
      </svg>
      <div className="pointer-events-none absolute bottom-2 right-3 font-mono text-[10px] uppercase tracking-[0.18em] text-muted">
        {label ?? '2D Holo-Fallback · WebGL unavailable'}
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 *  Error boundary for the WebGL canvas
 * ------------------------------------------------------------------ */

class CanvasErrorBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  componentDidCatch(error: unknown) {
    console.warn('Hologram canvas failed, using SVG fallback:', error)
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

function detectWebGL(): boolean {
  if (typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl')
    return Boolean(gl)
  } catch {
    return false
  }
}

/* ------------------------------------------------------------------ *
 *  Overlay chrome: mode chip, controls, inspector, timeline scrubber
 * ------------------------------------------------------------------ */

function ModeChip({ isWhatIf, status, isForecast, dateLabel }: { isWhatIf: boolean; status: Status; isForecast: boolean; dateLabel: string }) {
  const color = isWhatIf ? '#A78BFA' : isForecast ? '#38BDF8' : STATUS_COLOR[status]
  const label = isWhatIf ? 'SIMULATION PREVIEW' : isForecast ? 'FORECAST PROJECTION' : 'LIVE MODE'
  return (
    <div className="pointer-events-none flex min-w-0 flex-col gap-1.5">
      <div
        className="frost inline-flex items-center gap-2 rounded-full px-3 py-1 font-mono text-[10.5px] uppercase tracking-[0.2em]"
        style={{ color, borderColor: `${color}66`, boxShadow: `0 0 18px ${color}33` }}
      >
        <span className="sonar inline-block h-1.5 w-1.5 rounded-full" style={{ background: color, color }} />
        {label}
      </div>
      <div className="font-display text-[15px] font-semibold tracking-wide text-ink">Holographic Twin</div>
      <div className="font-mono text-[11px] text-ink-2">{dateLabel}</div>
    </div>
  )
}

function ViewportControls() {
  const wireframe = useTwinStore((s) => s.wireframe)
  const autoRotate = useTwinStore((s) => s.autoRotate)
  const cameraPreset = useTwinStore((s) => s.cameraPreset)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const setWireframe = useTwinStore((s) => s.setWireframe)
  const setAutoRotate = useTwinStore((s) => s.setAutoRotate)
  const setCameraPreset = useTwinStore((s) => s.setCameraPreset)
  const resetCamera = useTwinStore((s) => s.resetCamera)
  const lowPower = useTwinStore((s) => s.lowPower)
  const toggleLowPower = useTwinStore((s) => s.toggleLowPower)

  const base = 'btn px-2.5 py-1.5 text-[11.5px]'
  const active = 'border-holo/70 bg-holo/15 text-holo shadow-holo-soft'

  return (
    <div className="flex min-w-0 flex-wrap justify-end gap-1.5">
      <button
        type="button"
        className={`${base} ${lowPower ? active : ''}`}
        aria-pressed={lowPower}
        title="Switch between the 3D hologram and the lightweight 2D twin"
        onClick={toggleLowPower}
      >
        <Layers size={13} /> 2D Mode
      </button>
      <button type="button" className={base} onClick={resetCamera} title="Reset camera to full body">
        <Camera size={13} /> Reset
      </button>
      <button
        type="button"
        className={`${base} ${cameraPreset === 'full' ? active : ''}`}
        aria-pressed={cameraPreset === 'full'}
        onClick={() => setCameraPreset('full')}
      >
        <Crosshair size={13} /> Full Body
      </button>
      <button
        type="button"
        className={`${base} ${cameraPreset === 'neurocardiac' ? active : ''}`}
        aria-pressed={cameraPreset === 'neurocardiac'}
        onClick={() => setCameraPreset('neurocardiac')}
      >
        <Activity size={13} /> Neuro/Cardiac
      </button>
      <button
        type="button"
        className={`${base} ${wireframe ? active : ''}`}
        aria-pressed={wireframe}
        onClick={() => setWireframe(!wireframe)}
      >
        <Box size={13} /> Wireframe Overlay
      </button>
      <button
        type="button"
        className={`${base} ${autoRotate ? active : ''}`}
        aria-pressed={autoRotate}
        disabled={reduced}
        title={reduced ? 'Disabled while Motion is REDUCED' : 'Auto-orbit the hologram'}
        onClick={() => setAutoRotate(!autoRotate)}
      >
        <RotateCw size={13} className={autoRotate && !reduced ? 'animate-spin' : ''} style={{ animationDuration: '4s' }} /> Auto-Orbit
      </button>
    </div>
  )
}

function NodeInspector({ nodes, isWhatIf }: { nodes: Record<NodeKey, NodeInfo>; isWhatIf: boolean }) {
  const selectedNode = useTwinStore((s) => s.selectedNode)
  const selectNode = useTwinStore((s) => s.selectNode)
  if (!selectedNode) return null
  const info = nodes[selectedNode]
  if (!info) return null
  const color = nodeColor(info.status, isWhatIf)
  const Icon = NODE_ICON[selectedNode]
  return (
    <motion.div
      key={selectedNode}
      initial={{ opacity: 0, y: 14, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ type: 'spring', stiffness: 320, damping: 28 }}
      className="frost hud-corners absolute bottom-[92px] left-4 z-10 w-[290px] max-w-[calc(100%-2rem)] p-3.5"
      role="dialog"
      aria-label={`${info.label} telemetry inspector`}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2">
          <span
            className="flex h-8 w-8 items-center justify-center rounded-lg border"
            style={{ borderColor: `${color}66`, background: `${color}1f`, color, boxShadow: `0 0 16px ${color}44` }}
          >
            <Icon size={16} />
          </span>
          <div>
            <div className="font-display text-[13.5px] font-semibold text-ink">{info.label}</div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em]" style={{ color }}>
              {info.status}
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={() => selectNode(null)}
          className="rounded-md p-1 text-ink-2 transition hover:bg-white/10 hover:text-ink"
          aria-label="Close node inspector"
        >
          <X size={14} />
        </button>
      </div>
      <div className="mt-3 flex items-end gap-3">
        <div className="num text-[30px] font-semibold leading-none text-ink">
          <AnimatedNumber value={info.score} digits={0} />
          <span className="ml-1 text-[12px] font-normal text-ink-2">/100</span>
        </div>
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full transition-all duration-500"
            style={{ width: `${Math.max(4, Math.min(100, info.score))}%`, background: color, boxShadow: `0 0 10px ${color}` }}
          />
        </div>
      </div>
      <div className="mt-2 font-mono text-[11.5px] text-holo">{info.primary_metric || '—'}</div>
      <p className="mt-2 text-[11.5px] leading-relaxed text-ink-2">{info.explanation}</p>
    </motion.div>
  )
}

function QuantumScrubber() {
  const timeline = useTwinStore((s) => s.timeline)
  const scrubIndex = useTwinStore((s) => s.scrubIndex)
  const setScrubIndex = useTwinStore((s) => s.setScrubIndex)
  const mode = useTwinStore((s) => s.mode)
  if (!timeline) return null

  const dayCount = timeline.days.length
  const forecastCount = timeline.forecast.length
  const pos = scrubIndex < dayCount ? scrubIndex : scrubIndex - dayCount >= forecastCount / 2 ? dayCount + 1 : dayCount
  const maxPos = dayCount + 1
  const toScrub = (p: number) => (p < dayCount ? p : p === dayCount ? dayCount + Math.min(23, forecastCount - 1) : dayCount + forecastCount - 1)
  const isFuture = pos >= dayCount
  const accent = isFuture ? '#A78BFA' : '#38BDF8'
  const label = isFuture ? (pos === dayCount ? '+24h Forecast' : '+48h Forecast') : timeline.days[pos]?.label ?? ''

  return (
    <div className="absolute inset-x-4 bottom-4 z-10">
      <div className="frost hud-corners px-4 py-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-ink-2">
            <span className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: accent, boxShadow: `0 0 8px ${accent}` }} />
            Quantum Timeline
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="rounded-full border border-line px-2 py-0.5 font-mono text-[10.5px] text-ink-2 transition hover:border-holo/60 hover:text-ink"
              onClick={() => setScrubIndex(dayCount - 1)}
            >
              Today
            </button>
            {[
              { p: dayCount, text: '+24h' },
              { p: dayCount + 1, text: '+48h' },
            ].map((stop) => (
              <button
                key={stop.text}
                type="button"
                className="rounded-full border px-2 py-0.5 font-mono text-[10.5px] transition"
                style={
                  pos === stop.p
                    ? { borderColor: '#A78BFA99', background: 'rgba(167,139,250,0.18)', color: '#C4B5FD', boxShadow: '0 0 14px rgba(167,139,250,0.35)' }
                    : { borderColor: 'rgba(56,189,248,0.25)', color: '#94A3B8' }
                }
                onClick={() => setScrubIndex(toScrub(stop.p))}
              >
                {stop.text}
              </button>
            ))}
            <span className="num min-w-[92px] text-right text-[12px] font-medium text-ink">{label}</span>
          </div>
        </div>
        <input
          type="range"
          aria-label="Timeline scrubber: 30 historical days plus 24h and 48h forecast"
          className="holo-slider mt-2"
          min={0}
          max={maxPos}
          step={1}
          value={pos}
          style={
            {
              '--fill': `${(pos / maxPos) * 100}%`,
              '--slider-accent': accent,
              '--slider-glow': isFuture ? 'rgba(167,139,250,0.7)' : 'rgba(56,189,248,0.7)',
            } as CSSProperties
          }
          onChange={(e) => {
            if (mode === 'whatif') useTwinStore.getState().setMode('live')
            void setScrubIndex(toScrub(Number(e.target.value)))
          }}
        />
        <div className="mt-0.5 flex justify-between font-mono text-[10px] text-muted">
          <span>Day −29</span>
          <span>Day −14</span>
          <span>Today</span>
          <span className="text-sim/80">+48h</span>
        </div>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ *
 *  Main export
 * ------------------------------------------------------------------ */

export function TwinViewport3D() {
  const view = useView()
  const selectedNode = useTwinStore((s) => s.selectedNode)
  const selectNode = useTwinStore((s) => s.selectNode)
  const activeSystem = useTwinStore((s) => s.activeSystem)
  const wireframe = useTwinStore((s) => s.wireframe)
  const autoRotate = useTwinStore((s) => s.autoRotate)
  const cameraPreset = useTwinStore((s) => s.cameraPreset)
  const resetSignal = useTwinStore((s) => s.resetSignal)
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const sfx = useTwinStore((s) => s.sfx)
  const mode = useTwinStore((s) => s.mode)
  const lowPower = useTwinStore((s) => s.lowPower)
  const [webgl] = useState(detectWebGL)
  const profile = useMemo(() => deviceProfile(), [])
  const prefersReduced = useMediaQuery('(prefers-reduced-motion: reduce)')
  const pageVisible = usePageVisible()
  const sectionRef = useRef<HTMLElement | null>(null)
  const [onScreen, setOnScreen] = useState(true)
  const activeReduced = reduced || prefersReduced
  const lowQuality = profile.mobile || lowPower
  const render3D = webgl && !lowPower

  useEffect(() => {
    const node = sectionRef.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => setOnScreen(entries[0]?.isIntersecting ?? true),
      { threshold: 0.02 },
    )
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  // Low ambient scan hum while SFX is on in What-If preview mode.
  useEffect(() => {
    if (sfx && mode === 'whatif') startScanHum()
    else stopScanHum()
    return () => {
      /* keep hum across view switches while enabled */
    }
  }, [sfx, mode])
  useEffect(() => () => stopScanHum(), [])

  if (!view) {
    return (
      <div className="card flex h-full min-h-[420px] items-center justify-center text-[13px] text-ink-2">
        Calibrating holographic lattice…
      </div>
    )
  }

  const hr = view.biomarkers.resting_hr?.value ?? 62
  const rrMatch = view.nodes.respiratory?.primary_metric.match(/(\d+(?:\.\d+)?)\/min/)
  const rr = rrMatch ? Number(rrMatch[1]) : 14
  const acwr = view.biomarkers.acwr?.value ?? 1

  const fallback = (
    <SvgHologram
      nodes={view.nodes}
      isWhatIf={view.isWhatIf}
      status={view.status}
      hr={hr}
      rr={rr}
      reduced={activeReduced}
      selectedNode={selectedNode}
      activeSystem={activeSystem}
      onSelect={(id) => selectNode(id)}
      label={lowPower ? '2D Mode · low-power' : undefined}
    />
  )

  return (
    <section
      ref={sectionRef}
      className="card hud-corners relative h-[min(60dvh,600px)] min-h-[340px] w-full overflow-hidden lg:h-full lg:min-h-[560px]"
    >
      {/* radial stage lighting: two layers cross-faded on the GPU */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out"
        style={{
          background: 'radial-gradient(ellipse 55% 60% at 50% 46%, rgba(14,116,144,0.24), transparent 70%)',
          opacity: view.isWhatIf ? 0 : 1,
        }}
      />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-700 ease-out"
        style={{
          background: 'radial-gradient(ellipse 55% 60% at 50% 46%, rgba(124,58,237,0.24), transparent 70%)',
          opacity: view.isWhatIf ? 1 : 0,
        }}
      />
      <div aria-hidden className="holo-scanlines pointer-events-none absolute inset-0 opacity-60" />

      {render3D ? (
        <CanvasErrorBoundary fallback={fallback}>
          <Canvas
            camera={{ position: [0, 0.2, 5.6], fov: 38, near: 0.1, far: 40 }}
            dpr={lowQuality ? [1, 1.5] : [1, 2]}
            frameloop={pageVisible && onScreen ? 'always' : 'never'}
            gl={{
              antialias: !lowQuality,
              alpha: true,
              powerPreference: lowQuality ? 'default' : 'high-performance',
            }}
            onCreated={({ gl }) => gl.setClearColor('#030712', 1)}
            style={{ position: 'absolute', inset: 0 }}
            aria-label="3D holographic anatomical twin"
          >
            <Scene
              nodes={view.nodes}
              status={view.status}
              isWhatIf={view.isWhatIf}
              hr={hr}
              rr={rr}
              acwr={acwr}
              wireframe={wireframe}
              autoRotate={autoRotate && !activeReduced}
              reduced={activeReduced}
              selectedNode={selectedNode}
              activeSystem={activeSystem}
              onSelect={(id) => selectNode(id)}
              preset={cameraPreset}
              resetSignal={resetSignal}
              lowQuality={lowQuality}
            />
          </Canvas>
        </CanvasErrorBoundary>
      ) : (
        fallback
      )}

      <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex flex-wrap items-start justify-between gap-x-3 gap-y-2 sm:inset-x-4 sm:top-4">
        <ModeChip
          isWhatIf={view.isWhatIf}
          status={view.status}
          isForecast={view.isForecast}
          dateLabel={view.baseDate ? `${formatDateLabel(view.baseDate)} · ${view.dateLabel}` : view.dateLabel}
        />
        <div className="pointer-events-auto ml-auto min-w-0 max-w-full">
          <ViewportControls />
        </div>
      </div>
      <NodeInspector nodes={view.nodes} isWhatIf={view.isWhatIf} />
      <QuantumScrubber />
    </section>
  )
}

export default TwinViewport3D
