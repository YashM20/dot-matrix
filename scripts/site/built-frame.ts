/**
 * A card page's first frame in its HTML (#794, the `builtframe` flag, off by default; the format is
 * src/site/builtFrame.ts). `scripts/site/seo.ts` puts it into each card page whose card draws live frames, when the
 * flag is on at build time (`VITE_FLAG_BUILTFRAME=on`): a page built without it carries nothing, whatever a browser's
 * saved flags say.
 *
 * A card gets one only when its frame at t = 0 is the frame every visitor's first live frame samples:
 * - it draws live frames (`animated`), from its own layers: no camera, no narrow phone form (the page would sample a
 *   grid the build didn't), no squares channels or joints (the format has no room for them), no GPU passes;
 * - the frame is the same under two wall clocks, two `Math.random` streams, both themes (dark, PAPER) and on a second
 *   call: a clock card, a card that rolls dice or one whose first call moves its own state gets none;
 * - none of its data comes from a source its card page subscribes to (src/data/pageSources.ts): the page draws the
 *   card's defaults first and the source's values a moment later, so a built frame would flash the defaults.
 * The key also holds the frame's layer text, so a card showing what the build can't see (a saved best score) draws its
 * own first frame.
 * The frame is sampled in the look the card page draws its card in (`cardPageLook`). The page still checks the grid,
 * style and data it samples for against the frame's key before drawing it, so a look that drifts costs the speed-up,
 * never the pixels.
 */
import { sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { hasGPULayers } from '../../src/engine/renderer/webgl/tag'
import { dot480 } from '../../src/engine/theme/tokens'
import { createDotBuffer, type DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { DotStyle, GridConfig, ThemeTokens } from '../../src/engine/types'
import { PAPER } from '../../src/site/theme/dots'
import { flag } from '../../src/site/flags'
import { pageSources } from '../../src/data/pageSources'
import type { Source } from '../../src/data/source'
import { BUILT_FRAME_ID, encodeFrame, frameKey } from '../../src/site/builtFrame'
import { withChrome } from '../../src/widgets/chrome'
import type { WidgetPreset } from '../../src/widgets/types'

/** The card page's density, in card pitches (src/components/widget/WidgetPage.tsx: `density = pitch × 2`). */
export const PAGE_DENSITY = 2

/**
 * The grid and style a card page samples its card on: twice the card's pitch, its dot sizes scaled to match, as
 * DotWidget's `cardLook` does for a `density`.
 */
export function cardPageLook(p: WidgetPreset): { grid: GridConfig; style: DotStyle } {
  const native = p.grid.pitch ?? dot480.gridPx, pitch = native * PAGE_DENSITY, k = pitch / native
  return { grid: { ...p.grid, pitch }, style: { ...p.style, sizeMin: p.style.sizeMin * k, sizeMax: p.style.sizeMax * k } }
}

/** Two wall clocks a card could tell apart: a winter morning and a summer night. */
const CLOCKS = [new Date(2026, 0, 1, 9, 41).getTime(), new Date(2026, 6, 15, 21, 17, 33).getTime()]

/** Run `fn` with `Date` fixed at `ms` and a seeded `Math.random`, then put both back. */
function pinned<T>(ms: number, seed: number, fn: () => T): T {
  const RealDate = Date, random = Math.random
  class Fixed extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(ms)
      else super(...(args as [string | number | Date]))
    }
    static now() { return ms }
  }
  let s = seed >>> 0
  globalThis.Date = Fixed as DateConstructor
  Math.random = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  try { return fn() } finally { globalThis.Date = RealDate; Math.random = random }
}

const same = (a: DotBuffer, b: DotBuffer) => {
  if (a.n !== b.n) return false
  for (let i = 0; i < a.n; i++) if (!Object.is(a.x[i], b.x[i]) || !Object.is(a.y[i], b.y[i]) || !Object.is(a.r[i], b.r[i]) || !Object.is(a.opacity[i], b.opacity[i]) || a.tone[i] !== b.tone[i]) return false
  return true
}

/** Card `p`'s frame at t = 0 and its key, or why it gets no built frame. `sources`: its board's (`BoardDef.sources`). */
export function builtFrame(p: WidgetPreset, sources?: readonly Source[]): { buf: DotBuffer; key: string } | string {
  if (!p.animated) return 'not live'
  if (p.media) return 'live media'
  if (p.narrow) return 'narrow form'
  const data = { ...(p.defaults ?? {}) }, { grid, style } = cardPageLook(p)
  if (pageSources(sources).some(s => s.keys.some(k => k in data))) return 'live data'
  const sample = (clock: number, seed: number, theme: ThemeTokens) => pinned(clock, seed, () => {
    const layers = withChrome(p)({ t: 0, frame: 0, data: { ...data }, grid })
    return { gpu: hasGPULayers(layers), text: layers.map(l => l.field.text), buf: sampleLayersInto(layers, grid, style, theme, createDotBuffer(grid.cols * grid.rows)) }
  })
  let a, b, c
  try { a = sample(CLOCKS[0], 1, dot480); b = sample(CLOCKS[1], 2, PAPER); c = sample(CLOCKS[0], 1, dot480) } catch { return 'threw' }
  if (a.gpu) return 'GPU passes'
  if (a.buf.ext || a.buf.joints) return 'squares channels'
  if (!a.buf.n) return 'blank'
  if (!same(a.buf, b.buf) || !same(a.buf, c.buf) || JSON.stringify([a.text, b.text, c.text]) !== JSON.stringify([a.text, a.text, a.text])) return 'not the same every time'
  return { buf: a.buf, key: frameKey(grid, grid.pitch!, style, data, a.text) }
}

const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')

/** The `<head>` element carrying card `p`'s first frame, or null (the flag is off at build time, or the card gets none). */
export function builtFrameHead(p: WidgetPreset, sources?: readonly Source[]): string | null {
  if (!flag('builtframe')) return null
  const f = builtFrame(p, sources)
  if (typeof f === 'string') return null
  return `<script type="application/octet-stream" id="${BUILT_FRAME_ID}" data-card="${attr(p.id)}" data-n="${f.buf.n}" data-key="${attr(f.key)}">${encodeFrame(f.buf)}</script>`
}
