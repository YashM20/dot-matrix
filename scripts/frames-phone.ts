/**
 * Checks for the FRAMES cards' phone form (#467, `WidgetPreset.narrow`, src/widgets/boards/frames*.ts), run by `./frames.ts`:
 * - Opt-in: on every board, a card without a `narrow` form is the same preset at 390 px and at 1280 px (same grid,
 *   same layers), so no other card changes on a phone. Only the FRAMES cards opt in, each to a taller grid.
 * - The crop: on the phone grid each card reads the same painted frame as the wide card, shifted by its crop. Every
 *   cell of the card-cell and lattice layers equals the wide card's cell at the crop's offset (so no read falls off
 *   the tables), every big dot lies on the phone grid, and every dot the sampler draws is inside the card.
 * - Input: the controls fit the phone grid; a tap on the phone city switches the tower under it in the scene, and a
 *   drag on the phone glass wipes the glass under it. A form switch (DotCanvas reprobes the new form at t = 0) keeps the
 *   visitor's marks; a real clock restart still clears them.
 * - Export (#502): at 390 px a card's actions (PNG, wallpaper maker) save the full 16:9 scene at the card's pitch, not
 *   the phone crop; a card without a phone form exports what it shows.
 * Also alone: `pnpm exec tsx scripts/frames-phone.ts`.
 */
