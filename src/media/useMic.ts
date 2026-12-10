import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Raster } from '../engine/raster'
import type { CameraStatus } from './camera'

type MicModule = typeof import('./mic')
let core: MicModule | null = null, loading: Promise<MicModule> | null = null
const loadCore = () => (loading ??= import('./mic').then(m => (core = m), (error: unknown) => { loading = null; throw error }))

/** `data.micState` codes, the same as `camState`: 0 off, 1 asking, 2 live, 3 no microphone. */
const STATE: Record<CameraStatus, number> = { idle: 0, starting: 1, live: 2, denied: 3, error: 3 }

export interface MicFeed {
  /** Merged into the card's `data`: `micState`. */
  data: Record<string, number>
  /** `ctx.media.onset` for this frame (`src/media/mic.ts`), undefined unless live. Stable identity. */
  read: () => Raster | undefined
}

/**
 * Microphone onsets for a card with a `mic` control next to its camera (#22). Nothing is asked and no AudioContext
 * exists until `on` turns true, which only the card's own control does. Stops when `on` turns false, the card
 * unmounts or the tab is hidden.
 */
export function useMic(enabled: boolean, on: boolean): MicFeed {
  const [status, setStatus] = useState<CameraStatus>('idle')
  const [mod, setMod] = useState(core)
  useEffect(() => {
    if (!enabled || !on || mod) return
    let live = true
    loadCore().then(m => { if (live) setMod(m) }, () => { if (live) setStatus('error') })
    return () => { live = false }
  }, [enabled, on, mod])
  const mic = useMemo(() => (mod && enabled ? mod.createMic({ onStatus: setStatus }) : null), [mod, enabled])
  useEffect(() => {
    if (!mic) return
    if (!on) { mic.stop(); return }
    const sync = () => { if (document.hidden) mic.stop(); else void mic.start() }
    sync()
    document.addEventListener('visibilitychange', sync)
    return () => { document.removeEventListener('visibilitychange', sync); mic.stop() }
  }, [mic, on])
  const read = useCallback(() => (mic && mic.read() ? mic.raster : undefined), [mic])
  const shown: CameraStatus = on ? status : 'idle'
  const data = useMemo((): Record<string, number> => (enabled ? { micState: STATE[shown] } : {}), [enabled, shown])
  return { data, read }
}
