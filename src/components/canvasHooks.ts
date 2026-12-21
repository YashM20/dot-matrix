/** DotCanvas's view hooks: reduced motion, whether the card is near the viewport, and the canvas backing scale. */
import { useEffect, useEffectEvent, useState, useSyncExternalStore, type RefObject } from 'react'
import { onMotionChange, reducedMotion as motionReduced } from '../site/motion'

const MAX_BACKING_SCALE = 3

export const usePrefersReducedMotion = () => useSyncExternalStore(onMotionChange, () => motionReduced(), () => false)

/**
 * True while the element is (near) the viewport. Only observes when `enabled`, so static cards pay nothing. `onLeave`:
 * called as it leaves, from the latest render (an Effect Event, so a new function each render never re-observes).
 */
export function useOnScreen(ref: RefObject<Element | null>, enabled: boolean, onLeave?: () => void): boolean {
  const [onScreen, setOnScreen] = useState(true)
  const left = useEffectEvent(() => onLeave?.())
  useEffect(() => {
    const el = ref.current
    if (!enabled || !el || typeof IntersectionObserver === 'undefined') return
    const io = new IntersectionObserver(([entry]) => { setOnScreen(entry.isIntersecting); if (!entry.isIntersecting) left() }, { rootMargin: '64px' })
    io.observe(el)
    return () => { io.disconnect(); setOnScreen(true) }
  }, [ref, enabled])
  return onScreen
}

/** Backing-store px per logical grid px: CSS upscale × devicePixelRatio, re-measured on resize and DPR change (zoom, monitor swap). */
export function useBackingScale(ref: RefObject<HTMLCanvasElement | null>, enabled: boolean, width: number): number {
  const [scale, setScale] = useState(1)
  useEffect(() => {
    const canvas = ref.current
    if (!enabled || !canvas) return
    let mql: MediaQueryList | undefined
    function measure() {
      const css = canvas!.clientWidth / width || 1
      setScale(Math.min(MAX_BACKING_SCALE, Math.max(1, Math.round(css * (window.devicePixelRatio || 1) * 4) / 4)))
    }
    function watchDpr() {
      mql?.removeEventListener('change', onDprChange)
      mql = window.matchMedia(`(resolution: ${window.devicePixelRatio || 1}dppx)`)
      mql.addEventListener('change', onDprChange)
    }
    function onDprChange() { measure(); watchDpr() }
    const ro = new ResizeObserver(measure)
    ro.observe(canvas)
    watchDpr(); measure()
    return () => { ro.disconnect(); mql?.removeEventListener('change', onDprChange) }
  }, [ref, enabled, width])
  return scale
}
