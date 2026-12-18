/**
 * Where a live card's first frame is drawn (#794). A card page mounts its card with no entrance, so the live effect's
 * first frame used to sample and draw the whole card in the mount task: on a phone that was the page's one long task
 * (pond-maple's 17,000 dots, mirror-camera's 12,000). A heavy card whose frames the sample worker can draw now asks the
 * worker for that frame too, as its later frames already do, and the main thread only blits the reply. A light card
 * keeps its first frame on this thread, so it shows at once.
 *
 * Plain TypeScript (no React), so the rule is checked in Node (`scripts/verify/first-frame.ts`).
 */
import type { GridConfig, Layer } from '../engine/types'

/** A live card whose first frame may light more dots than this takes it from the worker. The static entrance's bar (#819). */
export const WORKER_FIRST_DOTS = 4000

/**
 * A prebuilt card page's sampled facts (postbuild's `data-facts`) name a heavy card: its first frame will come from the
 * worker, so the app starts the worker as the page loads (`warmWorker`, src/App.tsx). Malformed facts: no.
 */
export function heavyFacts(json: string | undefined): boolean {
  try { const dots = (JSON.parse(json ?? '') as { dots?: unknown }).dots; return Number.isInteger(dots) && (dots as number) > WORKER_FIRST_DOTS } catch { return false }
}

/** Probe every this many cells (each way) of a field with no cells of its own: about 1/16 of its window is evaluated. */
const PROBE = 4

/**
 * About how many dots a frame of `layers` lights, from the layers alone (nothing is sampled or drawn): a site layer's
 * sites; a field with cells on its own grid, its lit cells (a typed-array scan); any other field, its lit share of a
 * 1-in-16 probe of its window (`bounds`, else the whole grid of its lattice) times the window. Overlapping layers add up,
 * so a card with a full backdrop under its picture reads a little high.
 */
export function estimateDots(layers: readonly Layer[], grid: GridConfig): number {
  let n = 0
  for (const l of layers) {
    if (l.sites) { n += l.sites.length; continue }
    const [kx, ky] = factors(l.lattice), [ox, oy] = l.origin ?? [0, 0]
    const cols = Math.max(1, Math.floor((grid.cols - ox) / kx)), rows = Math.max(1, Math.floor((grid.rows - oy) / ky))
    const f = l.field, b = f.bounds
    const c0 = b ? Math.max(0, Math.floor(b[0])) : 0, r0 = b ? Math.max(0, Math.floor(b[1])) : 0
    const c1 = b ? Math.min(cols - 1, Math.ceil(b[2])) : cols - 1, r1 = b ? Math.min(rows - 1, Math.ceil(b[3])) : rows - 1
    if (c0 > c1 || r0 > r1) continue
    const cells = f.cells
    if (cells && cells.cols === cols && cells.rows === rows) {
      const d = cells.data, m = cells.mask
      for (let r = r0; r <= r1; r++) for (let c = c0, k = r * cols + c0; c <= c1; c++, k++) if (d[k] > 0 && !(m && m[k] < 0)) n++
      continue
    }
    // the sampler's cell centres (gridSampler `cellU`) and, for a footprint field, its cell size
    const du = 1 / Math.max(1, cols - 1), dv = 1 / Math.max(1, rows - 1)
    let lit = 0, probes = 0
    for (let r = r0 + (PROBE >> 1) % (r1 - r0 + 1); r <= r1; r += PROBE) {
      const v = rows === 1 ? .5 : r * dv
      for (let c = c0 + (PROBE >> 1) % (c1 - c0 + 1); c <= c1; c += PROBE) {
        const u = cols === 1 ? .5 : c * du, value = f.footprint ? f(u, v, du, dv) : f(u, v)
        probes++
        if (value > 0) lit++
      }
    }
    if (probes) n += Math.round(lit / probes * (c1 - c0 + 1) * (r1 - r0 + 1))
  }
  return n
}

const factor = (k: number | undefined) => (k !== undefined && Number.isFinite(k) && k > 0 ? k : 1)
const factors = (k: Layer['lattice']): [number, number] => (Array.isArray(k) ? [factor(k[0]), factor(k[1])] : [factor(k), factor(k)])

/**
 * Does a live card's first frame, the one drawn before paint on a canvas its live frames haven't used yet, go to the
 * worker? When the worker can draw this card (`remote`), the card keeps no local state right now (`local`: input, a
 * game, live media), no transient runs (an entrance's first frame is blank and draws nothing here; a burst, change or
 * migration needs this thread), the canvas isn't a blank one that replaced a canvas this card already drew on
 * (`remounted`: a renderer switch; the card would vanish until the reply, where a fresh mount had nothing to show yet
 * and a canvas that kept its frame keeps showing it), and the frame is heavy. `dots` is asked last, so a card that
 * fails a cheaper test never pays for the estimate.
 */
export function workerFirstFrame(o: { remote: boolean; local: boolean; transient: string | undefined; remounted: boolean }, dots: () => number): boolean {
  return o.remote && !o.local && !o.transient && !o.remounted && dots() > WORKER_FIRST_DOTS
}
