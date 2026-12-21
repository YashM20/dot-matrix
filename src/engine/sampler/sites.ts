/** The site table (gridSampler.ts): explicit sites merged by position to 2 dp, without a string or object per site. */
import type { Tone } from '../types'

/**
 * One coordinate of a site's merge key: the integer behind `x.toFixed(2)`, negatives (incl. "-0.00") mapped below 0.
 * A site on an odd eighth of a cell (0.125, 0.375, …) is an exact rounding tie here and takes the slow `toFixed` path,
 * so a card with thousands of moving sites should put them on quarter cells (CROWD's heads, #513).
 */
function hundredths(x: number): number {
  const m = Math.abs(x) * 100
  let n = Math.round(m)
  // only a near-tie can round differently from toFixed's exact decimal rounding: ask toFixed then
  if (Math.abs(m - n) > .499) n = Math.round(+Math.abs(x).toFixed(2) * 100)
  return x < 0 ? -n - 1 : n
}
const KEY_SPAN = 2 ** 26

/**
 * The merged sites of one frame, in first-seen order. Sites merge when their positions agree to 2 dp, i.e. when
 * `${x.toFixed(2)},${y.toFixed(2)}` matches: the (hundredths(x), hundredths(y)) pair has exactly that equality and
 * goes in an open-addressing table (no string, no object per site); far-off sites fall back to the string in `far`.
 * A merge overwrites the site's slot, so the order is a Map's insertion order.
 */
export interface SiteTable {
  n: number; mask: number
  /** hash slot → site index + 1 (0 = empty); the site's key pair */
  slot: Int32Array; kx: Int32Array; ky: Int32Array
  x: Float64Array; y: Float64Array; k: Float64Array; value: Float64Array; form: Int32Array; tone: (Tone | undefined)[]
  far: Map<string, number> | null
}
export function siteTable(cap: number, into?: SiteTable): SiteTable {
  let size = 16
  while (size < cap * 2) size *= 2
  if (into && into.slot.length >= size && into.x.length >= cap) {
    into.slot.fill(0, 0, size); into.n = 0; into.mask = size - 1; into.far = null; into.tone.length = 0
    return into
  }
  return { n: 0, mask: size - 1, slot: new Int32Array(size), kx: new Int32Array(cap), ky: new Int32Array(cap),
    x: new Float64Array(cap), y: new Float64Array(cap), k: new Float64Array(cap), value: new Float64Array(cap), form: new Int32Array(cap), tone: [], far: null }
}
let pooledSites: SiteTable | undefined
/** Index of the site at (x, y) in `s`, or −1 (`add`: −1 − the index of a new slot). */
export function siteIndex(s: SiteTable, x: number, y: number): number {
  const kx = hundredths(x), ky = hundredths(y)
  if (Math.abs(kx) >= KEY_SPAN || Math.abs(ky) >= KEY_SPAN) {
    const key = `${x.toFixed(2)},${y.toFixed(2)}`, far = (s.far ??= new Map()), at = far.get(key)
    if (at !== undefined) return at
    far.set(key, s.n)
    return -1 - s.n++
  }
  let h = (Math.imul(kx, 0x9e3779b1) ^ Math.imul(ky, 0x85ebca77)) >>> 0
  for (h = (h ^ (h >>> 15)) & s.mask; ; h = (h + 1) & s.mask) {
    const at = s.slot[h] - 1
    if (at < 0) { s.slot[h] = s.n + 1; s.kx[s.n] = kx; s.ky[s.n] = ky; return -1 - s.n++ }
    if (s.kx[at] === kx && s.ky[at] === ky) return at
  }
}
/** The outermost call's table, reused frame to frame (a field that samples gets its own `siteTable`). */
export const pooledSiteTable = (cap: number): SiteTable => (pooledSites = siteTable(cap, pooledSites))
