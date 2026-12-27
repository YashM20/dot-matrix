/**
 * KOI BENEATH THE MAPLE (#715) for `pnpm verify`: the two MAPLE cards on the pond board copy the reference picture.
 *
 *   pnpm exec tsx scripts/verify/pond-maple.ts
 *
 * Each card is sampled at rest (t = 0) the way the site draws it (`withChrome`, dot480), and every dot is mapped back
 * to its picture pixel (one card cell each, from column 7, row 12). The full colour card must draw each pixel in the
 * reference's own ink; the grey card must give each pixel the tone and dot size its ink earns (`greyOf`: the ladder,
 * the koi's red and the maple in the accent). Both report the share of matching pixels and fail under BAR. The koi at
 * rest and their shadows are worked out here from the data alone, not by the card's painter.
 *
 * It also checks that the scenery never moves (a later frame differs from the reference only on the water), that
 * reduced motion holds the reference, and that a card's own inks (`Layer.inks`) come out the same through the buffer
 * path and in another theme.
 */
import { sampleLayers, sampleLayersInto, toneColor } from '../../src/engine/sampler/gridSampler'
import { toDots } from '../../src/engine/buffer/dotBuffer'
import { deerflowMosaic } from '../../src/engine/theme/tokens'
import type { DotInstance, ThemeTokens } from '../../src/engine/types'
import { withChrome, type WidgetPreset } from '../../src/widgets/types'
import { H, INKS, KOI, W, WATER } from '../../src/widgets/boards/pond/maple-art'
import { getMapleAt, getRef, poseOf } from '../../src/widgets/boards/pond/maple-scene'
import { ORIGIN, greyOf, pondMaple, pondMapleMono } from '../../src/widgets/boards/pond/maple'
import { freezeWallClock } from '../lib/freeze'
import { pitchOf, theme, visible } from '../lib/stats'
import { checker, type Assert } from '../lib/check'

/** The share of picture pixels that must match at rest. Both cards reach 1 (every pixel); the bar leaves room for nothing much. */
const BAR = .999

const frame = (p: WidgetPreset, t: number, extra: object = {}, th: ThemeTokens = theme) =>
  sampleLayers(withChrome(p)({ t, data: { ...p.defaults }, ...extra }), p.grid, p.style, th)
/** The dot drawn on each picture pixel (undefined: none). */
function byPixel(p: WidgetPreset, dots: DotInstance[]): (DotInstance | undefined)[] {
  const pitch = pitchOf(p), out: (DotInstance | undefined)[] = new Array(W * H)
  for (const d of dots) {
    if (!visible(d)) continue
    const x = Math.round(d.x / pitch - .5) - ORIGIN[0], y = Math.round(d.y / pitch - .5) - ORIGIN[1]
    if (x >= 0 && y >= 0 && x < W && y < H) out[y * W + x] = d
  }
  return out
}
/** What each pixel shows at rest, from the data: 1 a koi, 2 a koi's shadow (on the water, not under a fish), 0 the floor. */
function restWhat(): Uint8Array {
  const what = new Uint8Array(W * H), wet = new Uint8Array(W * H)
  for (const [y, a, b] of WATER) wet.fill(1, y * W + a, y * W + b + 1)
  for (const k of KOI) for (const [y, a, b] of k.cells) what.fill(1, y * W + a, y * W + b + 1)
  for (const k of KOI) for (const [y, a, b] of k.cells) for (let x = a; x <= b; x++) {
    const qx = x + k.shadow[0], qy = y + k.shadow[1], q = qy * W + qx
    if (qx >= 0 && qy >= 0 && qx < W && qy < H && wet[q] && !what[q]) what[q] = 2
  }
  return what
}
const lightness = (hex: string) => {
  const n = parseInt(hex.slice(1), 16), lin = (c: number) => { c /= 255; return c > .04045 ? ((c + .055) / 1.055) ** 2.4 : c / 12.92 }
  return 116 * Math.cbrt(.2126 * lin(n >> 16) + .7152 * lin((n >> 8) & 255) + .0722 * lin(n & 255)) - 16
}
const share = (n: number) => `${(100 * n / (W * H)).toFixed(2)}%`

