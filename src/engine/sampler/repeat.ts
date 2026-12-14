import type { DotInstance, DotStyle, GridConfig, JointGeom, Layer, ThemeTokens } from '../types'
import { reserve, type DotBuffer } from '../buffer/dotBuffer'
import { samplerExt } from './ext'

/**
 * Frame repeat: a card whose frame repeats (a still hold, or a short loop like an 8-frame scene) hands the sampler a
 * marked `Layer[]` (`stableLayers`, `frameMemo`), and the sampler copies the dots it kept for that array instead of
 * sampling every cell again. Speed only: the dots are the ones a fresh sample would give.
 *
 * The promise is the card's. A marked array must give the same values from every field for as long as it is handed out
 * again; a changed frame gets a new array. Entries are keyed by grid size, pitch, style and theme (a change drops the
 * stale entry) and held in an LRU map under `REPEAT_CAP_BYTES` so loops stay bounded in memory. `forgetFrames()` drops
 * every kept frame (the bench's cold mount).
 */
const marked = new WeakSet<Layer[]>()
let generation = 0

/** Hard byte cap across all cached buffers and dot arrays in the repeat cache (4 MB). */
export const REPEAT_CAP_BYTES = 4 * 1024 * 1024
/** Conservative per-`DotInstance` byte estimate for the array cache path. */
const DOT_BYTES = 96

/** Mark `layers` as a frame that repeats while the same array comes back (see above). */
export function stableLayers(layers: Layer[]): Layer[] { marked.add(layers); return layers }
export const isStable = (layers: Layer[]) => marked.has(layers)
/** Wrapped arrays (e.g. `withChrome`) derived from a stable source array, so releasing the source drops them too. */
const aliases = new WeakMap<Layer[], Layer[][]>()
/** Mark `wrapped` as a stable wrapper over `source` so releasing `source` drops `wrapped` from the repeat cache. */
export function wrapStable(source: Layer[], wrapped: Layer[]): Layer[] {
  marked.add(wrapped)
  const list = aliases.get(source)
  if (list) list.push(wrapped); else aliases.set(source, [wrapped])
  return wrapped
}
/** Drop `layers` and any wrappers registered via `wrapStable` from the repeat cache. */
function releaseFrame(layers: Layer[]): void {
  const k = kept.get(layers)
  if (k) dropEntry(layers, k)
  const list = aliases.get(layers)
  if (list) for (const w of list) { const kw = kept.get(w); if (kw) dropEntry(w, kw) }
}
/** Drop every kept frame: the next sample of a marked array starts cold (frame memos rebuild too). */
export function forgetFrames(): void { generation++; kept.clear(); keptBytes = 0 }

/**
 * One card's frame memo: the same marked array while `key` holds (or while `key` is among the last `max` frames of a
 * loop), else `make()` marked. The key must name every input the layers read (data, light, pointer state, the minute);
 * with `max === 1` a card's scratch rasters may be rewritten by `make`, with `max > 1` each cached frame's layers must
 * stay valid if re-sampled after eviction.
 */
export function frameMemo(max = 1): (key: string, make: () => Layer[]) => Layer[] {
  if (max <= 1) {
    let last: Layer[] | undefined, lastKey = '', at = -1
    return (key, make) => {
      if (!last || key !== lastKey || at !== generation) {
        if (last) releaseFrame(last)
        last = stableLayers(make()); lastKey = key; at = generation
      }
      return last
    }
  }
  const ring = new Map<string, Layer[]>()
  let at = -1
  return (key, make) => {
    if (at !== generation) { ring.clear(); at = generation }
    let hit = ring.get(key)
    if (hit) { ring.delete(key); ring.set(key, hit); return hit }
    hit = stableLayers(make())
    if (ring.size >= max) {
      const oldest = ring.keys().next().value!
      releaseFrame(ring.get(oldest)!)
      ring.delete(oldest)
    }
    ring.set(key, hit)
    return hit
  }
}

const sameStyle = (a: DotStyle, b: DotStyle) => {
  if (a === b) return true
  const ka = Object.keys(a) as (keyof DotStyle)[]
  if (ka.length !== Object.keys(b).length) return false
  for (const k of ka) if (a[k] !== b[k]) return false
  return true
}
const sameKey = (k: Kept, grid: GridConfig, style: DotStyle, theme: ThemeTokens) =>
  k.theme === theme && k.grid.cols === grid.cols && k.grid.rows === grid.rows && k.grid.pitch === grid.pitch && sameStyle(k.style, style)
/** A kept buffer frame; a squares frame also keeps its channels and joint table (`ext`). */
interface KeptBuf {
  n: number; x: Float32Array; y: Float32Array; r: Float32Array; opacity: Float32Array; tone: Uint8Array
  ext?: { aspect: Float32Array; join: Uint16Array; form: Uint8Array; joints: JointGeom[] | undefined }
}
interface Kept {
  grid: GridConfig; style: DotStyle; theme: ThemeTokens
  dots?: DotInstance[]; dotsBytes: number
  buf?: KeptBuf; bufBytes: number
}
const kept = new Map<Layer[], Kept>()
let keptBytes = 0

