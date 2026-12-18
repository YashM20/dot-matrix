/** F0.1 of the noise checks (scripts/noise.ts): the deterministic scalar math against `Math.*` and goldens/noise.json. */
import { datan2, dexp, dpow, ihash, rngFor } from '../src/engine/noise'
import { hash32 } from '../src/engine/math'
import { lcg, type Assert } from './noise-kit'

export function scalarMathChecks(assert: Assert, snap: Record<string, string>, golden: Record<string, string>): void {
  const drift = (keys: string[]) => keys.filter(k => snap[k] !== golden[k])

  // ── F0.1 deterministic scalar math ──────────────────────────────────────────────────────────────
  {
    const d = drift(['dsin', 'tsin'])
    assert('noise: dsin/tsin moved unchanged (FNV of 1e5 outputs = goldens/noise.json)', !d.length, d.map(k => `${k} ${snap[k]} ≠ ${golden[k]}`).join(', '))
    const rest = drift(Object.keys({ ...snap, ...golden }).filter(k => k !== 'dsin' && k !== 'tsin'))
    assert('noise: determinism hashes (dexp, dpow, datan2, ihash, rngFor, …) = goldens/noise.json', !rest.length, rest.length ? `changed: ${rest.join(', ')}` : `${Object.keys(snap).length} sweeps`)
  }
  {
    const r = lcg(11)
    let err = 0
    for (let i = 0; i < 2e6; i++) {
      // magnitudes over 8 decades, all four quadrants
      const y = (r() - .5) * 10 ** (r() * 8 - 4), x = (r() - .5) * 10 ** (r() * 8 - 4), e = Math.abs(datan2(y, x) - Math.atan2(y, x))
      if (e > err) err = e
    }
    const P = Math.PI, axes = datan2(0, 1) === 0 && datan2(1, 0) === P / 2 && datan2(-1, 0) === -P / 2 && datan2(0, -1) === P && datan2(5, 5) === P / 4 && datan2(-3, -3) === -3 * P / 4
    const edges = datan2(0, 0) === 0 && Number.isNaN(datan2(NaN, 1)) && Number.isNaN(datan2(1, NaN))
    assert('noise: datan2 ≤ 1e-9 vs Math.atan2 on 2e6 samples; axes, (0,0)=0, NaN→NaN', err <= 1e-9 && axes && edges, `max |Δ| ${err.toExponential(2)} rad`)
  }
  {
    const r = lcg(12)
    let err = 0
    for (let i = 0; i < 1e6; i++) { const x = -708 + r() * 1417, a = dexp(x), b = Math.exp(x), e = Math.abs(a - b) / b; if (e > err) err = e }
    const edges = dexp(0) === 1 && dexp(710) === Infinity && dexp(-746) === 0 && Number.isNaN(dexp(NaN)) && dexp(Infinity) === Infinity && dexp(-Infinity) === 0
    assert('noise: dexp rel err ≤ 1e-13 vs Math.exp on 1e6 samples over [−708, 709]; dexp(0) === 1; overflow → Infinity, underflow → 0, NaN → NaN', err <= 1e-13 && edges, `max rel ${err.toExponential(2)}`)
  }
  {
    const r = lcg(13)
    let near = 0, far = 0, nNear = 0, nFar = 0
    while (nNear + nFar < 1e6) {
      // x log-uniform over e^[−700, 700]; half the y keep |y·ln x| ≤ 50, half spread to the edge of the normal range
      const lx = (r() * 2 - 1) * 700, x = dexp(lx), lim = r() < .5 ? 50 : 700, y = (r() * 2 - 1) * lim / Math.max(Math.abs(lx), 1e-3)
      const b = Math.pow(x, y)
      if (!(b > 2.3e-308 && b < 1.7e308)) continue
      const e = Math.abs(dpow(x, y) - b) / b
      if (Math.abs(y * Math.log(x)) <= 50) { nNear++; if (e > near) near = e } else { nFar++; if (e > far) far = e }
    }
    assert('noise: dpow rel err ≤ 1e-12 vs Math.pow where |y·ln x| ≤ 50, ≤ 1e-9 elsewhere in the normal range (1e6 samples)', near <= 1e-12 && far <= 1e-9,
      `${near.toExponential(2)} over ${nNear}, ${far.toExponential(2)} over ${nFar}`)
  }
  {
    const r = lcg(14)
    let bad = 0
    for (let i = 0; i < 2e5; i++) {
      const x = (r() - .5) * (i % 3 === 0 ? 4 : 1.2), n = Math.floor(r() * 129) - 64
      let p = n === 0 ? 1 : x
      for (let k = 1; k < Math.abs(n); k++) p *= x
      if (n < 0) p = 1 / p
      if (!Object.is(dpow(x, n), p)) bad++
    }
    const edges = dpow(0, 0) === 1 && dpow(0, -1) === Infinity && dpow(-2, 3) === -8 && Number.isNaN(dpow(-2, .5)) && Math.abs(dpow(-2, 66) / 2 ** 66 - 1) < 1e-14 && Math.abs(dpow(-2, 67) / -(2 ** 67) - 1) < 1e-14 && dpow(0, .5) === 0 && dpow(0, -.5) === Infinity && Number.isNaN(dpow(NaN, 2)) && dpow(NaN, 0) === 1
    assert('noise: dpow integer path (|y| ≤ 64) matches repeated multiplication bit-for-bit; edges 0^0, 0^−1, (−2)^3, (−2)^0.5', !bad && edges, `${bad} of 2e5 differ`)
  }
  {
    const P = 2 ** 23, seen = new Set<number>()
    let dup = 0
    for (const base of [0, P, -P, 2 ** 30, -(2 ** 31), 2 ** 31 - 4096]) for (let k = 0; k < 4096; k++) { const h = ihash(base + k); if (seen.has(h)) dup++; seen.add(h) }
    const pairs = ihash(P) !== ihash(-P) && ihash(P, 1) !== ihash(P + 1, 1) && ihash(0, 0, 1) !== ihash(0, 1, 0) && ihash(1, 0, 0) !== ihash(0, 1, 0)
    const legacyAliases = hash32(P) === hash32(-P)
    const u32 = [1, -1, 2 ** 31 - 1, -(2 ** 31)].every(a => { const h = ihash(a, 3, 5); return Number.isInteger(h) && h >= 0 && h < 2 ** 32 })
    assert('noise: ihash full-range ints, no aliasing at ±2²³ (hash32 does)', !dup && pairs && legacyAliases && u32, `${seen.size} ints around 0, ±2²³, 2³⁰, ±2³¹: ${dup} collisions; hash32(2²³) ${legacyAliases ? '===' : '!=='} hash32(−2²³)`)
  }
  {
    const first = (seed: number, id: number, step: number) => { const g = rngFor(seed, id, step); return [g(), g(), g()].join(',') }
    const streams = new Set<string>()
    for (let id = 0; id < 64; id++) for (let step = 0; step < 64; step++) streams.add(first(9, id, step))
    const again = first(9, 3, 4) === first(9, 3, 4), seeded = first(9, 3, 4) !== first(10, 3, 4), dflt = first(9, 3, 0) === (() => { const g = rngFor(9, 3); return [g(), g(), g()].join(',') })()
    let lo = 1, hi = 0
    const g = rngFor(1, 2, 3)
    for (let i = 0; i < 1e4; i++) { const v = g(); if (v < lo) lo = v; if (v > hi) hi = v }
    assert('noise: rngFor streams differ per id and step', streams.size === 64 * 64 && again && seeded && dflt && lo >= 0 && hi < 1, `${streams.size}/4096 distinct (id × step), in [${lo.toFixed(4)}, ${hi.toFixed(4)}]`)
  }
}
