import { useEffect, useState } from 'react'

/** Minute counter aligned to the wall clock, so clock cards flip exactly on :00. */
export function useMinuteTick(): number {
  const [tick, setTick] = useState(0)
  useEffect(() => {
    let timer = 0
    const arm = () => { timer = window.setTimeout(() => { setTick(t => t + 1); arm() }, 60_000 - (Date.now() % 60_000)) }
    arm()
    return () => clearTimeout(timer)
  }, [])
  return tick
}
