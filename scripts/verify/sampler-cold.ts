/**
 * The sampler's first run on a page (#794). A card's first frame runs the sampler's loops before the engine has
 * optimized them, so what those loops call per cell and which object shapes pass through them cost most there:
 * - Every DotBuffer has one shape from birth (`dotBufferOver` sets each field), so the shape a fresh, pooled, sampled,
 *   banded or squares buffer ends with is the same, and `pushDot` sees one shape on a card's first frame.
 * - The composite takes a field's value through `safe` only when it is above 1 (a number in (0, 1] is its own value,
 *   anything else is skipped): the value it keeps must be `safe`'s for every input, numbers or not.
 * - The band loops quantize with `levelsOf` (no call per cell): the value must be `shown`'s, bit for bit.
 * - A lattice pass works out its geometry once when it begins: banded one row at a time, cards with several lattice
 *   groups, sites and joins draw the dots one go draws.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/sampler-cold.ts`.
 */
import { pathToFileURL } from 'node:url'
import { acquireDotBuffer, createDotBuffer, dotBufferOver, releaseDotBuffer, type DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { levelsOf, safe, shown } from '../../src/engine/sampler/cells'
import { composite, scratch } from '../../src/engine/sampler/composite'
import { sampleLayersInto, sampleLayersSteps } from '../../src/engine/sampler/gridSampler'
import { forgetFrames } from '../../src/engine/sampler/repeat'
import { installSquares } from '../../src/engine/squares'
import { dot480 } from '../../src/engine/theme/tokens'
import type { DotStyle, Field, Layer } from '../../src/engine/types'
import { widgetById, withChrome } from '../../src/widgets'
import { checker, type Assert } from '../lib/check'

const keys = (b: DotBuffer) => Object.keys(b).join(',')
const sameBuf = (a: DotBuffer, b: DotBuffer) => {
  if (a.n !== b.n || a.baseStart !== b.baseStart || !!a.join !== !!b.join) return false
  for (let i = 0; i < a.n; i++) {
    if (!Object.is(a.x[i], b.x[i]) || !Object.is(a.y[i], b.y[i]) || !Object.is(a.r[i], b.r[i]) || !Object.is(a.opacity[i], b.opacity[i]) || a.tone[i] !== b.tone[i]) return false
    if (a.join && (a.join[i] !== b.join![i] || a.form![i] !== b.form![i] || !Object.is(a.aspect![i], b.aspect![i]))) return false
  }
  return true
}
const layersOf = (id: string, t: number) => {
  const p = widgetById(id)
  if (!p) throw new Error(`no card ${id}`)
  return { p, layers: withChrome(p)({ t, data: { ...p.defaults }, pure: true }) }
}

export async function samplerColdChecks(assert: Assert) {
  installSquares()
  // one shape: a fresh buffer, a pooled one, one sampled whole, one sampled in bands, one a worker reply wraps, one with squares channels
  {
    const { p, layers } = layersOf('sq-stack', 3), grid = { ...p.grid, pitch: p.grid.pitch ?? dot480.gridPx }
    const fresh = createDotBuffer(64), shapes: [string, DotBuffer][] = [['fresh', fresh]]
    const whole = sampleLayersInto(layers, grid, p.style, dot480, createDotBuffer(64)); shapes.push(['sampled', whole])
    const banded = createDotBuffer(64), step = sampleLayersSteps(layers, grid, p.style, dot480, banded)
    while (step(3)) { /* three rows a step */ }
    shapes.push(['banded', banded])
    releaseDotBuffer(createDotBuffer(32)); shapes.push(['pooled', acquireDotBuffer(16)])
    const reply = dotBufferOver(whole.capacity, whole.bytes.slice(0), ['#fff'], whole.ext ? whole.ext.slice(0) : new ArrayBuffer(7 * whole.capacity)); shapes.push(['worker reply with squares channels', reply])
    const want = keys(fresh), off = shapes.filter(([, b]) => keys(b) !== want).map(([name, b]) => `${name}: ${keys(b)}`)
    assert('sampler cold: every DotBuffer (fresh, pooled, sampled, banded, a worker reply, with squares channels) has one shape',
      !off.length && !!whole.join, off.join('; ') || `${want.split(',').length} fields, squares channels ${!!whole.join}`)
  }
  // the composite's clamp: what a field returns, kept as `safe` keeps it (a field's raster on its grid, and a plain call)
  {
    const odd: unknown[] = [NaN, Infinity, -Infinity, -0, 0, -.5, 1e-12, .25, .5, 1, 1 + 1e-12, 1.5, 1e300, '0.5', '2', null, undefined, true, false, {}, [], [.5], 1n, new Number(.5)]
    const bad: string[] = []
    scratch.enter()
    try {
      for (const x of odd) {
        const want = safe(x as number), f = (() => x) as unknown as Field
        const plain = composite([{ field: f }], { cols: 2, rows: 1 }).best[0]
        const data = [x, x] as unknown as ArrayLike<number>, raster = Object.assign(() => 0, { cells: { data, cols: 2, rows: 1 } }) as Field
        const cells = composite([{ field: raster }], { cols: 2, rows: 1 }).best[0]
        if (!Object.is(plain, Math.fround(want)) || !Object.is(cells, Math.fround(want))) bad.push(`${String(x)}: plain ${plain} cells ${cells}, want ${want}`)
      }
    } finally { scratch.leave() }
    assert("sampler cold: the composite keeps a field's value as safe() would, for numbers out of range, NaN, Infinity and non-numbers",
      !bad.length, bad.join('; ') || `${odd.length} values`)
  }
  // `levelsOf` against `shown`, bit for bit, every step count a style may carry, on composite values (finite, in [0, 1])
  {
    const steps = [undefined, 0, 1, 1.5, 2, 2.5, 3, 4, 5, 8, 17, 256, Infinity, NaN, -3], bad: string[] = []
    for (const s of steps) {
      const style = { quantizeSteps: s } as DotStyle, q = levelsOf(style)
      for (let i = 0; i <= 4096; i++) {
        const v = Math.fround(i / 4096), mine = q ? Math.round(v * q) / q : v
        if (!Object.is(mine, shown(v, style))) { bad.push(`steps ${s} at ${v}`); break }
      }
    }
    assert('sampler cold: the band loops quantize as shown() does, for every step count', !bad.length, bad.join('; ') || `${steps.length} step counts`)
  }
  // a lattice pass's geometry is worked out once per pass: one row a step draws what one go draws, on cards with several
  // lattice groups (text captions, a lattice game), sites, joins and a field raster
  {
    const cards: [string, number][] = [['sq-stack', 3], ['home-clock', 0], ['fr-flame', 3], ['level-03', 0], ['pond-koi', 2], ['light-torch', 3], ['sq-truchet', 1]]
    const bad: string[] = []
    let groups = 0
    for (const [id, t] of cards) {
      if (!widgetById(id)) continue
      const { p, layers } = layersOf(id, t), grid = { ...p.grid, pitch: p.grid.pitch ?? dot480.gridPx }
      groups += new Set(layers.filter(l => l.lattice && l.lattice !== 1 || l.origin).map(l => JSON.stringify([l.lattice, l.origin, l.sizeAxis]))).size
      forgetFrames()
      const one = sampleLayersInto(layers as Layer[], grid, p.style, dot480, createDotBuffer(64))
      const banded = createDotBuffer(64), step = sampleLayersSteps(layers as Layer[], grid, p.style, dot480, banded)
      while (step(1)) { /* one row a step */ }
      if (!sameBuf(one, banded)) bad.push(`${id}: ${one.n} dots in one go, ${banded.n} in bands`)
    }
    assert('sampler cold: a lattice pass banded one row a step draws what one go draws (its geometry worked out once a pass)',
      !bad.length && groups >= 6, bad.join('; ') || `${cards.length} cards, ${groups} lattice groups`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker('sampler-cold')
  await samplerColdChecks(assert)
  done('sampler cold checks pass')
}
