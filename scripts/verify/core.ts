/**
 * Core acceptance checks for `pnpm verify` (scripts/verify.ts): quantize, sampler, squircle geometry, text, waveform,
 * halftone polarity, spiral and ring, Poisson-disc, every preset rendering, lattice layers, P0 hardening, the
 * determinism lint, motion primitives, layer bounds and multi-tone layers.
 */
import { quantize } from '../../src/engine/sampler/quantize'
import { cellU, colorFor, sampleField, sampleLayers } from '../../src/engine/sampler/gridSampler'
import { squircleExponent, squircleRadius45 } from '../../src/engine/renderer/shapePath'
import { poissonDiscPoints, scatterField } from '../../src/engine/fields/scatterField'
import { amplitudeField, ecgAmplitudes, sumOfSinesAmplitudes, traceField } from '../../src/engine/fields/waveformField'
import { bayerDither, imageToLuminanceField } from '../../src/engine/fields/haltoneField'
import { spiralField } from '../../src/engine/fields/warpedField'
import { ringField } from '../../src/engine/fields/polarField'
import { bitmapFont, glyph, scale2x, textWidth } from '../../src/engine/fields/bitmapFont'
import { rasterizePath } from '../../src/engine/fields/svgPath'
import { iconPaths } from '../../src/engine/fields/iconSDF'
import { combine, hRule, ringCells, textAt, toCell } from '../../src/engine/layout'
import { dot480 } from '../../src/engine/theme/tokens'
import { widgetPresets, withChrome } from '../../src/widgets'
import { hash01, hash32 } from '../../src/engine/math'
import { createMasterClock, quantizeTime } from '../../src/engine/clock'
import { renderSVG } from '../../src/engine/renderer/svgRenderer'
import { bounded } from '../../src/engine/layout'
import { catmullRomField } from '../../src/engine/fields/splineField'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import type { Field } from '../../src/engine/types'
import { masks, ditherEdge, revealDots, transitionDots, criticalSpring, underdampedSpring, DataSprings, decodeText, splitFlapText, splitFlapCells, cubicBezier, ease } from '../../src/engine/motion'
import { toneRamp, TILE } from '../../src/widgets'
import type { Layer, Tone } from '../../src/engine/types'
import type { Assert } from '../lib/check'

const close = (a: number, b: number, eps = 1e-3) => Math.abs(a - b) < eps