import { cellU, latticeGrid, sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { Layer } from '../src/engine/types'
import { atWidth, withChrome, type WidgetContext, type WidgetPreset } from '../src/widgets/types'
import { boardManifest } from '../src/widgets/manifest'
import { framesMarks, framesRain, resetFrames } from '../src/widgets/boards/frames'
import { citySwitches, framesCity, resetCity, towerUnder } from '../src/widgets/boards/frames-night-card'
import { framesCrossing, resetCrossing } from '../src/widgets/boards/frames-crossing-card'
import { framesSnow, resetSnow } from '../src/widgets/boards/frames-snow-card'
import { W, Y0 } from '../src/widgets/boards/frames-skyline'
import { exportArgs } from '../src/components/cardExport'
import { layerSource } from '../src/export/source'

type Assert = (name: string, cond: boolean, detail?: string) => void
const PHONE_W = 390, DESK_W = 1280
const pointer = (x: number, y: number, down: boolean, t: number, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown: t, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (p: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: p.grid, ...extra, data: { ...p.defaults, ...extra.data } })
/** The card-cell and lattice layers of a frame (the ones without sites, after the readout; a card may have no lattice), and the site layers. */
const parts = (ls: Layer[]) => ({ lat: ls.find(l => l.lattice && !l.sites), fine: ls.find(l => !l.lattice && !l.sites && l.toneOf)!, sites: ls.filter(l => l.sites) })

/** Phone vs wide at time t: cells that differ, sites off the grid, and dots drawn outside the card. */
function crop(p: WidgetPreset, t: number) {
  const phone = atWidth(p, PHONE_W), g = phone.grid, x0Of = () => {
    // the crop's offset: the column shift at which the phone's card cells match the wide card's
    for (let x0 = 0; x0 + g.cols <= p.grid.cols; x0 += 2) if (same(x0)) return x0
    return -1
  }
  const n = parts(phone.layers(ctxOf(phone, t))), nf = n.fine.field, nl = n.lat?.field, nt = n.fine.toneOf!, sites = n.sites.flatMap(l => l.sites!)
  const w = parts(p.layers(ctxOf(p, t))), wf = w.fine.field, wl = w.lat?.field, wt = w.fine.toneOf!
  const sub = latticeGrid(g, 2, n.lat?.origin), wsub = latticeGrid(p.grid, 2, w.lat?.origin)
  function same(x0: number, count = false) {
    let bad = 0
    for (let r = 0; r < g.rows; r++) for (let c = 0; c < g.cols; c++) {
      const u = cellU(c, g.cols), v = cellU(r, g.rows), wu = cellU(c + x0, p.grid.cols)
      if (nf(u, v) !== wf(wu, v) || nt(nf(u, v), u, v) !== wt(wf(wu, v), wu, v)) { if (!count) return false; bad++ }
    }
    if (!nl !== !wl) { if (!count) return false; bad++ }
    if (nl && wl) for (let r = 0; r < sub.rows; r++) for (let c = 0; c < sub.cols; c++) {
      const u = cellU(c, sub.cols), v = cellU(r, sub.rows), wu = cellU(c + x0 / 2, wsub.cols)
      if (nl(u, v) !== wl(wu, v)) { if (!count) return false; bad++ }
    }
    return count ? bad : true
  }
  const x0 = x0Of(), off = sites.filter(([x, y]) => !(x >= 0 && x <= g.cols - 1 && y >= 0 && y <= g.rows - 1)).length
  const dots = sampleLayers(withChrome(phone)(ctxOf(phone, t)), g, phone.style, dot480), pitch = g.pitch!
  const outside = dots.filter(d => d.r > 0 && (d.x < 0 || d.y < 0 || d.x > g.cols * pitch || d.y > g.rows * pitch)).length
  return { x0, off, outside, dots: dots.filter(d => d.r > 0).length }
}

export async function phoneChecks(assert: Assert): Promise<void> {
  // opt-in: only cards with a narrow form change on a phone
  const all: WidgetPreset[] = []
  for (const b of boardManifest) all.push(...(await b.load()).items)
  const moved = all.filter(p => !p.narrow && (atWidth(p, PHONE_W) !== p || atWidth(p, DESK_W) !== p)).map(p => p.id)
  const opted = all.filter(p => p.narrow).map(p => p.id).sort()
  assert('phone: a card without a narrow form keeps its grid and layers at every width', moved.length === 0, moved.join(', '))
  assert('phone: only the FRAMES cards opt in to a phone form', opted.join() === 'frames-city,frames-crossing,frames-rain,frames-snow', opted.join(', '))
  for (const p of [framesRain, framesCity, framesCrossing, framesSnow]) {
    const phone = atWidth(p, PHONE_W), g = phone.grid
    assert(`phone: ${p.id} is wide on a desktop and taller on a phone`, atWidth(p, DESK_W) === p && phone !== p && g.cols / g.rows < p.grid.cols / p.grid.rows && g.rows === p.grid.rows,
      `${g.cols}×${g.rows} vs ${p.grid.cols}×${p.grid.rows}`)
    const boxes = (phone.controls ?? []).filter(({ box: [c, r, bw, bh] }) => c < 0 || r < 0 || c + bw > g.cols || r + bh > g.rows)
    assert(`phone: ${p.id}'s controls fit the phone grid`, !!phone.controls?.length && boxes.length === 0, boxes.map(b => b.key).join(', '))
  }

  // the crop: the same painted frame, read at an offset, never off the tables
  for (const [p, reset] of [[framesRain, resetFrames], [framesCity, resetCity], [framesCrossing, resetCrossing], [framesSnow, resetSnow]] as const) {
    reset()
    const bad: string[] = []
    let x0 = -2
    for (const t of [0, 3.25, 7.5, 11.75, 16]) {
      const r = crop(p, t)
      if (x0 === -2) x0 = r.x0
      if (r.x0 < 0 || r.x0 !== x0 || r.off || r.outside || !r.dots) bad.push(`t=${t} x0 ${r.x0} sites off ${r.off} dots outside ${r.outside} of ${r.dots}`)
    }
    assert(`phone: ${p.id} draws a fixed crop of the wide frame, every read in range`, !bad.length && x0 >= 0, bad.slice(0, 3).join('; '))
    reset()
  }

  // input: the phone's cells are the scene's, shifted by the crop
  resetCity()
  const city = atWidth(framesCity, PHONE_W), cityX0 = crop(framesCity, 2).x0, t = 40
  resetCity()
  let tx = -1
  for (let x = 10; x < city.grid.cols - 10 && tx < 0; x++) if (towerUnder(x + cityX0, 60, 0, 16) && towerUnder(x + cityX0, 60, 0, 16)![0] === 1) tx = x
  const want = towerUnder(tx + cityX0, 60, 0, 16)
  city.layers(ctxOf(city, t, { pointers: [pointer(tx, 60 + Y0, true, t)] }))
  city.layers(ctxOf(city, t + .1, { pointers: [{ ...pointer(tx, 60 + Y0, false, t), up: true }] }))
  assert('phone: a tap on the phone city switches the tower under it', !!want && citySwitches.has(`${want[0]}:${want[1]}`), `x ${tx} + ${cityX0}, ${[...citySwitches.keys()].join(' ')}`)
  // switching forms reprobes the new form's first frame at t = 0: the switches survive it, and a real restart still clears them
  framesCity.layers(ctxOf(framesCity, 0, { frame: 0 }))
  city.layers(ctxOf(city, t + .2))
  const kept = citySwitches.size
  city.layers(ctxOf(city, .1)); city.layers(ctxOf(city, .2))
  assert('phone: a form switch keeps the city switches; a clock restart clears them', kept === 1 && citySwitches.size === 0, `${kept} kept, ${citySwitches.size} after restart`)
  resetCity()

  resetFrames()
  const rain = atWidth(framesRain, PHONE_W), rainX0 = crop(framesRain, 2).x0
  resetFrames()
  for (let k = 0; k <= 10; k++) rain.layers(ctxOf(rain, 60 + k / 20, { pointers: [pointer(10 + k * 6, 40 + Y0, true, 60)] }))
  const wiped = (x: number) => framesMarks.wipedAt[40 * W + x] > -Infinity
  // the drag runs over phone columns 10 to 70: scene columns 10 + x0 to 70 + x0, clear of scene column 10
  assert('phone: a drag on the phone glass wipes the glass under it', wiped(40 + rainX0) && !wiped(10), `crop from ${rainX0}`)
  framesRain.layers(ctxOf(framesRain, 0, { frame: 0 }))
  rain.layers(ctxOf(rain, 60.7))
  const marked = wiped(40 + rainX0)
  rain.layers(ctxOf(rain, .1)); rain.layers(ctxOf(rain, .2))
  assert('phone: a form switch keeps the wiped glass; a clock restart clears it', marked && !wiped(40 + rainX0), `${marked} kept`)
  resetFrames()

  // export (#502): the args a phone card hands its actions are the wide scene's, so the saved picture is 16:9
  for (const p of [framesRain, framesCity, framesCrossing, framesSnow]) {
    const phone = atWidth(p, PHONE_W), pitch = phone.grid.pitch! * 2
    const shown = { key: p.id, preset: phone, data: { ...p.defaults }, layers: withChrome(phone), grid: { ...phone.grid, pitch }, style: phone.style, theme: dot480, animated: !!p.animated }
    const a = exportArgs(p, shown), src = layerSource(a.layers, a.grid, a.style, a.theme, a.data)
    const right = Math.max(...src.frame(2).filter(d => d.r > 0).map(d => d.x))
    assert(`export: ${p.id} at ${PHONE_W} px saves the full ${p.grid.cols} × ${p.grid.rows} scene`, a.preset === p && src.width === p.grid.cols * pitch && src.height === p.grid.rows * pitch && right > phone.grid.cols * pitch,
      `${src.width} × ${src.height} px, dots to x ${right.toFixed(0)}`)
  }
  const plain = all.find(p => !p.narrow)!, args = { key: plain.id, preset: plain, data: {}, layers: withChrome(plain), grid: plain.grid, style: plain.style, theme: dot480, animated: false }
  assert('export: a card without a phone form exports what it shows', exportArgs(plain, args) === args)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('frames-phone')
  await phoneChecks(assert)
  done()
}
