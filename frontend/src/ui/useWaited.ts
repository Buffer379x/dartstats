import { useEffect, useState } from 'react'

const LONGEST_WAIT = 800

/**
 * For buttons that would move once something has loaded: they stay hidden until it is there, but
 * never longer than this. true as soon as the time is up.
 */
export function useWaited(): boolean {
  const [waited, setWaited] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setWaited(true), LONGEST_WAIT)
    return () => clearTimeout(timer)
  }, [])
  return waited
}
