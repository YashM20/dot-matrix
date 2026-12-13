import { createElement, useEffect, useState, type ComponentType } from 'react'
import { prefetching } from '../site/stale-deploy'

export interface WarmComponent<P extends object> {
  /** Starts loading the chunk once; a failed load clears the cache so the next call retries. */
  warm(): Promise<ComponentType<P>>
  /** `warm()` ahead of an open (idle, hover, focus, a bare modifier key): quiet, so a stale deploy's missing chunk
   * reloads nothing until the panel is really opened (src/site/stale-deploy.ts). Never rejects. */
  prefetch(): void
  /** The loaded component, or null until the chunk resolves (synchronous read, no Suspense). */
  get(): ComponentType<P> | null
  /** Static wrapper component: renders synchronously once warmed, or loads on mount without React 19's 300 ms Suspense fallback throttle (#683). */
  Component: ComponentType<P>
}

/**
 * Direct module cache for a lazily loaded UI panel (palette, help sheet, theme popover, shell, wallpaper maker).
 * `React.lazy()` starts uninitialized and throws a Promise on its first render even when its chunk is already
 * cached, committing `<Suspense fallback>` and tripping React 19's 300 ms `FALLBACK_THROTTLE_MS` before reveal.
 * Holding the resolved component in a module slot lets a warmed panel render synchronously on the click frame,
 * and a cold panel render the moment its chunk arrives with no fallback throttle (#683).
 */
export function warmComponent<P extends object>(load: () => Promise<ComponentType<P>>): WarmComponent<P> {
  let comp: ComponentType<P> | null = null
  let pending: Promise<ComponentType<P>> | null = null
  // mounted wrappers still waiting: told when a load lands, so one whose own load failed shows a later retry's success
  const waiting = new Set<() => void>()
  const warm = () => (pending ??= load().then(c => { comp = c; waiting.forEach(f => f()); return c }, (e: unknown) => { pending = null; throw e }))
  function Warm(props: P) {
    // reads external module state (`comp`), which flips asynchronously when `warm()` settles
    'use no memo'
    const [, landed] = useState(0)
    const Target = comp
    useEffect(() => {
      if (Target) return
      const f = () => landed(n => n + 1)
      waiting.add(f)
      if (comp) f(); else warm().catch(() => {})
      return () => { waiting.delete(f) }
    }, [Target])
    return Target ? createElement(Target, props) : null
  }
  return { warm, prefetch: () => { prefetching(warm).catch(() => {}) }, get: () => comp, Component: Warm }
}

/** Runs `fn` on the next browser idle turn (fallback `setTimeout`), returning a cancel function. */
export function scheduleIdle(fn: () => void, timeout = 2000): () => void {
  const g = globalThis as typeof globalThis & { requestIdleCallback?: Window['requestIdleCallback']; cancelIdleCallback?: Window['cancelIdleCallback'] }
  if (typeof g.requestIdleCallback === 'function') {
    const id = g.requestIdleCallback(() => fn(), { timeout })
    return () => g.cancelIdleCallback?.(id)
  }
  const t = setTimeout(fn, Math.min(timeout, 200))
  return () => clearTimeout(t)
}