export function coreChecks(assert: Assert) {
  // 1) quantize
  assert('quantize steps<2 returns bounded', quantize(0.33, 1) === 0.33)
  assert('quantize 5-step ladder', quantize(0.5, 5) === 0.5 && quantize(0.24, 5) === 0.25 && quantize(0.76, 5) === 0.75)
  assert('quantize clips', quantize(-1, 5) === 0 && quantize(2, 5) === 1)

  // 2) sampler
  {
    const grid = { cols: 10, rows: 5, pitch: 4 }, style = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1 }
    const dots = sampleField((u, v) => (u > .95 && v > .95 ? 1 : 0), grid, style, dot480)
    assert('sampler visits every cell', dots.length === 50)
    assert('sampler u=1 reaches the last column', dots[49].r === 1 && dots[48].r === 0)
    assert('sampler guards NaN fields', sampleField(() => NaN, grid, style, dot480).every(d => d.r === 0))
    assert('cellU round-trips through toCell', [0, 3, 9].every(c => toCell(cellU(c, 10), 10) === c))
    const layered = sampleLayers([{ field: () => 1, tone: 'faint' }, { field: (u) => (u > .5 ? 1 : 0), tone: 'active' }], grid, style, dot480)
    assert('later layer wins ties and sets colour', layered[9].color === dot480.dotActive && layered[0].color === dot480.dotFaint)
    assert('colorFor bands', colorFor(.2, dot480) === dot480.dotFaint && colorFor(.5, dot480) === dot480.dotMid && colorFor(.9, dot480) === dot480.dotIdle)
  }

  // 3) squircle geometry — roundness 0 is a circle, higher is squarer, never narrower than a circle
  {
    const r0 = squircleRadius45(0), r26 = squircleRadius45(0.26), r1 = squircleRadius45(1)
    assert('roundness 0 → circle (45° radius = 1)', close(r0, 1, 0.01), r0.toFixed(3))
    assert('roundness 0.26 → n≈4 squircle (45° radius ≈ 1.19)', close(squircleExponent(0.26), 4, 0.05) && close(r26, 2 ** -0.25 * Math.SQRT2, 0.02), r26.toFixed(3))
    assert('roundness 1 → near-square (45° radius > 1.3)', r1 > 1.3, r1.toFixed(3))
    assert('roundness is monotonic', [0, .1, .2, .3, .5, .7, 1].map(squircleRadius45).every((v, i, a) => i === 0 || v >= a[i - 1] - 1e-9))
  }

  // 4) text — integer alignment, glyph coverage
  {
    const grid = { cols: 40, rows: 10 }
    const field = textAt(grid, 'A', 2, 1)
    const dots = sampleField(field, grid, { shape: 'circle', sizeMin: 0, sizeMax: 1 }, dot480)
    const on = dots.filter(d => d.r > 0).map(d => [Math.round((d.x - 2) / 4), Math.round((d.y - 2) / 4)])
    const expected = bitmapFont.A.flatMap((row, y) => row.map((b, x) => (b ? [x + 2, y + 1] : null)).filter(Boolean)) as number[][]
    assert('textAt lands every glyph pixel on exactly one dot', JSON.stringify(on) === JSON.stringify(expected), `${on.length} dots`)
    assert('textWidth: 5 per glyph + 1 gap', textWidth('ABC') === 17)
    for (const ch of ['+', ',', "'", '?', '$', '→', '%', '…']) assert(`glyph ${ch} exists`, ch in bitmapFont)
    const bigGrid = { cols: 12, rows: 21 }
    const big = textAt(bigGrid, '1', 0, 0, { scale: [2, 3] })
    const bigDots = sampleField(big, bigGrid, { shape: 'circle', sizeMin: 0, sizeMax: 1 }, dot480).filter(d => d.r > 0).length
    assert('scale [2,3] multiplies pixel count by 6', bigDots === bitmapFont['1'].flat().filter(Boolean).length * 6, `${bigDots}`)
  }

  // 5) waveform anchoring
  assert('amplitudeField bars grow up from the bottom', amplitudeField([0.5])(0.5, 0.9) === 1 && amplitudeField([0.5])(0.5, 0.1) === 0)
  assert('amplitudeField center baseline is symmetric', amplitudeField([0.5], { baseline: 'center' })(0.5, 0.3) === amplitudeField([0.5], { baseline: 'center' })(0.5, 0.7))
  assert('amplitudeField gap leaves slots empty', amplitudeField([1, 1], { gap: 0.5 })(0.4, 0.5) === 0 && amplitudeField([1, 1], { gap: 0.5 })(0.1, 0.5) === 1)
  assert('amplitudeField empty input is 0', amplitudeField([])(0.5, 0.5) === 0)
  assert('traceField renders thin line at amp', traceField([0.5], 0.02)(0.5, 0.5) > 0.9)

  // 6) halftone polarity & bayer indexing
  {
    const px = (r: number) => ({ width: 2, height: 1, data: new Uint8ClampedArray([r, r, r, 255, 255 - r, 255 - r, 255 - r, 255]), colorSpace: 'srgb' } as ImageData)
    const lum = imageToLuminanceField(px(255))
    assert('bright pixel → big dot (not inverted)', lum(0, 0) > 0.95 && lum(0.9, 0) < 0.05)
    const grid = { cols: 8, rows: 8 }
    const d = bayerDither(() => 0.5, 4, grid)
    const pattern = Array.from({ length: 4 }, (_, c) => d(cellU(c, 8), 0) > 0.4)
    const repeat = Array.from({ length: 4 }, (_, c) => d(cellU(c + 4, 8), 0) > 0.4)
    assert('bayer matrix indexed per dot (4-cell period)', JSON.stringify(pattern) === JSON.stringify(repeat) && pattern.includes(true) && pattern.includes(false))
  }

  // 7) spiral continuity & ring wrap
  {
    const s = spiralField(0.5, 0.5, 3, 20)
    const samples = Array.from({ length: 64 }, (_, i) => { const a = (i / 64) * Math.PI * 2, r = (a + Math.PI * 2) / 20; return s(0.5 + Math.cos(a) * r, 0.5 + Math.sin(a) * r) })
    assert('spiral arm is continuous across θ=0', samples.every(v => v > 0.95), `min ${Math.min(...samples).toFixed(2)}`)
    const ring = ringField(0.5, 0.5, 0.3, 0.4, Math.PI * 1.5, Math.PI / 2)
    assert('ringField with thetaStart > π still sweeps a quarter', ring(0.5, 0.15) > 0.9 && ring(0.5, 0.85) === 0 && ring(0.15, 0.5) === 0)
  }

  // 8) Poisson-disc
  {
    const pts = poissonDiscPoints(100, 100, 12, 42)
    let minD = Infinity
    for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) minD = Math.min(minD, Math.hypot(pts[i][0] - pts[j][0], pts[i][1] - pts[j][1]))
    assert('poisson minDistance respected', pts.length > 10 && minD + 1e-6 >= 12, `n=${pts.length} minD=${minD.toFixed(2)}`)
    assert('poisson deterministic seed', JSON.stringify(pts) === JSON.stringify(poissonDiscPoints(100, 100, 12, 42)))
    assert('scatterField near/far', scatterField([[10, 10]], 4, 100, 100)(0.1, 0.1) > 0.9 && scatterField([[10, 10]], 4, 100, 100)(0.5, 0.5) < 0.1)
    const a0 = sumOfSinesAmplitudes(64, 0), ecg = ecgAmplitudes(64, 0)
    assert('sine amplitudes bounded', a0.every(v => v >= 0 && v <= 1))
    assert('ecg shifts with t', ecg.some((v, i) => Math.abs(v - ecgAmplitudes(64, 0.5)[i]) > 0.02))
  }

  // 9) every preset renders headlessly, within bounds, with a scarce accent
  {
    const ids = new Set<string>()
    for (const p of widgetPresets) {
      const dots = sampleLayers(withChrome(p)({ t: 0.5, data: p.defaults ?? {} }), p.grid, p.style, dot480)
      const vis = dots.filter(d => d.opacity > 0), red = vis.filter(d => d.color === dot480.dotActive).length
      const pitch = p.grid.pitch ?? dot480.gridPx, W = p.grid.cols * pitch, H = p.grid.rows * pitch
      const ok = vis.length > 0 && dots.every(d => Number.isFinite(d.r) && Number.isFinite(d.opacity) && d.x >= 0 && d.y >= 0 && d.x <= W && d.y <= H)
      assert(`preset ${p.id} renders`, ok && !ids.has(p.id), `${vis.length} dots, ${red} accent`)
      ids.add(p.id)
    }
  }

  // 10) lattice layers, display weight, bounds, path rasterizer
  {
    const grid = { cols: 20, rows: 10, pitch: 2 }, style = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1, opacityMode: 'fromValue' as const }
    const lit = (u: number, v: number) => (u < .01 && v < .01 ? 1 : 0) // first lattice cell only
    const dots = sampleLayers([{ field: () => 1, tone: 'faint' }, { field: lit, tone: 'value', lattice: 3, origin: [2, 1] }], grid, style, dot480)
    const big = dots.find(d => d.color === dot480.value)
    assert('lattice dot sits at origin + k/2 and is k× bigger', !!big && big.x === (2 + 1.5) * 2 && big.y === (1 + 1.5) * 2 && big.r === 3)
    assert('card cells under a lit lattice dot are suppressed', dots.filter(d => d.color === dot480.dotFaint).length === 20 * 10 - 9)
    const seven = glyph('7', { smooth: true })
    assert('smooth glyphs are 10×14', seven.length === 14 && seven.every(r => r.length === 10) && textWidth('77', { smooth: true }) === 22)
    const block = scale2x([[true, true, true], [true, true, true], [true, true, true]])
    assert('scale2x keeps interiors solid and rounds outer corners', block.slice(1, 5).every(r => r.slice(1, 5).every(Boolean)) && !block[0][0] && block[0][2])
    assert('scale2x rounds a diagonal', scale2x([[true, false], [false, true]])[1][1] === true && scale2x([[true, false], [false, true]])[0][3] === false)
    const g2 = { cols: 40, rows: 30 }, a = [hRule(g2, 3, 5, 20), ringCells(g2, 20, 15, 9, { every: 2 }), textAt(g2, 'AB', 4, 20)]
    const full = a.map(f => Object.assign((u: number, v: number) => f(u, v)))
    const s1 = sampleLayers(a.map(field => ({ field })), g2, style, dot480), s2 = sampleLayers(full.map(field => ({ field })), g2, style, dot480)
    assert('bounded sampling equals full-grid sampling', JSON.stringify(s1) === JSON.stringify(s2))
    assert('combine keeps bounds as a union', JSON.stringify(combine(hRule(g2, 3, 5, 4), hRule(g2, 10, 8, 2)).bounds) === JSON.stringify([3, 5, 11, 8]))
    const count = (m: Uint8ClampedArray) => m.reduce((n, x) => n + x, 0)
    assert('path rasterizer strokes a line headlessly', count(rasterizePath('M4 16h24', 32, { stroke: 2 })) >= 40)
    assert('path rasterizer fills a square', count(rasterizePath('M8 8h16v16H8Z', 32, { stroke: 0, fill: true })) === 256)
    const circle = count(rasterizePath('M16 6a10 10 0 1 0 0 20 10 10 0 0 0 0-20Z', 64, { stroke: 0, fill: true }))
    assert('path rasterizer handles arcs (circle area)', Math.abs(circle - Math.PI * 20 * 20) / (Math.PI * 400) < 0.03, `${circle}`)
    const sited = sampleLayers([{ field: () => 1, tone: 'faint' }, { field: () => 1, tone: 'idle', sites: [[5, 5], [10, 5]], lattice: 2 }, { field: () => 1, tone: 'active', sites: [[10, 5]], lattice: 2 }], { cols: 20, rows: 10, pitch: 2 }, style, dot480)
    assert('sites merge (later layer wins) and clear the cells under them', sited.filter(d => d.color === dot480.dotActive).length === 1 && sited.filter(d => d.color === dot480.dotIdle).length === 1 && sited.filter(d => d.color === dot480.dotFaint).length === 200 - 10)
    assert('every icon rasterizes non-empty', Object.entries(iconPaths).every(([, d]) => count(rasterizePath(d, 32)) > 10))
  }

  // 11) P0 hardening: deterministic hash, master clock, quantized cover, input guards, compact SVG
  {
    assert('hash32 is a fixed function (cross-engine golden)', hash32(1, 2, 3) === hash32(1, 2, 3) && hash32(0) !== hash32(1) && hash32(1, 2) !== hash32(2, 1))
    let sum = 0, lo = 1, hi = 0
    for (let i = 0; i < 4096; i++) { const h = hash01(i, 7); sum += h; lo = Math.min(lo, h); hi = Math.max(hi, h) }
    assert('hash01 is uniform-ish in [0,1)', Math.abs(sum / 4096 - .5) < .02 && lo >= 0 && hi < 1, `mean ${(sum / 4096).toFixed(3)}`)
    assert('hash01 separates fractional inputs', hash01(3.5) !== hash01(3))

    assert('quantizeTime snaps to the card frame rate', quantizeTime(1.26, 12).frame === 15 && Math.abs(quantizeTime(1.26, 12).t - 1.25) < 1e-9)
    let clockNow = 0
    const queue: ((time: number) => void)[] = []
    const clock = createMasterClock({ now: () => clockNow, raf: cb => { queue.push(cb); return queue.length }, caf: () => {} })
    const step = (ms: number) => { clockNow += ms; const cb = queue.shift(); cb?.(clockNow) }
    const seen: number[] = []
    const unsub = clock.subscribe({ fps: 12, onFrame: t => seen.push(t) })
    step(16); step(16); step(60)
    assert('clock draws once per card frame, at quantized t', seen.length === 2 && seen[0] === 0 && Math.abs(seen[1] - 1 / 12) < 1e-9, seen.join(','))
    clock.pause(); clockNow += 5000; clock.resume(); step(1)
    assert('clock does not advance while paused and never resets', clock.time() > .09 && clock.time() < .1, clock.time().toFixed(3))
    unsub()

    // turn-taking: from 2 live board cards (more than STAGGER.min) the odd ranks run half a frame behind. On a 60 Hz loop
    // every card keeps its rate and its quantized, rising t, and no animation frame draws more than half of them; a lone
    // board card and a card the visitor is using draw on the same animation frames as an unordered card
    const turnsOf = (n: number, busy = -1) => {
      let now = 0, tick = 0
      const q: ((time: number) => void)[] = [], c = createMasterClock({ now: () => now, raf: cb => { q.push(cb); return q.length }, caf: () => {} })
      const ts: number[][] = Array.from({ length: n + 1 }, () => []), at: number[][] = Array.from({ length: n + 1 }, () => []), perTick: number[] = []
      let drawn = 0
      const on = (i: number) => (t: number) => { ts[i].push(t); at[i].push(tick); if (i < n && i !== busy) drawn++ }
      const subs = Array.from({ length: n + 1 }, (_, i) => i < n ? { fps: 12, order: i, staggerable: () => i !== busy, onFrame: on(i) } : { fps: 12, onFrame: on(i) })
      subs.forEach(sb => c.subscribe(sb)); q.shift()?.(now)
      for (tick = 1; tick <= 120; tick++) { drawn = 0; now += 1000 / 60; q.shift()?.(now); perTick.push(drawn) }
      return { ts, perTick, onTime: (i: number) => at[i].join() === at[n].join() }
    }
    const big = turnsOf(8, 3), pair = turnsOf(2), lone = turnsOf(1), pairBusy = turnsOf(2, 1)
    const rising = (l: number[]) => l.every((t, j) => j === 0 || t > l[j - 1]) && l.every(t => Math.abs(t * 12 - Math.round(t * 12)) < 1e-6)
    const rate = (r: ReturnType<typeof turnsOf>) => r.ts.every(l => l.length >= 23 && l.length <= 26 && rising(l))
    assert('clock: 2 or more live board cards take turns (every card at its rate and quantized t, half of them per animation frame); a lone card and a busy card draw on time',
      [big, pair, lone, pairBusy].every(rate) && Math.max(...big.perTick) <= 4 && Math.max(...pair.perTick) === 1 && pair.onTime(0) && !pair.onTime(1)
        && big.onTime(3) && lone.onTime(0) && pairBusy.onTime(0) && pairBusy.onTime(1),
      `frames ${big.ts.map(l => l.length).join('/')}; most per animation frame ${Math.max(...big.perTick)} of 7, a pair ${Math.max(...pair.perTick)} of 2`)
    // a card off a board redraws at once when time goes back: a seek (the X-ray scrubber) and a clock whose time source steps back
    {
      let now = 1000
      const q: ((time: number) => void)[] = [], c = createMasterClock({ now: () => now, raf: cb => { q.push(cb); return q.length }, caf: () => {} })
      const seen: number[] = [], tick = (ms: number) => { now += ms; q.shift()?.(now) }
      c.subscribe({ fps: 12, onFrame: t => seen.push(t) })
      for (let k = 0; k < 60; k++) tick(1000 / 60)
      c.seek(.2); tick(1000 / 60)
      const afterSeek = seen[seen.length - 1]
      now -= 100; tick(0)
      const afterStepBack = seen[seen.length - 1]
      assert('clock: a card off a board redraws at the earlier t at once after a backward seek or a time source that steps back',
        Math.abs(afterSeek - 2 / 12) < 1e-9 && afterStepBack >= 0 && afterStepBack < afterSeek, `seek → ${afterSeek.toFixed(3)}, step back → ${afterStepBack.toFixed(3)}`)
    }
    // a board card that drops another while the turns are ranked (its staggerable() unsubscribes card 0): the frame
    // still draws the cards left, no crash on the dropped one (react-doctor no-non-null-assertion, src/engine/clock.ts)
    {
      let now = 0
      const q: ((time: number) => void)[] = [], c = createMasterClock({ now: () => now, raf: cb => { q.push(cb); return q.length }, caf: () => {} })
      const drew = [0, 0, 0], offs: (() => void)[] = []
      let drop = false
      for (let i = 0; i < 3; i++) offs.push(c.subscribe({ fps: 12, order: i, staggerable: () => { if (drop && i === 1) { drop = false; offs[0]() } return true }, onFrame: () => { drew[i]++ } }))
      q.shift()?.(now)
      let err = ''
      try { drop = true; for (let k = 0; k < 12; k++) { now += 1000 / 60; q.shift()?.(now) } } catch (e) { err = (e as Error).message }
      assert('clock: a card that unsubscribes another mid-frame leaves the frame drawing the rest', !err && drew[1] > 1 && drew[2] > 1, err || drew.join('/'))
    }

    const qStyle = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1, quantizeSteps: 5 }
    const holes = sampleLayers([{ field: () => 1, tone: 'faint' }, { field: () => .1, tone: 'idle', lattice: 2 }], { cols: 8, rows: 8, pitch: 2 }, qStyle, dot480)
    assert('a lattice dot that quantizes to 0 does not punch a hole', holes.filter(d => d.color === dot480.dotFaint).length === 64 && !holes.some(d => d.color === dot480.dotIdle))
    const g3 = { cols: 6, rows: 6, pitch: 2 }, style = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1 }
    let guarded = true
    try {
      sampleLayers([{ field: () => 1, lattice: 0 }, { field: () => 1, lattice: NaN }, { field: () => 1, lattice: -2 }], g3, style, dot480)
      guarded = sampleLayers([{ field: () => 1, sites: [[NaN, 2], [2, Infinity], [3, 3]] }], g3, style, dot480).every(d => Number.isFinite(d.x) && Number.isFinite(d.y))
      guarded &&= catmullRomField([])(.5, .5) === 0
    } catch { guarded = false }
    assert('sampler guards bad lattice, NaN sites and empty splines', guarded)
    const shared = () => 1
    const b = bounded(shared, 1, 1, 2, 2)
    assert('bounded() does not mutate its argument', !('bounds' in shared) && JSON.stringify(b.bounds) === '[1,1,2,2]' && b(.5, .5) === 1)

    const svgDots = sampleLayers([{ field: () => .75 }], { cols: 20, rows: 20, pitch: 2.25 }, { shape: 'squircle', sizeMin: .2, sizeMax: .95, cornerRoundness: .1, quantizeSteps: 5 }, dot480)
    const svg = renderSVG(svgDots, 45, 45)
    // one element per colour, one subpath per dot: a theme change restyles a few elements per card, not one per dot (#578)
    assert('SVG draws one <path> per colour with one subpath per dot', !svg.includes('<use') && (svg.match(/<path /g) ?? []).length === 1 && (svg.match(/ d="([^"]*)"/)?.[1].match(/[Mm]/g) ?? []).length === 400)
    assert('SVG coordinates are rounded to 2 dp', !/\d\.\d{3,}/.test(svg) && svg.length / 400 < 90, `${(svg.length / 400).toFixed(1)} B/dot`)
  }

  // 12) determinism lint: the engine never reads ambient randomness or time, and never sin-hashes
  {
    const files: string[] = []
    const walk = (dir: string) => { for (const f of readdirSync(dir)) { const p = join(dir, f); if (statSync(p).isDirectory()) walk(p); else if (p.endsWith('.ts')) files.push(p) } }
    walk(join(import.meta.dirname, '../../src/engine'))
    const offenders = files.filter(f => {
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')
      return /Math\.random\(|Date\.now\(|new Date\(|43758\.5453/.test(code)
    })
    assert('src/engine has no Math.random / Date.now / new Date / sin-hash', offenders.length === 0, offenders.join(', '))
  }

  // 13) motion primitives: masks, reveal/transition, springs, easing, text
  {
    const names = Object.keys(masks) as (keyof typeof masks)[]
    let inRange = true
    for (const n of names) for (let r = 0; r < 24; r++) for (let c = 0; c < 24; c++) { const m = masks[n](c, r, 24, 24); if (!(m >= 0 && m < 1)) inRange = false }
    const edged = ditherEdge(masks.radial)
    for (let r = 0; r < 24; r++) for (let c = 0; c < 24; c++) { const m = edged(c, r, 24, 24); if (!(m >= 0 && m < 1)) inRange = false }
    assert('every mask ranks cells in [0, 1)', inRange, names.join(' '))
    const bayerRanks = new Set<number>(); for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) bayerRanks.add(masks.bayer(c, r, 8, 8))
    assert('bayer 8×8 gives 64 distinct ranks', bayerRanks.size === 64)

    const geo = { cols: 12, rows: 12, pitch: 2, mask: masks.bayer }
    const full = sampleLayers([{ field: () => 1 }], { cols: 12, rows: 12, pitch: 2 }, { shape: 'circle', sizeMin: 0, sizeMax: 1 }, dot480)
    const other = full.map(d => ({ ...d, color: '#123456' }))
    assert('reveal at p=0 shows nothing, at p=1 everything', revealDots(full, { ...geo, p: 0 }).length === 0 && revealDots(full, { ...geo, p: 1 }) === full)
    const half = revealDots(full, { ...geo, p: .5 }).length
    assert('reveal at p=.5 shows about half (bayer is exact)', half === 72, String(half))
    assert('exit is the complement of enter', revealDots(full, { ...geo, p: .5, exit: true }).length === 144 - half)
    const mid = transitionDots(full, other, { ...geo, p: .5 })
    assert('transition shows each cell from exactly one frame', mid.length === 144 && mid.filter(d => d.color === '#123456').length === half)
    assert('transition endpoints are the frames themselves', transitionDots(full, other, { ...geo, p: 0 }) === full && transitionDots(full, other, { ...geo, p: 1 }) === other)
    const flashed = revealDots(full.map(d => ({ ...d, opacity: .3 })), { ...geo, p: .5, edge: .1 })
    assert('reveal scan edge flashes dots near the front, keeps the rest', flashed.some(d => d.opacity > .9) && flashed.some(d => d.opacity === .3))

    const c0 = criticalSpring(0, 0, 1, .2, 0), c1 = criticalSpring(0, 0, 1, .2, .2), c9 = criticalSpring(0, 0, 1, .2, 3)
    assert('critical spring starts at x0, is ~half way at one half-life, settles without overshoot', c0.x === 0 && Math.abs(c1.x - .5) < .1 && Math.abs(c9.x - 1) < 1e-3, `${c1.x.toFixed(3)}`)
    let over = false; for (let t = 0; t < 2; t += .01) if (criticalSpring(0, 0, 1, .2, t).x > 1 + 1e-9) over = true
    assert('critical spring never overshoots', !over)
    let peak = 0; for (let t = 0; t < 2; t += .005) peak = Math.max(peak, underdampedSpring(0, 0, 1, 2, .3, t).x)
    assert('under-damped spring overshoots then settles', peak > 1.05 && Math.abs(underdampedSpring(0, 0, 1, 2, .3, 6).x - 1) < 1e-3, peak.toFixed(3))
    const ds = new DataSprings(.15)
    ds.set({ a: 0 }, 0); ds.set({ a: 10 }, 1)
    const midA = ds.at(1.15).a
    ds.set({ a: 0 }, 1.15)
    assert('data springs re-target from the current value without a jump', Math.abs(ds.at(1.15).a - midA) < 1e-9 && midA > 2 && midA < 8, midA.toFixed(2))
    assert('data springs settle', ds.settled(4) && !ds.settled(1.2))

    const em = cubicBezier(.2, 0, 0, 1)
    assert('cubic-bezier hits its endpoints and is monotone', em(0) === 0 && Math.abs(em(1) - 1) < 1e-6 && em(.25) < em(.5) && em(.5) < em(.75))
    assert('decelerate front-loads progress, accelerate back-loads it', ease.decelerate(.3) > .5 && ease.accelerate(.3) < .2)

    assert('decode resolves to the target and keeps unchanged characters', decodeText('21:30', '21:31', 5) === '21:31' && decodeText('21:30', '21:31', 0).startsWith('21:3'))
    let digitsOnly = true; for (let t = 0; t < .6; t += .05) if (!/^\d\d:\d\d$/.test(decodeText('09:59', '10:00', t))) digitsOnly = false
    assert('decode scrambles digits within digits (no width change)', digitsOnly)
    const flap = splitFlapText('09', '12', 0), done = splitFlapText('09', '12', 5)
    assert('split-flap steps forward and lands on the target', flap.moving && flap.text.length === 2 && !done.moving && done.text === '12')
    // cells: only changed columns stagger; a column holds its old character until its turn, then flips
    const f0 = splitFlapCells('11:17', '11:18', 0, { flip: .3, stagger: .1 }), fMid = splitFlapCells('11:17', '11:18', .15, { flip: .3, stagger: .1 })
    const fEnd = splitFlapCells('11:17', '11:18', 1, { flip: .3, stagger: .1 }), late = splitFlapCells('17:59', '18:00', .05, { flip: .3, stagger: .1 })
    assert('split-flap cells: unchanged columns are settled, the changed one flips at once',
      f0.slice(0, 4).every(c => c.phase === 1 && c.from === c.to) && f0[4].from === '7' && fMid[4].from === '7' && fMid[4].to === '8' && Math.abs(fMid[4].phase - .5) < 1e-9)
    assert('split-flap cells: settle on the target; later changed columns hold their old character first',
      fEnd.every((c, i) => c.phase === 1 && c.to === '11:18'[i]) && late[3].from === '5' && late[3].phase === 1 && late[1].phase < 1)
  }

  // 14) bounds are only an optimisation: every preset samples identically with its layers' `bounds` stripped
  //     (a field that lights cells outside its bounds would be clipped by the sampler). Site layers carry
  //     their dot size as `size`, never as `lattice` (which means pitch).
  {
    const t0 = performance.now(), mismatched: string[] = [], legacySize: string[] = [], seen = new Set<string>()
    const strip = (f: Field): Field => (u, v) => f(u, v)
    for (const p of widgetPresets) {
      if (seen.has(p.id)) continue
      seen.add(p.id)
      for (const t of p.animated ? [0, 1.3] : [0]) {
        const layers = withChrome(p)({ t, data: { ...p.defaults } })
        if (layers.some(l => l.sites && l.lattice !== undefined)) legacySize.push(p.id)
        if (!layers.some(l => l.field.bounds)) continue
        const a = sampleLayers(layers, p.grid, p.style, dot480), b = sampleLayers(layers.map(l => ({ ...l, field: strip(l.field) })), p.grid, p.style, dot480)
        if (JSON.stringify(a) !== JSON.stringify(b)) mismatched.push(`${p.id}@t=${t}`)
      }
    }
    assert('every preset renders identically with and without bounds', mismatched.length === 0, mismatched.length ? mismatched.join(', ') : `${seen.size} presets, ${(performance.now() - t0).toFixed(0)} ms`)
    assert('site layers set their dot size with `size`, not `lattice`', legacySize.length === 0, legacySize.join(', '))
    // sites merge exactly when `${x.toFixed(2)},${y.toFixed(2)}` matches (the sampler keys them numerically)
    const sg = { cols: 20, rows: 10, pitch: 2 }, ss = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1 }
    const pairs: [number, number][] = [[1, 1.004999], [1, 1.005], [3.125, 3.13], [2.115, 2.11], [-0.001, 0.001], [-0.001, -0.004], [0, -0], [7.994999, 7.995], [12.345, 12.35]]
    const wrong = pairs.filter(([x1, x2]) => {
      const n = sampleLayers([{ field: () => 1, tone: 'idle', sites: [[x1, 5]], size: 1 }, { field: () => 1, tone: 'active', sites: [[x2, 5]], size: 1 }], sg, ss, dot480).length
      return (n === 1) !== (x1.toFixed(2) === x2.toFixed(2))
    })
    assert('sites merge exactly when their toFixed(2) positions match', wrong.length === 0, wrong.map(p => p.join('/')).join(', '))
    const sized = sampleLayers([{ field: () => 1, sites: [[5, 5]], size: 3 }], sg, ss, dot480)
    assert('a site layer\'s `size` sets its dot size', sized.length === 1 && sized[0].r === 3)
  }

  // 14b) multi-tone layers (P3-F): one `toneOf` layer samples exactly like splitting it into one layer per tone
  //      (each lit only where `toneOf` picks its tone) at the same place in the stack, on the card grid, on a
  //      coarser lattice, at sites (same set; sites keep first-seen order), and on another grid (thumbnails take the off-grid path of `toneRamp`).
  {
    const TONES: (Tone | undefined)[] = [undefined, 'auto', 'active', 'activeDim', 'value', 'idle', 'mid', 'faint']
    const clamp01 = (x: number) => (Number.isFinite(x) ? Math.max(0, Math.min(1, x)) : 0)
    const split = (layers: Layer[]): Layer[] => layers.flatMap(l => {
      if (!l.toneOf) return [l]
      const { toneOf, ...rest } = l, b = l.field.bounds
      return TONES.map(tone => {
        const f: Field = (u, v) => { const x = l.field(u, v); return toneOf(clamp01(x), u, v) === tone ? x : 0 }
        if (b) f.bounds = [b[0], b[1], b[2], b[3]]
        return { ...rest, field: f, tone }
      })
    })
    // sites emit in first-registration order, which splitting changes: compare those as sets (no jitter here)
    const key = (dots: ReturnType<typeof sampleLayers>, sorted: boolean) => { const ks = dots.map(d => JSON.stringify(d)); return (sorted ? ks.sort() : ks).join('|') }
    const same = (layers: Layer[], grid: { cols: number; rows: number }, style: Parameters<typeof sampleLayers>[2], sorted = false) =>
      key(sampleLayers(layers, grid, style, dot480), sorted) === key(sampleLayers(split(layers), grid, style, dot480), sorted)
    const multi: string[] = [], bad: string[] = []
    for (const p of widgetPresets) {
      const layers = withChrome(p)({ t: 0, data: { ...p.defaults } })
      if (!layers.some(l => l.toneOf) || multi.includes(p.id)) continue
      multi.push(p.id)
      if (!same(layers, p.grid, p.style)) bad.push(p.id)
      if (!same(layers, { cols: 72, rows: 72 }, p.style)) bad.push(`${p.id}@72²`)
    }
    assert('every multi-tone preset samples like its split-layer form (card grid + 72² thumbnail)', multi.length > 0 && bad.length === 0, bad.length ? bad.join(', ') : `${multi.join(', ')}`)
    const ramp = toneRamp((u, v) => (u + v) / 2, [{ at: .1, tone: 'faint' }, { at: .4, blend: .1, tone: 'mid', value: h => h * .8 }, { at: .7, tone: 'active' }], { grid: TILE, seed: 3 })
    const ts = { shape: 'circle' as const, sizeMin: 0, sizeMax: 1, quantizeSteps: 5 }, track: Layer = { field: () => .5, tone: 'idle' }
    const sites: [number, number][] = Array.from({ length: 40 }, (_, i) => [i * 3.5, 70 + 30 * Math.sin(i)])
    const cases: [string, Layer[]][] = [
      ['card grid, under and over a track', [track, ...ramp, { ...track, tone: 'value' }]],
      ['lattice 3 at an origin', [track, ...ramp.map(l => ({ ...l, lattice: 3, origin: [1, 2] as [number, number] }))]],
      ['sites', [...ramp.map(l => ({ ...l, sites, size: 2 })), { field: () => .5, tone: 'idle' as const, sites, size: 2 }]],
    ]
    const off = cases.filter(([n, ls]) => !same(ls, TILE, ts, n === 'sites')).map(([n]) => n)
    assert('a multi-tone layer equals its split layers on a grid, a lattice and sites', off.length === 0, off.join(', '))
    assert('toneRamp is one multi-tone layer', ramp.length === 1 && !!ramp[0].toneOf)
  }

}