export function pondMapleChecks(assert: Assert) {
  freezeWallClock()
  const REF = getRef(), MAPLE_AT = getMapleAt()
  // the full colour card: every pixel in its reference ink
  const colour = byPixel(pondMaple, frame(pondMaple, 0))
  let inked = 0
  for (let i = 0; i < W * H; i++) if (colour[i]?.color === INKS[REF[i]]) inked++
  assert(`pond-maple at rest: ${share(inked)} of the ${W} × ${H} picture pixels in the reference's ink (bar ${BAR * 100}%)`, inked / (W * H) >= BAR)

  // the grey card: every pixel the tone and size its ink earns
  const grey = byPixel(pondMapleMono, frame(pondMapleMono, 0)), what = restWhat()
  let ranked = 0
  const off: string[] = []
  for (let i = 0; i < W * H; i++) {
    const [tone, value] = greyOf(REF[i], what[i], MAPLE_AT[i]), d = grey[i]
    if (d && d.color === toneColor(tone, value, theme) && Math.abs(d.opacity - value) < 1e-6) ranked++
    else if (off.length < 4) off.push(`(${i % W}, ${Math.floor(i / W)}) wants ${tone} ${value}, has ${d ? `${d.color} ${d.opacity}` : 'none'}`)
  }
  assert(`pond-maple-mono at rest: ${share(ranked)} of the picture pixels on their tone rank (bar ${BAR * 100}%)`, ranked / (W * H) >= BAR, off.join('; '))
  // the ladder keeps the picture's order: the reference gets lighter, rung by rung
  const rungs = new Map<string, number[]>()
  for (let i = 0; i < W * H; i++) {
    if (what[i] || MAPLE_AT[i]) continue
    const [tone, value] = greyOf(REF[i], 0, 0), k = `${tone} ${value}`
    rungs.set(k, [...(rungs.get(k) ?? [0, 0]).map((x, j) => x + (j ? 1 : lightness(INKS[REF[i]])))])
  }
  const means = [...rungs].map(([k, [sum, n]]) => [k, sum / n] as const)
  const order = ['faint 0.5', 'faint 0.75', 'faint 1', 'mid 0.75', 'mid 1', 'idle 1', 'value 0.75', 'value 1'].filter(k => rungs.has(k)).map(k => means.find(m => m[0] === k)![1])
  assert('pond-maple-mono: the reference gets lighter from rung to rung of the grey ladder', order.every((m, i) => !i || m > order[i - 1]), order.map(m => m.toFixed(0)).join(' < '))

  // the scenery stays put: later frames differ from the reference only on the water, and the koi have moved
  const wet = new Uint8Array(W * H)
  for (const [y, a, b] of WATER) wet.fill(1, y * W + a, y * W + b + 1)
  for (const t of [1.3, 20, 47]) {
    const later = byPixel(pondMaple, frame(pondMaple, t))
    let moved = 0, dry = 0
    for (let i = 0; i < W * H; i++) if (later[i]?.color !== INKS[REF[i]]) { moved++; if (!wet[i]) dry++ }
    assert(`pond-maple t ${t}: the koi have moved (${moved} pixels) and nothing off the water changed`, moved > 50 && dry === 0, `${dry} pixels off the water`)
  }
  // the big koi stays whole over the rocks' reflections (the water once ended on a slanted line below them, which cut it)
  const cut: string[] = []
  for (let t = 4; t <= 20; t++) {
    const [ox, oy] = poseOf(0, t)
    let gone = 0
    for (const [y, a, b] of KOI[0].cells) for (let x = a; x <= b; x++) if (!wet[(y + oy) * W + x + ox]) gone++
    if (gone) cut.push(`t ${t}: ${gone}`)
  }
  assert('pond-maple: the big koi is not cut before it reaches the rocks (4 to 20 s)', !cut.length, cut.length ? `pixels missing at ${cut.join(', ')}` : '17 poses')
  // reduced motion holds the reference
  for (const p of [pondMaple, pondMapleMono]) {
    const still = frame(p, 33, { reducedMotion: true }), rest = frame(p, 0)
    const key = (ds: DotInstance[]) => ds.map(d => `${d.x},${d.y},${d.r},${d.opacity},${d.color}`).join('|')
    assert(`${p.id}: reduced motion draws the reference`, key(still) === key(rest))
  }
  // a card's own inks: the same colours through the buffer path, and in another theme
  const layers = withChrome(pondMaple)({ t: 0, data: {} }), viaDots = sampleLayers(layers, pondMaple.grid, pondMaple.style, theme)
  const viaBuf = toDots(sampleLayersInto(layers, pondMaple.grid, pondMaple.style, theme))
  assert('Layer.inks: the buffer path draws the same colours as the dot path', viaBuf.length === viaDots.length && viaBuf.every((d, i) => d.color === viaDots[i].color))
  const other = byPixel(pondMaple, frame(pondMaple, 0, {}, deerflowMosaic))
  assert('Layer.inks: another theme draws the picture in the same inks', other.every((d, i) => d?.color === colour[i]?.color))
}

if (/verify[\\/]pond-maple\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('pond maple')
  pondMapleChecks(assert)
  done('pond maple checks passed')
}
