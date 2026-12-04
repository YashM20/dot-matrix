/**
 * X-ray's per-card state, behind the `xray` flag (#539). `DotWidget` owns what every card needs (its key, the renderer
 * override the palette and shell set for everyone, the mode the canvas reports) and mounts `XRayBridge` from a lazy
 * chunk only while the flag is on: it reports whether this card is X-rayed and which layers solo / mute hides. With
 * the flag off (the default) first load carries none of it, and an un-X-rayed card renders exactly as before: same
 * `layers` identity, same worker path, same frames.
 */
import { useLayoutEffect, useMemo } from 'react'
import type { Layer } from '../../engine'
import type { WidgetContext } from '../../widgets/types'
import { isXRay, useXR } from './store'

/** What `DotWidget` hands its canvas and the X-ray overlay. */
export interface XRayHook {
  key: string
  on: boolean
  layers: ((ctx: WidgetContext) => Layer[]) | undefined
  /** Indexes hidden by solo / mute (of the full layer list). */
  skip: (i: number) => boolean
  renderer: 'svg' | 'canvas' | 'webgl' | undefined
  onMode: (mode: string) => void
  mode: () => string
}
/** What the bridge reports: X-rayed or not, and the layers solo / mute hides (undefined: none). */
export interface XRayView { on: boolean; skip?: (i: number) => boolean }

const NONE: readonly number[] = []

export function XRayBridge({ xkey, onView }: { xkey: string; onView: (v: XRayView | null) => void }) {
  const on = useXR(s => isXRay(s, xkey))
  const solo = useXR(s => s.solo[xkey])
  const muted = useXR(s => s.muted[xkey] ?? NONE)
  const skip = useMemo(() => (solo !== undefined ? (i: number) => i !== solo : muted.length ? (i: number) => muted.includes(i) : undefined), [solo, muted])
  useLayoutEffect(() => { onView({ on, skip }) }, [on, skip, onView])
  useLayoutEffect(() => () => onView(null), [onView])
  return null
}
