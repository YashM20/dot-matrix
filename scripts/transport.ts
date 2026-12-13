/**
 * Checks for optimal-transport dot migration (#668, src/engine/migrate/transport.ts) and the MOTION voice note card
 * that shows it (src/widgets/boards/motion-voice.ts):
 * - Exact assignment: matches a brute-force minimum over every permutation on small sets, rectangular too.
 * - Pairing: every target filled and every source used (split), min(n) pairs and |nA − nB| spares (fade), the same
 *   input gives the same pairing, A → A is the identity, exact beats the Hilbert-rank pairing, and the sliced
 *   pairing for large sets lands within 1.6× of the exact cost on a set both can solve and covers both sets.
 * - Frames: t = 0 / 1 are A / B exactly, total size is conserved at the ends (split: every dot keeps its size), the
 *   frame writes into the buffer it was given, and a 3000-dot frame costs well under a millisecond.
 * - Card: reduced motion is the settled frame, the icons rest on whole cells with no touching dots, red only while
 *   the note plays, and a frame (layers + sample) in ≤ 4 ms (median, warm × load). card-state.ts covers pure draws.
 * Called from verify.ts (`transportChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/transport.ts`.
 */
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import { assignExact, transport, TRANSPORT_STRIDE, type TransportDot } from '../src/engine/migrate/transport'
import { migrate } from '../src/engine/migrate/migrate'
import { withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { voiceCard } from '../src/widgets/boards/motion-voice'
import { fmtLoaded, medianLoaded } from './lib/load'
import { touchingPairs } from './touching'

type Assert = (name: string, cond: boolean, detail?: string) => void

/** Deterministic points in [0, w)². */
const hash01 = (i: number, s: number) => { const x = Math.sin(i * 127.1 + s * 311.7) * 43758.5453; return x - Math.floor(x) }
const cloud = (n: number, seed: number, w = 100): TransportDot[] => Array.from({ length: n }, (_, i) => ({ x: hash01(i, seed) * w, y: hash01(i, seed + 1) * w, r: 1 + hash01(i, seed + 2) }))
const d2 = (a: TransportDot, b: TransportDot) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2

function bruteMin(cost: number[], n: number, m: number): number {
  let best = Infinity
  const used = new Array(m).fill(false)
  const go = (i: number, s: number) => {
    if (s >= best) return
    if (i === n) { best = s; return }
    for (let j = 0; j < m; j++) if (!used[j]) { used[j] = true; go(i + 1, s + cost[i * m + j]); used[j] = false }
  }
  go(0, 0)
  return best
}

export function transportChecks(assert: Assert) {
  // exact assignment against brute force: square and rectangular, 20 random cases each
  let exactOk = true, detail = ''
  for (let c = 0; c < 40 && exactOk; c++) {
    const n = 2 + (c % 5), m = c < 20 ? n : n + 1 + (c % 3), cost = Array.from({ length: n * m }, (_, i) => Math.round(hash01(i, c + 7) * 100))
    const col = assignExact(cost, n, m), got = col.reduce((s, j, i) => s + cost[i * m + j], 0), distinct = new Set(col).size === n
    if (!distinct || Math.abs(got - bruteMin(cost, n, m)) > 1e-9) { exactOk = false; detail = `case ${c}: ${got} vs ${bruteMin(cost, n, m)}` }
  }
  assert('transport assignExact: equals the brute-force minimum on 40 square and rectangular cases, one column per row', exactOk, detail)

  // pairing: split fills every target and uses every source; fade pairs min(n); determinism; identity
  const A = cloud(60, 1), B = cloud(75, 2)
  const s1 = transport(A, B), s2 = transport(A, B), f = transport(A, B, { spares: 'fade' })
  const key = (m: typeof s1) => Array.from(m.fromIndex, (a, k) => `${a}>${m.toIndex[k]}`).join()
  const splitOk = s1.exact && s1.count === 75 && new Set(s1.toIndex).size === 75 && new Set(s1.fromIndex).size === 60 && !s1.fromIndex.includes(-1)
  const pairs = Array.from(f.fromIndex).filter((a, k) => a >= 0 && f.toIndex[k] >= 0).length, grow = Array.from(f.fromIndex).filter(a => a < 0).length
  const fadeOk = f.count === 75 && pairs === 60 && grow === 15 && new Set(f.toIndex).size === 75
  const self = transport(A, A), selfOk = self.cost === 0 && Array.from(self.fromIndex).every((a, k) => a === self.toIndex[k])
  // the copies of a split are capped: no source leaves as more than ⌈75 / 60⌉ = 2 dots
  const copies = new Map<number, number>(); for (const a of s1.fromIndex) copies.set(a, (copies.get(a) ?? 0) + 1)
  assert('transport pairing: split fills all 75 targets from all 60 sources (≤ 2 copies each), fade pairs 60 and grows 15, deterministic, A → A is identity',
    splitOk && fadeOk && key(s1) === key(s2) && selfOk && Math.max(...copies.values()) <= 2, `split ${s1.count}, fade pairs ${pairs} spares ${grow}`)

  // cost: exact beats the Hilbert-rank pairing; the projection pairing stays close to exact on a set both can solve
  const E = cloud(180, 5), F = cloud(180, 9), ex = transport(E, F), pr = transport(E, F, { exact: 0 }), pr2 = transport(E, F, { exact: 0 })
  const hil = migrate(E.map(d => ({ ...d, opacity: 1, color: '#fff' })), F.map(d => ({ ...d, opacity: 1, color: '#fff' })))
  let hilCost = 0; for (let k = 0; k < hil.count; k++) hilCost += d2(E[hil.fromIndex[k]], F[hil.toIndex[k]])
  assert('transport cost: exact ≤ sliced ≤ 1.6 × exact, sliced is deterministic, and exact < Hilbert rank (180 dots each)',
    ex.exact && !pr.exact && ex.cost <= pr.cost + 1e-6 && pr.cost <= 1.6 * ex.cost && ex.cost < hilCost && key(pr) === key(pr2),
    `exact ${ex.cost.toFixed(0)}, sliced ${pr.cost.toFixed(0)} (${(pr.cost / ex.cost).toFixed(2)}×), hilbert ${hilCost.toFixed(0)} (${(hilCost / ex.cost).toFixed(2)}×)`)
  // the sliced path with unequal counts: split covers both sets, fade pairs min(n) and leaves the rest as spares
  const ls = transport(cloud(500, 13), cloud(420, 17)), lf = transport(cloud(500, 13), cloud(420, 17), { spares: 'fade' })
  const lfPairs = Array.from(lf.toIndex).filter(j => j >= 0).length
  assert('transport sliced counts: 500 → 420 split uses all 500 and fills all 420, fade pairs 420 and fades 80',
    !ls.exact && ls.count === 500 && new Set(ls.fromIndex).size === 500 && new Set(ls.toIndex).size === 420 && !ls.toIndex.includes(-1) && lf.count === 500 && lfPairs === 420 && new Set(Array.from(lf.toIndex).filter(j => j >= 0)).size === 420)

  // frames: ends reproduce A and B (as sets), sizes are conserved per dot in split, the buffer is reused
  const at = (m: typeof s1, t: number) => { const fr = m.frame(t), out: string[] = []; for (let k = 0; k < m.count; k++) { const w = k * TRANSPORT_STRIDE; if (fr[w + 2] > 1e-9) out.push(`${fr[w].toFixed(4)},${fr[w + 1].toFixed(4)},${fr[w + 2].toFixed(4)}`) } return new Set(out) }
  const setOf = (ds: TransportDot[]) => new Set(ds.map(d => `${d.x.toFixed(4)},${d.y.toFixed(4)},${d.r.toFixed(4)}`))
  const same = (a: Set<string>, b: Set<string>) => a.size === b.size && [...a].every(x => b.has(x))
  const big = transport(cloud(3000, 3, 576), cloud(2600, 4, 576), { stagger: .3, arc: .1 })
  const buf = new Float64Array(big.count * TRANSPORT_STRIDE), reused = big.frame(.4, buf) === buf && big.frame(.5) === big.frame(.6)
  const ends = same(at(s1, 0), setOf(A)) && same(at(s1, 1), setOf(B)) && same(at(f, 0), setOf(A)) && same(at(f, 1), setOf(B))
  const t0 = performance.now(); for (let i = 0; i < 50; i++) big.frame(i / 50, buf); const frameMs = (performance.now() - t0) / 50
  assert('transport frame: t = 0 / 1 are A / B, the given buffer is written in place, a 3000-dot frame < 1 ms',
    ends && reused && !big.exact && frameMs < 1, `${frameMs.toFixed(3)} ms a frame (3000 dots, sliced pairing)`)
  const empty = transport([], A.slice(0, 5)), emptyOk = empty.count === 5 && empty.frame(0)[2] === 0 && empty.frame(1)[2] === A[0].r
  assert('transport counts: [] → B grows every dot in place', emptyOk)

  // the card
  const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: voiceCard.grid, ...extra, data: { ...voiceCard.defaults, ...extra.data } })
  const sample = (p: WidgetPreset, ctx: WidgetContext): DotInstance[] => sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480)
  const sig = (d: DotInstance[]) => d.map(x => `${x.x.toFixed(2)},${x.y.toFixed(2)},${x.r.toFixed(2)},${x.color}`).join(';')
  const still = sig(sample(voiceCard, ctxOf(5.1, { reducedMotion: true }))) === sig(sample(voiceCard, ctxOf(2.6)))
  const restOnGrid = [0.2, 2.6, 5.5].every(t => voiceCard.layers(ctxOf(t)).every(l => !l.sites || l.sites.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)) || l.size === 1.3))
  const reds = [0.2, .8, 2.6, 4.6, 5.5, 6.9].map(t => new Set(sample(voiceCard, ctxOf(t)).filter(d => d.color === dot480.dotActive).map(d => d.y.toFixed(0))).size)
  const redOk = reds[2] > 0 && reds[0] === 0 && reds[4] === 0
  const frames = [.6, .9, 3.9, 4.1, 5.7, 5.9].map(t => voiceCard.layers(ctxOf(t)).length)
  const touching = [0.2, 2.6, 5.5].map(t => touchingPairs(sample(voiceCard, ctxOf(t))).length)
  assert('voice card: reduced motion = the settled frame, the icon rests on whole cells with no touching dots, red only while playing, flight frames draw',
    still && restOnGrid && touching.every(n => n === 0) && redOk && frames.every(n => n > 4), `red rows ${reds.join(',')}, touching ${touching.join(',')}`)
  const timed = medianLoaded(i => sample(voiceCard, ctxOf(.5 + (i % 20) * .035 + (i % 3) * 2.6)), 60)
  assert('voice card: a frame (layers + sample) ≤ 4 ms (median, warm × load)', timed.ms / timed.load <= 4, fmtLoaded(timed))
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('transport')
  transportChecks(assert)
  done()
}
