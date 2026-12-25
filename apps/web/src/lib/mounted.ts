import { useEffect, useRef } from 'react'

/** False once the component is gone: an answer arriving then has nowhere of its own to be shown. */
export function useMounted() {
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  return mounted
}
