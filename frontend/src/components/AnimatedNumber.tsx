import { useEffect } from 'react'
import { animate, useMotionValue, useTransform, motion } from 'framer-motion'
import { useTwinStore } from '../store/useTwinStore'

interface AnimatedNumberProps {
  value: number
  digits?: number
  prefix?: string
  suffix?: string
  signed?: boolean
  className?: string
}

/**
 * Spring-interpolated telemetry readout: smoothly rolls between values when the
 * timeline is scrubbed or a What-If slider moves.
 */
export function AnimatedNumber({ value, digits = 0, prefix = '', suffix = '', signed = false, className }: AnimatedNumberProps) {
  const reduced = useTwinStore((s) => s.motion === 'reduced')
  const mv = useMotionValue(value)

  useEffect(() => {
    const controls = animate(mv, value, {
      duration: reduced ? 0 : 0.55,
      ease: [0.22, 1, 0.36, 1],
    })
    return () => controls.stop()
  }, [value, reduced, mv])

  const text = useTransform(mv, (latest) => {
    const safe = Number.isFinite(latest) ? latest : 0
    const fixed = Math.abs(safe).toFixed(digits)
    const body = Number(fixed) === 0 && safe < 0 ? (0).toFixed(digits) : safe < 0 ? `−${fixed}` : fixed
    const sign = signed && Number(fixed) !== 0 ? (safe > 0 ? '+' : '') : ''
    return `${prefix}${sign}${body}${suffix}`
  })

  return <motion.span className={className}>{text}</motion.span>
}
