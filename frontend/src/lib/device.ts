import { useEffect, useState } from 'react'

export interface DeviceProfile {
  mobile: boolean
  lowConcurrency: boolean
  coarsePointer: boolean
}

function readProfile(): DeviceProfile {
  if (typeof window === 'undefined') return { mobile: false, lowConcurrency: false, coarsePointer: false }
  const coarsePointer = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches
  const narrow = window.innerWidth < 768
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency ?? 8 : 8
  const lowConcurrency = cores <= 4
  return { mobile: coarsePointer || narrow || lowConcurrency, lowConcurrency, coarsePointer }
}

let cached: DeviceProfile | null = null

export function deviceProfile(): DeviceProfile {
  if (!cached) cached = readProfile()
  return cached
}

export function isMobileDevice(): boolean {
  return deviceProfile().mobile
}

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(query).matches
      : false,
  )
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(query)
    const onChange = () => setMatches(media.matches)
    onChange()
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [query])
  return matches
}

export function useMobileHud(): boolean {
  return useMediaQuery('(max-width: 1023px)')
}

export function usePageVisible(): boolean {
  const [visible, setVisible] = useState(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
  )
  useEffect(() => {
    const onChange = () => setVisible(document.visibilityState !== 'hidden')
    document.addEventListener('visibilitychange', onChange)
    return () => document.removeEventListener('visibilitychange', onChange)
  }, [])
  return visible
}
