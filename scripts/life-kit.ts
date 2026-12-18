/**
 * Shared helpers of the life checks (scripts/life.ts and its parts): the Assert shape, the load factor of
 * scripts/algorithms.ts, a float FNV-1a, a seeded rng, and `pond()`, the pond board loaded under a frozen wall clock.
 */
import { freezeWallClock } from './lib/freeze'

export type Assert = (name: string, cond: boolean, detail?: string) => void
export const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
export const time = <T>(f: () => T): [number, T] => { const a = performance.now(), r = f(); return [performance.now() - a, r] }
/** The load factor of scripts/algorithms.ts (a fixed float loop that takes ~12 ms on the budget machine). */
export function loadFactor(): number {
  const run = () => { let s = 0; for (let i = 0; i < 1e7; i++) s += (i & 7) * .5; return s }
  run()
  return Math.max(1, median([0, 1, 2].map(() => time(run)[0])) / 12)
}
/** FNV-1a 32 over the bits of a float array (or bytes). */
export function fnv(a: ArrayLike<number>, float = true): string {
  let h = 0x811c9dc5
  const f = new Float32Array(1), u = new Uint32Array(f.buffer)
  for (let i = 0; i < a.length; i++) {
    let w = a[i]
    if (float) { f[0] = a[i]; w = u[0] }
    for (let b = 0; b < 4; b++) { h ^= (w >>> (8 * b)) & 0xff; h = Math.imul(h, 0x01000193) >>> 0 }
  }
  return h.toString(16).padStart(8, '0')
}
export const rng = (seed: number) => () => { seed = (Math.imul(seed ^ (seed >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((seed ^ (seed >>> 13)) >>> 0) / 4294967296 }

export async function pond() {
  freezeWallClock()
  return import('../src/widgets/boards/pond/index')
}
