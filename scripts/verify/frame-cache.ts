/**
 * Frame cache checks for `pnpm verify` (frame budget, #269): the per-frame work a card keeps between frames gives the
 * values a cold frame gives. Goldens draw each card cold at fixed times, so a cache keyed too loosely would only show
 * in motion; these checks draw the motion.
 */
import { sampleLayers, sampleLayersInto } from '../../src/engine/sampler/gridSampler'
import { forgetFrames, frameMemo, REPEAT_CAP_BYTES, repeatCacheStats, stableLayers } from '../../src/engine/sampler/repeat'
import { createDotBuffer, toDots, type DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { installSquares } from '../../src/engine/squares'
import { forgetRays, renderScene, type Box, type Frame, type Scene } from '../../src/engine/sdf3d/render'
import { lookAt, normalize, type V3 } from '../../src/engine/sdf3d/march'
import { sdSphere } from '../../src/engine/sdf3d/prims'
import type { DotInstance, Tone } from '../../src/engine/types'
import { widgetById, withChrome, type WidgetPreset } from '../../src/widgets'
import { lift, surfaceSky } from '../../src/widgets/boards/levels'
import { plateGeom } from '../../src/widgets/boards/scenes-kit'
import { chainScene } from '../../src/widgets/boards/scenes-rooms'
import { twistParts, twistScene } from '../../src/widgets/boards/scenes-objects'
import { HAT_CARD, hatCells, hatFloor, hatFront } from '../../src/widgets/boards/squaresHat'
import { cardCells } from '../../src/widgets/boards/squaresKit'
import { theme } from '../lib/stats'
import type { Assert } from '../lib/check'

const dotsAt = (p: WidgetPreset, t: number): DotInstance[] => sampleLayers(withChrome(p)({ t, data: { ...p.defaults } }), p.grid, p.style, theme)
const same = (a: DotInstance[], b: DotInstance[]) =>
  a.length === b.length && a.every((d, i) => Object.is(d.x, b[i].x) && Object.is(d.y, b[i].y) && Object.is(d.r, b[i].r) && Object.is(d.opacity, b[i].opacity) && d.color === b[i].color)
/** `same`, plus the squares fields a buffer frame decodes to (join, joint, form, aspect). */
const sameSquares = (a: DotInstance[], b: DotInstance[]) => same(a, b) && a.every((d, i) => {
  const e = b[i]
  return d.join === e.join && JSON.stringify(d.joint) === JSON.stringify(e.joint) && d.shape === e.shape && d.roundness === e.roundness && d.rot === e.rot && d.motif === e.motif && d.aspect === e.aspect
})

/**
 * A ball on a floor. The eye slides along z (its rays and floor hits stay), rises on odd frames (the floor's offset
 * changes, so they must not), and the sun turns near the view axis (the fog colour changes).
 */
const ballScene = (k: number): Scene => {
  const z = k * .37, y = 1 + (k % 2) * .3, a = k * .25
  return {
    sd: (x, yy, w) => sdSphere(x, yy - .5, w - z - 4, .5), box: [-.6, 0, z + 3.4, .6, 1.1, z + 4.6], planes: [[0, 1, 0, 0]],
    cam: lookAt([0, y, z], [0, y, z + 5], 1.8, 24), sun: normalize([Math.sin(a) * .5, .25, Math.cos(a)]) as V3, sunDisc: .995, tmax: 30,
    shadow: { w: .05, maxt: 8 }, occ: .2, fog: { b: .06, base: [.01, .012, .015], sun: [.2, .15, .1], height: [.02, 1] },
  }
}
/** The ball scene with `bound` (a box round the ball): the render skips reads and keeps plane dots' light across frames. */
const boundBall = (k: number): Scene => { const s = ballScene(k), z = k * .37; return { ...s, bound: [[-.501, -.001, z + 3.499, .501, 1.001, z + 4.501]] } }
const unbound = (s: Scene): Scene => ({ ...s, bound: undefined })
/** A point's distance to the nearest box (0 inside one). */
const boxDist = (bs: Box[], x: number, y: number, z: number) => Math.min(...bs.map(b => Math.hypot(Math.max(b[0] - x, 0, x - b[3]), Math.max(b[1] - y, 0, y - b[4]), Math.max(b[2] - z, 0, z - b[5]))))
const sameFrame = (a: Frame, b: Frame) => ['lum', 'mat', 't'].every(k => (a[k as 'lum'] as ArrayLike<number>).length === (b[k as 'lum'] as ArrayLike<number>).length && Array.from(a[k as 'lum']).every((v, i) => Object.is(v, b[k as 'lum'][i])))

export function frameCacheChecks(assert: Assert) {
  // the ray and glow tables themselves, on the raw frame (luma before any dot quantizing)
  {
    const ks = [0, 1, 2, 1, 5, 0, 3]
    const warm = ks.map(k => renderScene(ballScene(k), 32, 24))
    const cold = ks.map(k => { forgetRays(); return renderScene(ballScene(k), 32, 24) })
    const bad = ks.filter((_, i) => !sameFrame(warm[i], cold[i]))
    assert('frame cache: marched frames drawn in a row match cold frames (eye sliding and rising, sun turning)', !bad.length, `frames ${bad.join(', ')}`)
  }
  // `Scene.bound` (#536) is speed only: a scene drawn with it, frame after frame (its lit plane dots kept), matches the
  // same scene drawn cold without it. The ball moves with the eye; CHAIN and TWIST build their bounds per frame
  {
    const ks = [0, 1, 2, 1, 5, 0, 3]
    const warm = ks.map(k => renderScene(boundBall(k), 32, 24))
    const cold = ks.map(k => { forgetRays(); return renderScene(unbound(boundBall(k)), 32, 24) })
    const bad = ks.filter((_, i) => !sameFrame(warm[i], cold[i]))
    assert('frame cache: a bound scene drawn in a row matches it drawn cold without the bound', !bad.length, `frames ${bad.join(', ')}`)
  }
  for (const [id, scene] of [['sc-chain', chainScene], ['sc-twist', twistScene]] as const) {
    const { cols, rows } = plateGeom(2), ts = [0, 1 / 12, .5, 1.3, 2.75, 4.2, 7.9, 1.3, 30.5]
    forgetRays()
    const warm = ts.map(t => renderScene(scene(t, rows), cols, rows))
    const cold = ts.map(t => { forgetRays(); return renderScene(unbound(scene(t, rows)), cols, rows) })
    const bad = ts.filter((_, i) => !sameFrame(warm[i], cold[i]))
    assert(`frame cache: ${id} drawn with its bound in a row matches it drawn cold without`, !bad.length, `t = ${bad.join(', ')}`)
    // the promise itself, where the frames may not look: outside the bound's boxes sd never reads under the distance to them
    let seed = 7, under = ''
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const t of [0, .9, 2.75, 7.9]) {
      const s = scene(t, rows), bs = s.bound!
      for (let i = 0; i < 4000 && !under; i++) {
        const x = rnd() * 4 - 2, y = rnd() * 4.4 - .4, z = rnd() * 3 - 1.5, d = s.sd(x, y, z), m = boxDist(bs, x, y, z)
        if (m > 0 && d < m - 1e-9) under = `t ${t} (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)}): sd ${d} under ${m}`
      }
    }
    assert(`frame cache: ${id} sd never reads under its distance to its bound outside it`, !under, under)
  }
  // scenes: the ray and glow tables (src/engine/sdf3d/render.ts) are kept across frames. POSTS walks (the camera slides
  // along the floor, its rays and plane hits stay), LATHE's sun circles (its glow changes, its rays stay)
  for (const id of ['sc-posts', 'sc-lathe', 'sc-chain', 'sc-twist']) {
    const p = widgetById(id)
    if (!p) { assert(`frame cache: ${id} exists`, false); continue }
    const ts = [0, .5, 1, 1 / 12, 2.75, .5]
    const warm = ts.map(t => dotsAt(p, t))
    const cold = ts.map(t => { forgetRays(); return dotsAt(p, t) })
    const bad = ts.filter((_, i) => !same(warm[i], cold[i]))
    assert(`frame cache: ${id} frames drawn in a row match cold frames`, !bad.length, `t = ${bad.join(', ')}`)
  }
  // squares frames repeat on the buffer path (#340): sq-hat's hold hands back one marked array, and the sampler copies
  // its kept dots with their squares channels and joint table instead of sampling again. Into a fresh buffer, one with
  // channels left by another squares frame, and one a plain card drew last
  {
    installSquares()
    const p = widgetById('sq-hat')!, at = (t: number) => withChrome(p)({ t, data: {} })
    const into = (t: number, buf: DotBuffer) => toDots(sampleLayersInto(at(t), p.grid, p.style, theme, buf))
    // t = 1 to 2 is the hold (the front runs 7 s ahead), t = 0 too
    forgetFrames()
    const cold = into(1, createDotBuffer())
    const repeats = at(1) === at(1.5), stained = createDotBuffer(), plain = createDotBuffer()
    sampleLayersInto(withChrome(widgetById('sq-ammann')!)({ t: .4, data: {} }), p.grid, p.style, theme, stained)
    sampleLayersInto(withChrome(widgetById('cinema-witness') ?? p)({ t: .4, data: {} }), p.grid, p.style, theme, plain)
    const warm = [into(1.5, createDotBuffer()), into(1.75, stained), into(2, plain)]
    // proof that the copy ran: a marked array whose last layer lights the whole card once `lit` is set still draws its first frame
    let lit = 0
    const lie = stableLayers([...at(1), { field: () => lit, tone: 'idle' }]), first = toDots(sampleLayersInto(lie, p.grid, p.style, theme, createDotBuffer()))
    lit = 1
    const copied = toDots(sampleLayersInto(lie, p.grid, p.style, theme, createDotBuffer())).length === first.length
    assert('frame cache: sq-hat hold frames repeat on the buffer path with their squares channels (fresh, squares-stained and plain buffers)',
      repeats && copied && cold.some(d => d.join !== undefined) && warm.every(w => sameSquares(w, cold)), `same array ${repeats}, copied ${copied}; ${warm.map(w => sameSquares(w, cold)).join(', ')}`)
  }
  // #536 parity, where the frames above only sample: HAT's four tone layers give the dots of one layer with a tone per
  // cell, over the whole 12 s loop (the hold too); TWIST's sd, which skips the column where the ring is nearer than its
  // box, reads min(column, ring) exactly at a fixed set of seeded points
  {
    installSquares()
    const p = widgetById('sq-hat')!, { origin, w, h: hh, loop } = HAT_CARD, TONE: Tone[] = ['faint', 'mid', 'idle', 'active']
    // compared on the buffers (every channel the frame writes, and the joint table), which a 145-frame loop can afford
    const a = createDotBuffer(), b = createDotBuffer()
    const CH = ['x', 'y', 'r', 'opacity', 'tone', 'aspect', 'join', 'form'] as const
    const sameBuf = () => a.n === b.n && CH.every(k => {
      const u = a[k], v = b[k]
      if (!u || !v) return !u === !v
      for (let i = 0; i < a.n; i++) if (!Object.is(u[i], v[i])) return false
      return true
    }) && JSON.stringify(a.joints) === JSON.stringify(b.joints)
    const bad: string[] = []
    for (let i = 0; i <= loop * 12; i++) {
      const t = i / 12, ls = p.layers({ t, data: {} }), h = hatCells(hatFront(t, hatFloor().reach))
      const one = cardCells(origin, w, hh, (c, r) => h.value[r * w + c], { toneOf: (c, r) => TONE[h.tone[r * w + c]], group: (c, r) => h.group[r * w + c], join: { accent: true } })
      sampleLayersInto([...ls], p.grid, p.style, theme, a)
      sampleLayersInto([ls[0], one, ...ls.slice(5)], p.grid, p.style, theme, b)
      if (ls.filter(l => l.field.cells).length !== 4 || !ls.slice(1, 5).every(l => l.field.cells) || !a.join || !sameBuf()) bad.push(`t ${t.toFixed(3)}`)
    }
    assert('frame cache: sq-hat four tone layers match one layer with a tone per cell, every frame of the loop', !bad.length, bad.slice(0, 5).join(', '))
    let seed = 11, off = ''
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
    for (const t of [0, .9, 2.75, 7.9, 30.5]) {
      const { sd } = twistScene(t, plateGeom(2).rows), { column, ring } = twistParts(t)
      // half the points round the column and ring, half anywhere the eye sees
      for (let i = 0; i < 4000 && !off; i++) {
        const near = i % 2 === 0, x = (rnd() * 2 - 1) * (near ? .8 : 2), y = near ? rnd() * 2.2 - .05 : rnd() * 4.4 - .4, z = (rnd() * 2 - 1) * (near ? .8 : 1.5)
        const d = sd(x, y, z), e = Math.min(column(x, y, z), ring(x, y, z))
        if (!Object.is(d, e)) off = `t ${t} (${x.toFixed(3)}, ${y.toFixed(3)}, ${z.toFixed(3)}): sd ${d}, min ${e}`
      }
    }
    assert('frame cache: sc-twist sd reads min(column, ring) at seeded points', !off, off)
  }
  // lv-surface: the sky kept per (far, mid) shift is surfaceSky cell for cell
  {
    const p = widgetById('lv-surface')!, N = p.grid.cols - 1
    const bad: string[] = []
    for (const t of [0, .4, 3.3, 61.7]) {
      // layer 1 is the backdrop (stars, backdrop, ground, runner, label, score)
      const field = p.layers({ t, data: {} })[1].field, far = Math.floor(t * 2), mid = Math.floor(t * 6)
      for (let y = 0; y <= N; y++) for (let x = 0; x <= N; x++) if (!Object.is(field(x / N, y / N), lift(surfaceSky(x, y, far, mid)))) bad.push(`t ${t} (${x}, ${y})`)
    }
    assert('frame cache: lv-surface sky table matches surfaceSky', !bad.length, bad.slice(0, 5).join(', '))
  }
  // #746: short looping cards hit the repeat cache on their second lap (including through withChrome), drop on size /
  // pitch / style / theme / settings changes, release displaced frameMemo entries, and stay under REPEAT_CAP_BYTES
  {
    forgetFrames()
    const wf = widgetById('pond-waterfall')!, at = withChrome(wf), buf = createDotBuffer()
    const cold: DotInstance[][] = [], lap1Arrays: ReturnType<typeof at>[] = [], lap2Arrays: ReturnType<typeof at>[] = []
    for (let i = 0; i < 8; i++) {
      const ls = at({ t: i / 10, data: {} })
      lap1Arrays.push(ls)
      cold.push(toDots(sampleLayersInto(ls, wf.grid, wf.style, theme, buf)))
    }
    const afterLap1 = repeatCacheStats()
    const warm: DotInstance[][] = []
    for (let i = 0; i < 8; i++) {
      const ls = at({ t: (i + 8) / 10, data: {} })
      lap2Arrays.push(ls)
      warm.push(toDots(sampleLayersInto(ls, wf.grid, wf.style, theme, buf)))
    }
    const sameArrays = lap1Arrays.every((ls, i) => ls === lap2Arrays[i])
    const samePixels = warm.every((w, i) => same(w, cold[i]))

    // spy 4-frame loop through withChrome: lap 1 evaluates each frame once, lap 2 evaluates zero fields,
    // and changing size, pitch, style, theme or card settings drops the cached entry and re-samples
    forgetFrames()
    let evals = 0
    const spyMemo = frameMemo(4)
    const spyPreset: WidgetPreset = {
      id: 'spy-loop', name: 'Spy Loop', group: 'composite', chrome: 'dots', grid: { cols: 16, rows: 16, pitch: 4 },
      style: { shape: 'circle', sizeMin: .2, sizeMax: 1, quantizeSteps: 4 },
      layers: ctx => {
        const f = Math.floor(ctx.t) % 4, gain = ctx.data.gain ?? 1
        return spyMemo(`${f}:${gain}`, () => [{ field: (u, v) => { evals++; return ((u + v + f * .1) % 1) * gain }, tone: 'idle' }])
      },
    }
    const spyLayers = withChrome(spyPreset), spyBuf = createDotBuffer()
    for (let i = 0; i < 4; i++) sampleLayersInto(spyLayers({ t: i, data: { gain: 1 } }), spyPreset.grid, spyPreset.style, theme, spyBuf)
    const afterSpyLap1 = evals
    for (let i = 0; i < 4; i++) sampleLayersInto(spyLayers({ t: i + 4, data: { gain: 1 } }), spyPreset.grid, spyPreset.style, theme, spyBuf)
    const lap2Missed = evals - afterSpyLap1
    const keys: [string, () => void][] = [
      ['size', () => sampleLayersInto(spyLayers({ t: 0, data: { gain: 1 } }), { cols: 12, rows: 16, pitch: 4 }, spyPreset.style, theme, spyBuf)],
      ['pitch', () => sampleLayersInto(spyLayers({ t: 0, data: { gain: 1 } }), { cols: 16, rows: 16, pitch: 5 }, spyPreset.style, theme, spyBuf)],
      ['style', () => sampleLayersInto(spyLayers({ t: 0, data: { gain: 1 } }), spyPreset.grid, { ...spyPreset.style, sizeMax: 2 }, theme, spyBuf)],
      ['theme', () => sampleLayersInto(spyLayers({ t: 0, data: { gain: 1 } }), spyPreset.grid, spyPreset.style, { ...theme, dotIdle: '#abcdef' }, spyBuf)],
      ['settings', () => sampleLayersInto(spyLayers({ t: 0, data: { gain: .5 } }), spyPreset.grid, spyPreset.style, theme, spyBuf)],
    ]
    const stale: string[] = []
    for (const [label, run] of keys) { const before = evals; run(); if (evals === before) stale.push(label) }

    // single-frame memo through withChrome releases its displaced entry immediately (e.g. pond-maple next to pond-waterfall)
    forgetFrames()
    const singleMemo = frameMemo()
    const singlePreset: WidgetPreset = {
      id: 'spy-single', name: 'Spy Single', group: 'composite', chrome: 'dots', grid: { cols: 16, rows: 16, pitch: 4 },
      style: spyPreset.style,
      layers: ctx => singleMemo(String(ctx.t), () => [{ field: () => 1, tone: 'idle' }]),
    }
    const singleLayers = withChrome(singlePreset)
    for (let i = 0; i < 6; i++) sampleLayersInto(singleLayers({ t: i, data: {} }), singlePreset.grid, singlePreset.style, theme, spyBuf)
    const singleEntries = repeatCacheStats().entries

    // hard byte cap and LRU eviction hold across many large stable frames
    forgetFrames()
    const bigGrid = { cols: 144, rows: 144, pitch: 2 }, bigStyle = { shape: 'circle' as const, sizeMin: .2, sizeMax: 1, quantizeSteps: 4 }
    const bigBuf = createDotBuffer(bigGrid.cols * bigGrid.rows)
    let peakBytes = 0, firstCalls = 0
    const firstFrame = stableLayers([{ field: () => { firstCalls++; return 1 }, tone: 'idle' }])
    sampleLayersInto(firstFrame, bigGrid, bigStyle, theme, bigBuf)
    const afterFirst = firstCalls
    for (let i = 0; i < 20; i++) {
      const ls = stableLayers([{ field: () => 1, tone: 'idle' }])
      sampleLayersInto(ls, bigGrid, bigStyle, theme, bigBuf)
      peakBytes = Math.max(peakBytes, repeatCacheStats().bytes)
    }
    // frame 0 was evicted by LRU: sampling it again re-evaluates its field
    sampleLayersInto(firstFrame, bigGrid, bigStyle, theme, bigBuf)
    const evicted = firstCalls > afterFirst
    const capStats = repeatCacheStats()
    forgetFrames()
    assert('#746 repeat cache: short loops hit on lap 2, drop on key changes, release single-frame memos, and hold under the byte cap',
      sameArrays && samePixels && afterLap1.entries === 8 && afterLap1.bytes > 0 && afterLap1.bytes <= REPEAT_CAP_BYTES
      && afterSpyLap1 > 0 && lap2Missed === 0 && stale.length === 0 && singleEntries === 1
      && peakBytes > 0 && peakBytes <= REPEAT_CAP_BYTES && capStats.bytes <= REPEAT_CAP_BYTES && evicted,
      `wf=${sameArrays}/${samePixels} lap1=${afterLap1.entries}@${afterLap1.bytes}B spyMiss=${lap2Missed} stale=[${stale.join(',')}] single=${singleEntries} peak=${peakBytes}/${REPEAT_CAP_BYTES} evicted=${evicted}`)
  }
}
