/**
 * Shared pieces of the noise checks (scripts/noise.ts): the fixed LCG and FNV-1a the sweeps run on, the timing
 * helpers, and the determinism snapshot pinned in `goldens/noise.json`.
 */
import { curl2, datan2, dexp, dpow, dsin, fbm2, ihash, noise2, noise3, ridge2, rngFor, tsin, turb2, valueNoise2, voronoi2, voronoiBorder2 } from '../src/engine/noise'

export type Assert = (name: string, cond: boolean, detail?: string) => void
export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
export const time = <T>(f: () => T): [number, T] => { const a = performance.now(), r = f(); return [performance.now() - a, r] }

/** A fixed LCG stream (the inputs of every sweep below; plain integer arithmetic, the same in every engine). */
export function lcg(seed: number) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296 } }
/** FNV-1a 32 over the little-endian bytes of the doubles. */
function fnv(values: Float64Array): string {
  const b = new Uint8Array(values.buffer, values.byteOffset, values.byteLength)
  let h = 0x811c9dc5
  for (let i = 0; i < b.length; i++) { h ^= b[i]; h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}
const sweep = (n: number, f: (i: number) => number) => { const out = new Float64Array(n); for (let i = 0; i < n; i++) out[i] = f(i); return fnv(out) }

/** The determinism hashes: fixed inputs in, FNV of the output bits. Same values under every engine or the module is broken. */
export function snapshot(): Record<string, string> {
  const xs = (i: number) => (i - 50000) * 0.0123456789 + (i % 7) * 1e-3
  const r1 = lcg(1), r2 = lcg(2), r3 = lcg(3)
  return {
    dsin: sweep(1e5, i => dsin(xs(i))),
    tsin: sweep(1e5, i => tsin(xs(i))),
    datan2: sweep(1e5, () => datan2((r1() - .5) * 20, (r1() - .5) * 20)),
    dexp: sweep(1e5, () => dexp(r2() * 1450 - 740)),
    dpow: sweep(1e5, i => i % 4 === 0 ? dpow(r3() * 10 - 5, Math.floor(r3() * 129) - 64) : dpow(r3() * 100, (r3() - .5) * 20)),
    ihash: sweep(1e5, i => ihash(i * 2654435761, -i, i * 7)),
    rngFor: sweep(1e5, i => rngFor(7, i >> 4, i & 15)()),
    noise2: sweep(1e5, i => noise2((i % 317) * .173 - 20, (i / 317) * .211 - 30, i & 3)),
    noise3: sweep(1e5, i => noise3((i % 317) * .173 - 20, (i / 317) * .211 - 30, (i % 13) * .37, i & 3)),
    fbm2: sweep(1e5, i => fbm2((i % 317) * .0731, (i / 317) * .0917, 1 + (i % 8), 5)),
    turb2: sweep(2e4, i => turb2((i % 141) * .0731, (i / 141) * .0917, 4, 6)),
    ridge2: sweep(2e4, i => ridge2((i % 141) * .0731, (i / 141) * .0917, 5, 7)),
    valueNoise2: sweep(2e4, i => valueNoise2((i % 141) * .37, (i / 141) * .29, 9)),
    voronoiL2: sweep(4e4, i => { const o = voronoi2((i % 199) * .113 - 9, (i / 199) * .127 - 9, 3, 'l2'); return i & 1 ? o.f2 - o.f1 : o.id + o.x * o.y }),
    voronoiL1: sweep(4e4, i => { const o = voronoi2((i % 199) * .113 - 9, (i / 199) * .127 - 9, 4, 'l1'); return i & 1 ? o.f2 : o.f1 + o.id }),
    voronoiLinf: sweep(4e4, i => { const o = voronoi2((i % 199) * .113 - 9, (i / 199) * .127 - 9, 5, 'linf'); return i & 1 ? o.f2 : o.f1 + o.x }),
    voronoiBorder2: sweep(4e4, i => voronoiBorder2((i % 199) * .113 - 9, (i / 199) * .127 - 9, 6)),
    curl2: sweep(4e4, i => curl2((i % 199) * .113 - 9, (i / 199) * .127 - 9, (i % 5) * .7, 7)[i & 1]),
  }
}