const bufBytesOf = (b: KeptBuf) =>
  b.x.byteLength + b.y.byteLength + b.r.byteLength + b.opacity.byteLength + b.tone.byteLength
  + (b.ext ? b.ext.aspect.byteLength + b.ext.join.byteLength + b.ext.form.byteLength + (b.ext.joints ? b.ext.joints.length * 48 : 0) : 0)
const dropEntry = (layers: Layer[], k: Kept) => { kept.delete(layers); keptBytes -= k.bufBytes + k.dotsBytes }
const evictFor = (need: number) => {
  for (const [key, k] of kept) {
    if (keptBytes + need <= REPEAT_CAP_BYTES) break
    dropEntry(key, k)
  }
}
const touch = (layers: Layer[], k: Kept) => { kept.delete(layers); kept.set(layers, k) }

const keptFor = (layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens): Kept | undefined => {
  if (!marked.has(layers)) return undefined
  const k = kept.get(layers)
  if (!k) return undefined
  if (!sameKey(k, grid, style, theme)) { dropEntry(layers, k); return undefined }
  touch(layers, k)
  return k
}
const prepareStore = (layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, bytes: number, kind: 'dots' | 'buf'): Kept | undefined => {
  const prev = kept.get(layers)
  let k = prev && sameKey(prev, grid, style, theme) ? prev : undefined
  if (prev && !k) dropEntry(layers, prev)
  if (bytes > REPEAT_CAP_BYTES) {
    if (k) {
      if (kind === 'buf') { keptBytes -= k.bufBytes; k.buf = undefined; k.bufBytes = 0 }
      else { keptBytes -= k.dotsBytes; k.dots = undefined; k.dotsBytes = 0 }
      if (!k.buf && !k.dots) kept.delete(layers)
    }
    return undefined
  }
  const old = k ? (kind === 'buf' ? k.bufBytes : k.dotsBytes) : 0
  // detach `k` while evicting other entries so it cannot evict itself
  if (k) kept.delete(layers)
  const delta = bytes - old
  if (delta > 0 && keptBytes + delta > REPEAT_CAP_BYTES) evictFor(delta)
  // if the other payload on `k` itself kept us over cap, drop it
  if (k && keptBytes + delta > REPEAT_CAP_BYTES) {
    if (kind === 'buf') { keptBytes -= k.dotsBytes; k.dots = undefined; k.dotsBytes = 0 }
    else { keptBytes -= k.bufBytes; k.buf = undefined; k.bufBytes = 0 }
  }
  k ??= { grid: { ...grid }, style: { ...style }, theme, dotsBytes: 0, bufBytes: 0 }
  keptBytes += delta
  kept.set(layers, k)
  return k
}

/** Current repeat-cache occupancy (entries, bytes, cap) for verification checks. */
export const repeatCacheStats = () => ({ entries: kept.size, bytes: keptBytes, cap: REPEAT_CAP_BYTES })

/** The kept `DotInstance[]` of a marked frame (a fresh array over the same dots), or undefined. */
export function repeatDots(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens): DotInstance[] | undefined {
  return keptFor(layers, grid, style, theme)?.dots?.slice()
}
export function keepDots(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, dots: DotInstance[]): void {
  if (!marked.has(layers)) return
  const bytes = dots.length * DOT_BYTES
  const k = prepareStore(layers, grid, style, theme, bytes, 'dots')
  if (!k) return
  k.dots = dots.slice(); k.dotsBytes = bytes
}

/**
 * Copy a marked frame's kept buffer into `buf` (grown to fit) and say so; false when there is none. `buf`'s squares
 * channels arrive reset to plain (`sampleLayersInto`); a squares frame writes its own back, with its joint table
 * (#340: `sq-hat` holds its floor for 3 s of every 12).
 */
export function repeatInto(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, buf: DotBuffer): boolean {
  const k = keptFor(layers, grid, style, theme)?.buf
  if (!k) return false
  reserve(buf, k.n)
  if (k.ext) {
    // a buffer without squares channels gets a plain store first (the squares hooks are installed: they kept this frame)
    if (!buf.join) samplerExt.grow?.(buf, 0)
    if (!buf.join) return false
    buf.aspect!.set(k.ext.aspect); buf.join.set(k.ext.join); buf.form!.set(k.ext.form); buf.joints = k.ext.joints
  }
  buf.x.set(k.x); buf.y.set(k.y); buf.r.set(k.r); buf.opacity.set(k.opacity); buf.tone.set(k.tone); buf.n = k.n
  return true
}
export function keepInto(layers: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, buf: DotBuffer): void {
  if (!marked.has(layers)) return
  const n = buf.n
  const next: KeptBuf = {
    n, x: buf.x.slice(0, n), y: buf.y.slice(0, n), r: buf.r.slice(0, n), opacity: buf.opacity.slice(0, n), tone: buf.tone.slice(0, n),
    ...(buf.join ? { ext: { aspect: buf.aspect!.slice(0, n), join: buf.join.slice(0, n), form: buf.form!.slice(0, n), joints: buf.joints?.slice() } } : {}),
  }
  const bytes = bufBytesOf(next)
  const k = prepareStore(layers, grid, style, theme, bytes, 'buf')
  if (!k) return
  k.buf = next; k.bufBytes = bytes
}
