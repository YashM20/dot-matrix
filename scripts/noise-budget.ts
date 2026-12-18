/** The noise timing budgets (§4) of scripts/noise.ts, and the Voronoi gate that scripts/gates.ts runs too. */
import { curl2, datan2, dexp, dpow, fbm2, noise2, voronoi2, type Metric } from '../src/engine/noise'
import { medianLoaded, type Loaded, type LoadRef } from './lib/load'
import { lcg, time, type Assert } from './noise-kit'

/**
 * Voronoi (#28): per metric, the best of 3 medians of 15 warm runs of a 144² voronoi2, each run after its own load
 * sample (lib/load.ts). The rounds go l2, l1, linf, l2, … so each metric's three medians are spread over about a
 * second. The gate, × scale: l2 ≤ 3.0 ms, l1 and linf ≤ 3.5 ms (`VORONOI_BUDGET`).
 * The scale is how long a frozen copy of the l2 search takes on this box right now (`VORONOI_REF`, sampled before
 * each run like the load factor), over its time on a usual runner: 1 there, below 1 on a faster runner, above on a
 * slower or busy one. The shared load factor never drops below 1, and its float loop doesn't track this code across
 * CPUs (a runner 1.4× faster on Voronoi runs it only 1.2× faster), so on a fast runner (l2 at 1.24 ms, not 1.85) the
 * budget stayed near 3.0 ms and a real 2× slowdown (2.56 ms) passed: the 2× check failed 0/3 on two main runs in a
 * row (#435). Scaled by the same kind of work, every metric keeps its headroom on every runner: plain about 60% of
 * its budget, slowed about 120%.
 * Why the best of 3: a short burst from a neighbour that slows the runs by 30% can miss the load samples. One such burst pushed one median
 * to 3.62 ms (the others 2.4 to 2.9) and failed the gate once. A burst that short spoils one round; a real slowdown
 * moves every round. `slow` (scripts/gates.ts) runs each grid twice, a true 2× slowdown, and every metric must fail.
 * l2 is the fastest metric (1.8 to 2.4 ms on a runner), so at 3.5 ms its 2× read only 4% over; at 3.0 ms it clears
 * by about 20%, like the others.
 */
export const VORONOI_BUDGET = { l2: 3, l1: 3.5, linf: 3.5 } as const
/**
 * The gate's reference workload: the l2 search of `voronoi2` as it stood when the budgets were read (3 × 3 cells, a
 * murmur finalizer for the feature points), on a 72² grid. A copy, so it never speeds up or slows down with the
 * engine: a slower `voronoi2` reads slower against it on any CPU. `ms`: its time on a usual runner, where l2 reads
 * 1.8 ms. The 144² l2 grid takes about 7.8× the copy on usual and slow runners and 9.8× on a fast one, so a fast
 * runner's budget comes out a little tight (plain runs at about 80% of it, 62% on a usual runner), never loose.
 */
function voronoiRef(): number {
  let s = 0
  for (let r = 0; r < 72; r++) for (let c = 0; c < 72; c++) {
    const x = c * 8 / 72, y = r * 8 / 72, cx = Math.floor(x), cy = Math.floor(y)
    let f1 = 9, f2 = 9
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      let h = Math.imul((cx + i) | 0, 0x27d4eb2d) ^ Math.imul((cy + j) | 0, 0x165667b1)
      h ^= h >>> 16; h = Math.imul(h, 0x85ebca6b); h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16
      const dx = cx + i + (h & 0xffff) / 65536 - x, dy = cy + j + (h >>> 16) / 65536 - y, d = dx * dx + dy * dy
      if (d < f1) { f2 = f1; f1 = d } else if (d < f2) f2 = d
    }
    s += Math.sqrt(f1) + Math.sqrt(f2)
  }
  return s
}
let refSink = 0
const VORONOI_REF: LoadRef = { time: () => { const a = performance.now(); refSink += voronoiRef(); return performance.now() - a }, ms: .235 }
export interface VoronoiMetric { metric: Metric; ms: number; load: number; budget: number }
export function voronoiBudget(slow = false): { ok: boolean; detail: string; metrics: VoronoiMetric[] } {
  const G = 144, out = { f1: 0, f2: 0, id: 0, x: 0, y: 0 }, reps = slow ? 2 : 1, names = ['l2', 'l1', 'linf'] as const
  const runs = names.map(m => {
    const f = () => { let s = 0; for (let k = 0; k < reps; k++) for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) s += voronoi2(c * 8 / G, r * 8 / G, 1, m, out).f1; return s }
    for (let k = 0; k < 5; k++) f()
    return f
  })
  const rounds: Loaded[][] = runs.map(() => [])
  for (let k = 0; k < 20; k++) VORONOI_REF.time()
  for (let round = 0; round < 3; round++) runs.forEach((f, i) => rounds[i].push(medianLoaded(f, 15, VORONOI_REF)))
  const scale = (t: Loaded) => t.speed, norm = (t: Loaded) => t.ms / scale(t)
  const best = rounds.map(rs => rs.reduce((a, b) => norm(b) < norm(a) ? b : a))
  const metrics = best.map((t, i) => ({ metric: names[i], ms: t.ms, load: scale(t), budget: VORONOI_BUDGET[names[i]] }))
  return {
    ok: metrics.every(m => m.ms <= m.budget * m.load),
    detail: best.map((t, i) => `${names[i]} ${t.ms.toFixed(2)} ms @ scale ${scale(t).toFixed(2)} (ref ${(t.speed * VORONOI_REF.ms).toFixed(3)} ms) → ${norm(t).toFixed(2)} / ${metrics[i].budget} (rounds ${rounds[i].map(r => norm(r).toFixed(2)).join(', ')})`).join(' · '),
    metrics,
  }
}

