/**
 * Look checks for the FRAMES board (#467), run by `./frames.ts`. Each one pins a fixed complaint:
 * - Night city, sky gaps: the glow stays above the roofline. In a gap between towers (a tower within 12 cells on
 *   both sides of the same row) the glow never forms a block of big pale dots.
 * - Night city, red haze and cloud glow: the red there reads as a soft glow, not as specks. Few of its dots stand
 *   alone (no other red dot next to them).
 * - Rain window, tower edges (soft, the owner's pick): no glow dot on the bokeh lattice stands on a site a tower
 *   fully covers, and the sky cells beside a tower keep their glow (an edge site shrinks instead of being cut out).
 */
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { cityLoop, framesCity, resetCity } from '../src/widgets/boards/frames-night-card'
import { DEPTH, P as CITY_P, STREET, VIA, depthOf, driftAt, planes } from '../src/widgets/boards/frames-night'
import { W, Y0, towerAt } from '../src/widgets/boards/frames-skyline'
import { framesRain, loopTime, resetFrames } from '../src/widgets/boards/frames'
import { P as RAIN_P, builtAt, onPane, skyGlow, swayCell } from '../src/widgets/boards/frames-city'
import { K, LOOK as GLASS } from '../src/widgets/boards/frames-glass'

type Assert = (name: string, cond: boolean, detail?: string) => void
const pitch = framesCity.grid.pitch ?? 2.25
const sample = (p: WidgetPreset, t: number): DotInstance[] =>
  sampleLayers(withChrome(p)({ t, data: { ...p.defaults } } as WidgetContext), p.grid, p.style, dot480).filter(d => d.r > 0)
const isRed = (d: DotInstance) => d.color === dot480.dotActive || d.color === dot480.dotActiveDim
/**
 * Card-cell dots by cell, and lattice dots by site: a lattice dot's centre sits on the corner between its four
 * cells. Dots anywhere else (the rain window's small drops) are left out.
 */
function index(dots: DotInstance[]) {
  const cell = new Map<number, DotInstance>(), site = new Map<number, DotInstance>()
  const near = (a: number, b: number) => Math.abs(a - b) < .02
  for (const d of dots) {
    const u = d.x / pitch, v = d.y / pitch, i = (Math.round(u) - 1) / K, j = (Math.round(v) - Y0 - 1) / K
    if (near(u, Math.round(u)) && near(v, Math.round(v)) && Number.isInteger(i) && Number.isInteger(j)) site.set(j * 1000 + i, d)
    else if (near(u % 1, .5) && near(v % 1, .5)) cell.set(Math.floor(v) * 1000 + Math.floor(u), d)
  }
  return { cell, site }
}

function cityLook(assert: Assert) {
  resetCity()
  const big = .6 * framesCity.style.sizeMax * pitch / 2
  let gaps = 0, pale = 0, reds = 0, alone = 0
  for (let t = 0; t < CITY_P; t += 2) {
    const lt = cityLoop(t), dots = sample(framesCity, t), { cell } = index(dots)
    const offs = planes.map((_, d) => Math.round(driftAt(lt) * DEPTH[depthOf(d)]))
    const built = (x: number, y: number) => planes.some((p, d) => towerAt(p, x, y, offs[d]) >= 0)
    for (let y = 30; y < VIA; y++) {
      const row = Array.from({ length: W }, (_, x) => built(x, y))
      for (let x = 0; x < W; x++) {
        if (row[x]) continue
        let l = false, r = false
        for (let k = 1; k <= 12; k++) { if (row[x - k]) l = true; if (row[x + k]) r = true }
        if (!l || !r) continue
        gaps++
        const d = cell.get((y + Y0) * 1000 + x)
        if (d && !isRed(d) && d.r > big) pale++
      }
    }
    // red in the cloud band and the street haze
    const zone = (d: DotInstance) => { const y = d.y / pitch - Y0; return y < 34 || (y >= STREET - 14 && y < STREET) }
    const red = dots.filter(d => isRed(d) && zone(d))
    reds += red.length
    for (const d of red) if (!red.some(e => e !== d && Math.hypot(e.x - d.x, e.y - d.y) < 1.6 * pitch)) alone++
  }
  assert('city: the sky glow stays above the roofline (no pale blocks in the gaps between towers)', pale / gaps < .15, `${(pale / gaps * 100).toFixed(1)} % of ${gaps} gap cells`)
  assert('city: the red haze and the clouds\' red read as a glow (few red dots alone)', reds > 0 && alone / reds < .1, `${alone} of ${reds} alone`)
  resetCity()
}

function rainLook(assert: Assert) {
  resetFrames()
  const bokeh = GLASS.bokeh
  // without the bokeh, the lattice holds only the glow (and the red light)
  GLASS.bokeh = 0
  let over = 0, sites = 0, beside = 0, lit = 0
  for (let t = 0; t < RAIN_P; t += 2.5) {
    const lt = loopTime(t), off = [swayCell(0, lt), swayCell(1, lt), swayCell(2, lt)], { cell, site } = index(sample(framesRain, t))
    for (const [k, d] of site) {
      if (isRed(d)) continue
      const i = k % 1000, j = Math.round((k - i) / 1000), x = i * K, y = j * K
      sites++
      if (builtAt(x, y, off) && builtAt(x + 1, y, off) && builtAt(x, y + 1, off) && builtAt(x + 1, y + 1, off)) over++
    }
    for (let y = 30; y < 76; y++) for (let x = 1; x < W - 1; x++) {
      if (builtAt(x, y, off) || !(builtAt(x - 1, y, off) || builtAt(x + 1, y, off)) || !onPane(x, y) || skyGlow(y) < .5) continue
      beside++
      if (cell.has((y + Y0) * 1000 + x) || site.has(Math.floor(y / K) * 1000 + Math.floor(x / K))) lit++
    }
  }
  GLASS.bokeh = bokeh
  assert('frames: no glow dot on the lattice stands on a site a tower fully covers', over === 0, `${over} of ${sites} glow sites`)
  assert('frames: the sky cells beside a tower keep their glow', lit / beside > .8, `${lit} of ${beside}`)
  resetFrames()
}

export function lookChecks(assert: Assert): void {
  cityLook(assert)
  rainLook(assert)
}
