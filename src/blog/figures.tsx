/**
 * Figures a post's `diagram` and `interactive` notes can show, by the note's `what` (#77). They are the essay's own
 * figures, each loaded in its own chunk when it scrolls near (`Figure` in src/essay/ui/Lazy.tsx):
 *
 *   quantize  the quantize steps and squircle roundness sliders (FigQuantize)
 *   ir        the Field IR editor with its starting program (FigIR)
 *   program   FigIR running the code block right after the note (the cookbook's recipes)
 *   ci-before-after, probe-shards, ci-timeline   the faster-ci post's CI numbers, still charts (FigCi, #554)
 *
 * The Field IR figures load the noise pack first, so `noise()`, `fbm()`, `turb()` and `voronoi()` work as in MAKE.
 * A `what` this table doesn't know stays a placeholder (shown only with `?drafts`, Doc.tsx).
 */
import { lazy, type ComponentType } from 'react'

const quantize = lazy(() => import('../essay/figures/FigQuantize'))
/** The faster-ci figures share one chunk; each `what` is its own lazy component so `Figure` can mount it alone. */
const ci = Object.fromEntries((['ci-before-after', 'probe-shards', 'ci-timeline'] as const).map(id =>
  [id, lazy(() => import('./FigCi').then(m => ({ default: () => <m.default id={id} /> })))])) as Record<string, ComponentType>

/** One lazy component per program source (module-level, so its identity is stable across renders). */
const programs = new Map<string, ComponentType>()
function programBody(src?: string): ComponentType {
  const key = src ?? ''
  let body = programs.get(key)
  if (!body) {
    body = lazy(() => Promise.all([import('../essay/figures/FigIR'), import('../engine/noise/ir')]).then(([m]) => ({ default: () => <m.default start={src} /> })))
    programs.set(key, body)
  }
  return body
}

/** The figure for a note, or undefined when there is none yet. `src` is the program a `program` note runs. */
export function figureBody(what: string, src?: string): ComponentType | undefined {
  if (what === 'quantize') return quantize
  if (Object.hasOwn(ci, what)) return ci[what]
  if (what === 'ir') return programBody()
  if (what === 'program' && src !== undefined) return programBody(src)
  return undefined
}