export function budgetChecks(assert: Assert): void {
  // ── budgets (§4): ratio gates are machine-independent; absolute gates scale by the load factor ─────────
  {
    const r = lcg(15), xs = Float64Array.from({ length: 1e6 }, () => r() * 20 - 10), ys = Float64Array.from({ length: 1e6 }, () => r() * 3 + .01)
    let sink = 0
    // interleaved runs, fastest of each: a ratio of two medians swings with the other processes on a shared box
    const ratio = (a: () => void, b: () => void) => { a(); b(); let ta = Infinity, tb = Infinity; for (let k = 0; k < 7; k++) { ta = Math.min(ta, time(a)[0]); tb = Math.min(tb, time(b)[0]) } return ta / tb }
    const at = ratio(() => { for (let i = 0; i < 1e6; i++) sink += datan2(xs[i], ys[i] - 1.5) }, () => { for (let i = 0; i < 1e6; i++) sink += Math.atan2(xs[i], ys[i] - 1.5) })
    const ex = ratio(() => { for (let i = 0; i < 1e6; i++) sink += dexp(xs[i]) }, () => { for (let i = 0; i < 1e6; i++) sink += Math.exp(xs[i]) })
    const pw = ratio(() => { for (let i = 0; i < 1e6; i++) sink += dpow(ys[i], xs[i]) }, () => { for (let i = 0; i < 1e6; i++) sink += Math.pow(ys[i], xs[i]) })
    assert('noise: budget datan2 ≤ 2× Math.atan2, dexp ≤ 4× Math.exp, dpow ≤ 6× Math.pow (1e6 calls, fastest of 7 interleaved)', at <= 2 && ex <= 4 && pw <= 6 && Number.isFinite(sink),
      `datan2 ${at.toFixed(2)}×, dexp ${ex.toFixed(2)}×, dpow ${pw.toFixed(2)}×`)
  }
  {
    // A shared box changes load within seconds, so each timing is normalised by load samples interleaved with it:
    // n rounds of (a 1e6-step copy of the load-factor loop, ~1.2 ms at load 1; the timed call), then the fastest
    // call over the fastest load sample (clamped to ≥ 1). Same scale as loadFactor(), but immune to load swings.
    const spin = () => { let s = 0; for (let i = 0; i < 1e6; i++) s += (i & 7) * .5; return s }
    const timed = (f: () => unknown, n = 15): [number, number] => {
      f(); spin()
      let tb = Infinity, tl = Infinity
      for (let k = 0; k < n; k++) { tl = Math.min(tl, time(spin)[0]); tb = Math.min(tb, time(f)[0]) }
      const lf = Math.max(1, tl / 1.2)
      return [tb, lf]
    }
    const fmt = ([ms, lf]: [number, number]) => `${ms.toFixed(2)} ms @ load ${lf.toFixed(2)} → ${(ms / lf).toFixed(2)}`
    const ok = ([ms, lf]: [number, number], gate: number) => ms <= gate * lf
    // explicit loops (a shared `f(c, r)` call site would go polymorphic and time the harness, not the noise)
    const G = 144, g = 48
    const n2 = timed(() => { let s = 0; for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) s += noise2(c * 6 / G, r * 6 / G, 1); return s })
    const fb = timed(() => { let s = 0; for (let r = 0; r < G; r++) for (let c = 0; c < G; c++) s += fbm2(c * 6 / G, r * 6 / G, 4, 1); return s })
    const fl = timed(() => { let s = 0; for (let r = 0; r < g; r++) for (let c = 0; c < g; c++) s += fbm2(c * 6 / g, r * 6 / g, 4, 1); return s }, 15)
    assert('noise: budget noise2 144² ≤ 1.2 ms, fbm2 4 oct 144² ≤ 4.5 ms, fbm2 4 oct 48² ≤ 0.8 ms (fastest warm run, × interleaved load)', ok(n2, 1.2) && ok(fb, 4.5) && ok(fl, .8),
      `noise2 ${fmt(n2)}, fbm2 ${fmt(fb)}, fbm2 48² ${fmt(fl)}`)
    const vor = voronoiBudget()
    assert('noise: budget voronoi2 144² l2 ≤ 3.0 ms, l1 / linf ≤ 3.5 ms (best of 3 medians of 15 warm runs, × interleaved load)', vor.ok, vor.detail)
    const r = lcg(35), px = Float64Array.from({ length: 1000 }, () => r() * 40), py = Float64Array.from({ length: 1000 }, () => r() * 40), v: [number, number] = [0, 0]
    const cu = timed(() => { let s = 0; for (let i = 0; i < 1000; i++) s += curl2(px[i], py[i], 2.5, 3, v)[0]; return s }, 21)
    assert('noise: budget curl2 2 oct, 1000 points ≤ 0.3 ms (fastest warm run, × interleaved load)', ok(cu, .3), fmt(cu))
  }
}
