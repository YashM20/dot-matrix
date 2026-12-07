/**
 * SECTOR LIGHT checks (#533, src/widgets/boards/light-sector*.ts):
 * - The attract loop is a pure function of t (any visit order gives the same frame).
 * - The one red: accent dots only on the sea inside the red arc and on the lamp; the lamp is red exactly while the boat
 *   is in the arc; the red stays a light share of the card.
 * - The flash: FL(2) 10S shows two glare peaks per 10 s period; FL 5S one per 5 s; FL(3) 15S three per 15 s. At a
 *   peak the lamp and the glass are at least as bright as any cell of the bloom round them (no dark hood).
 * - The cone: in the still the beam lies across the sky as a cone of lit mist, with dark mist beside it (not a bar
 *   by the lantern in an even haze); the back panel's beams, cut off at the card's edge, stay dimmer than its base.
 * - Input: moving the pad hands the boat to the visitor, who glides it there from where the lap had it; a lantern press
 *   (its rising edge, with the press or focus) steps the pattern once, a held press doesn't repeat, a caller drawing
 *   the defaults never counts as a press; the label shows the pattern; a t = 0 probe changes nothing.
 * - Reduced motion: a still (t doesn't move it), the beam at the picked heading; input moves the boat at once.
 * - A caller on its own clock (a video export from t = 0, no `ctx.grid`) draws the visitor's boat and pattern and
 *   leaves them alone, and the host's next frame carries on. A stale host frame (X-ray redraws at a t up to a
 *   second old) changes nothing either; a fresh clock near t = 0 or a scrub back starts over, and a drag after a
 *   scrub moves the boat at once.
 * - The bay keeps the whole boat on the card and below the horizon.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`sectorChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/light-sector.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotInstance } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { BAY, PATTERNS, STILL_H, beamsAt, lightSector as card, resetSector, sectorState } from '../src/widgets/boards/light-sector'
import { HOR, LAMP, TO_VIEWER, angDiff, boatInSector, proj, toneAt, valAt } from '../src/widgets/boards/light-sector-scene'
import { BOAT_H, BOAT_W, GLASS, LAMP_AT, MID_COL, MULLIONS, WATER, lighthouse } from '../src/widgets/boards/light-sector-props'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), pitch = card.grid.pitch ?? 2.25
/** A host frame (DotCanvas sends the grid); `bare` drops it, as the export and wallpaper sources call the card. */
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}, bare = false): WidgetContext => ({ t, ...(!bare && { grid: card.grid }), ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const lit = (d: DotInstance[]) => d.filter(x => x.r > 0 && x.opacity > 0)
const reds = (d: DotInstance[]) => lit(d).filter(x => x.color === dot480.dotActive || x.color === dot480.dotActiveDim)
/** Card px of the lamp's centre, and whether a red dot sits on the lamp (within two lattice cells). */
const lampPx = [(2 * LAMP_AT[0] + .5) * pitch, (2 * LAMP_AT[1] + .5) * pitch]
const onLamp = (x: DotInstance) => Math.hypot(x.x - lampPx[0], x.y - lampPx[1]) < 2.5 * 2 * pitch
/** The lattice cell (x, y) a card-px dot falls in. */
const cellOf = (x: DotInstance) => [Math.floor(x.x / pitch / 2), Math.floor(x.y / pitch / 2)]

export function sectorChecks(assert: Assert) {
  // ── attract purity ──
  resetSector()
  const ts = [0, 1.3, 4, 7.7, 12.5, 19]
  const first = ts.map(t => hash(frame(t)))
  resetSector()
  const back = [...ts].reverse().map(t => { resetSector(); return hash(frame(t)) }).reverse()
  assert('sector: the attract loop is a pure function of t (any visit order)', first.every((h, i) => h === back[i]))

  // ── the one red ──
  let stray = 0, lampWrong = 0, share = 0, inSeen = 0, outSeen = 0
  for (let k = 0; k < 40; k++) {
    resetSector()
    const t = k * .5, d = frame(t), r = reds(d), all = lit(d).length
    // the boat's waterline this frame: the attract lap (the card's state reads it back)
    const red = r.some(onLamp)
    for (const x of r) { const [, cy] = cellOf(x); if (!onLamp(x) && cy <= HOR) stray++ }
    const boat = sectorState().boat, want = boatInSector(boat[0], boat[1])
    if (want !== red) lampWrong++
    if (want) inSeen++; else outSeen++
    share = Math.max(share, r.length / Math.max(1, all))
  }
  assert('sector: accent dots only on the sea and the lamp', stray === 0, `${stray} stray`)
  assert('sector: the lamp is red exactly while the boat is in the arc', lampWrong === 0 && inSeen > 0 && outSeen > 0, `${lampWrong} wrong, ${inSeen} in, ${outSeen} out`)
  assert('sector: the red stays a light share of the card (≤ 12% of lit dots)', share <= .12, `${(share * 100).toFixed(1)}%`)

  // ── the flash character ──
  for (let p = 0; p < PATTERNS.length; p++) {
    resetSector()
    for (let k = 0; k < p; k++) { draw(ctxOf(.01 * k, { data: { lamp: 1 }, pressed: 'lamp' })); draw(ctxOf(.01 * k + .005, { data: { lamp: 0 }, pressed: 'lamp' })) }
    const P = PATTERNS[p], t0 = 2, peaks: number[] = []
    let prev = 0, rising = false
    // three periods; the middle one's peaks (a peak that straddles a window's edge never counts twice)
    for (let k = 0; k < 300 * P.turn; k++) {
      const t = t0 + k / 100, g = beamsAt(t, false).glare
      if (g > prev) rising = true
      else if (rising && prev > .5) { if (t >= t0 + P.turn && t < t0 + 2 * P.turn) peaks.push(t); rising = false }
      prev = g
    }
    assert(`sector: ${P.text} flashes ${P.n} time(s) per ${P.turn} s period`, sectorState().pattern === p && peaks.length === P.n, `${peaks.length} peaks`)
  }

  // the flash's brightest dots are the lamp and the glass: the bloom steps down from them
  resetSector()
  let peak = 4, best = 0
  for (let t = 4; t < 7; t += .01) { const g = beamsAt(t, false).glare; if (g > best) { best = g; peak = t } }
  frame(peak)
  const core = [...GLASS, ...[-1, 0, 1].flatMap(dx => [-1, 0, 1].map(dy => [LAMP_AT[0] + dx, LAMP_AT[1] + dy] as [number, number]))]
  const coreKey = new Set(core.map(([x, y]) => `${x},${y}`)), lampMin = Math.min(...core.map(([x, y]) => valAt(x, y)))
  let bloomMax = 0
  for (let y = 5; y <= LAMP_AT[1] + 12; y++) for (let x = 0; x <= LAMP_AT[0] + 12; x++) if (!coreKey.has(`${x},${y}`) && Math.hypot(x - LAMP_AT[0], y - LAMP_AT[1]) <= 12) bloomMax = Math.max(bloomMax, valAt(x, y))
  // and no dark ring round the head: within 6 cells of the lamp only the lighthouse's own solid cells may stay dark
  const solid = new Set(lighthouse(false).map(([x, y]) => `${x},${y}`))
  for (const [x, y] of MULLIONS) solid.delete(`${x},${y}`)
  let hood = 0
  for (let y = LAMP_AT[1] - 6; y <= LAMP_AT[1] + 6; y++) for (let x = LAMP_AT[0] - 6; x <= LAMP_AT[0] + 6; x++) if (y >= 5 && !solid.has(`${x},${y}`) && Math.hypot(x - LAMP_AT[0], y - LAMP_AT[1]) <= 6 && valAt(x, y) < .2) hood++
  assert('sector: at a flash the lamp and the glass are the brightest, with no dark ring round the head', best > .9 && lampMin >= bloomMax - 1e-6 && hood === 0,
    `glare ${best.toFixed(2)}, lamp and glass ≥ ${lampMin.toFixed(2)}, bloom ≤ ${bloomMax.toFixed(2)}, ${hood} dark cells round the head`)

  // ── input ──
  resetSector()
  frame(1); frame(1.05)
  assert('sector: nobody playing, the boat is the attract lap', !sectorState().own)
  const before = draw(ctxOf(1.1, { data: { bx: .9, by: .2 } })) && sectorState().pos
  frame(1.15, { data: { bx: .9, by: .2 } })
  const p1 = sectorState().pos
  for (let k = 0; k < 40; k++) frame(1.2 + k * .05, { data: { bx: .9, by: .2 } })
  const p2 = sectorState().pos, target = [BAY.x0 + .9 * (BAY.x1 - BAY.x0), BAY.y1 - .2 * (BAY.y1 - BAY.y0)]
  assert('sector: moving the pad hands the boat over, and it glides there (no jump)', sectorState().own && Math.hypot(p1[0] - before[0], p1[1] - before[1]) < 2 && Math.hypot(p2[0] - target[0], p2[1] - target[1]) < .5,
    `${p1.map(v => v.toFixed(1))} → ${p2.map(v => v.toFixed(1))}, target ${target.map(v => v.toFixed(1))}`)
  // a t = 0 probe while the clock runs leaves the visitor's boat alone
  draw(ctxOf(0))
  assert('sector: a t = 0 probe changes nothing', sectorState().own)
  // the lantern: one press steps once, a held press doesn't repeat, a defaults caller never presses
  resetSector()
  frame(1)
  frame(1.05, { data: { lamp: 1 }, pressed: 'lamp' }); frame(1.1, { data: { lamp: 1 }, pressed: 'lamp' }); frame(1.15, { data: { lamp: 1 }, pressed: 'lamp' })
  const once = sectorState().pattern
  frame(1.2, { data: { lamp: 0 }, pressed: 'lamp' }); frame(1.25, { data: { lamp: 1 } })
  assert('sector: a lantern press steps the pattern once; a press without the press or focus never does', once === 1 && sectorState().pattern === 1, `${once}, ${sectorState().pattern}`)
  frame(1.3, { data: { lamp: 0 }, focus: 'lamp' }); frame(1.35, { data: { lamp: 1 }, focus: 'lamp' }); frame(1.4, { data: { lamp: 0 }, focus: 'lamp' })
  const label = draw(ctxOf(1.45)).some(l => l.field.text === PATTERNS[2].text)
  assert('sector: Enter on the focused lantern steps it again, and the label shows the pattern', sectorState().pattern === 2 && label)

  // ── a video export: its own clock from t = 0, no grid, while the visitor has the boat and a pattern ──
  resetSector()
  frame(29.95)
  for (let k = 0; k < 40; k++) frame(30 + k * .05, { data: { bx: .9, by: .2 } })
  frame(32.05, { data: { bx: .9, by: .2, lamp: 1 }, pressed: 'lamp' }); frame(32.1, { data: { bx: .9, by: .2 }, pressed: 'lamp' })
  const mine = sectorState()
  let shown = 0
  for (let k = 0; k < 48; k++) if (draw(ctxOf(k / 24, { data: { bx: .9, by: .2 } }, true)).some(l => l.field.text === PATTERNS[mine.pattern].text)) shown++
  const after = sectorState()
  frame(32.15, { data: { bx: .9, by: .2 } })
  assert('sector: a video export from t = 0 shows the visitor pattern and leaves the boat and pattern alone', mine.own && mine.pattern === 1 && shown === 48 && after.own && after.pattern === 1 && Math.hypot(after.pos[0] - mine.pos[0], after.pos[1] - mine.pos[1]) < 1e-9 && sectorState().own,
    `own ${after.own}, pattern ${after.pattern}, shown ${shown}/48`)

  // ── a stale host frame: X-ray redraws at a t up to a second old; the boat and pattern stay ──
  resetSector()
  frame(19.95)
  for (let k = 0; k < 30; k++) frame(20 + k * .05, { data: { bx: .9, by: .2 } })
  frame(21.5, { data: { bx: .9, by: .2, lamp: 1 }, pressed: 'lamp' }); frame(21.55, { data: { bx: .9, by: .2 }, pressed: 'lamp' })
  const live = sectorState()
  frame(21.55 - .8, { data: { bx: .9, by: .2 } })
  frame(21.6, { data: { bx: .9, by: .2 } })
  const later = sectorState()
  assert('sector: a stale host frame (t 0.8 s back) leaves the boat and pattern alone', live.own && live.pattern === 1 && later.own && later.pattern === 1 && Math.hypot(later.pos[0] - live.pos[0], later.pos[1] - live.pos[1]) < .5,
    `own ${later.own}, pattern ${later.pattern}`)

  // ── a scrub back: live to t = 120, then the time machine goes to t = 5; the visitor can steer again at once ──
  resetSector()
  for (let k = 0; k <= 20; k++) frame(119 + k * .05)
  frame(5)
  frame(5.04)
  const scrubbed = sectorState().boat
  for (let k = 0; k < 30; k++) frame(5.08 + k * .04, { data: { bx: .9, by: .2 } })
  const steered = sectorState()
  assert('sector: after a scrub back from t = 120 to 5 a drag moves the boat at once', steered.own && Math.hypot(steered.boat[0] - scrubbed[0], steered.boat[1] - scrubbed[1]) > 2,
    `own ${steered.own}, ${scrubbed.map(v => v.toFixed(1))} → ${steered.boat.map(v => v.toFixed(1))}`)

  // ── reduced motion ──
  resetSector()
  const rm = { reducedMotion: true }
  const s0 = hash(frame(0, rm)), s1 = hash(frame(3.7, rm))
  const still = beamsAt(0, true).beams[0]
  assert('sector: reduced motion holds one still, the beam at the picked heading', s0 === s1 && Math.abs(angDiff(still, STILL_H)) < 1e-9 && Math.abs(angDiff(STILL_H, TO_VIEWER)) > .4)
  // the cone: along the still's beam the mist is lit (mid or brighter); eight rows above it, it stays dark (faint or off)
  const cone = [20, 40, 60, 80, 100].map(d => proj(LAMP.X + d * Math.sin(STILL_H), LAMP.Y, LAMP.Z + d * Math.cos(STILL_H)).map(Math.round))
  const axis = cone.filter(([x, y]) => toneAt(x, y) >= 2 && toneAt(x, y) <= 4).length, beside = cone.filter(([x, y]) => toneAt(x, y - 8) <= 1).length
  assert('sector: the still shows the cone across the sky, lit on its axis and dark beside it', axis === cone.length && beside === cone.length, `${axis}/${beside} of ${cone.length}`)
  // the back panel's beams, cut off by the card's left edge, stay dimmer than the front cone's base (no white bar)
  let rear = 0, front = 0
  for (let y = 5; y <= LAMP_AT[1] + 1; y++) for (let x = 0; x < LAMP_AT[0] - 6; x++) rear = Math.max(rear, toneAt(x, y))
  for (let y = LAMP_AT[1] - 1; y <= LAMP_AT[1] + 3; y++) for (let x = LAMP_AT[0] + 5; x <= LAMP_AT[0] + 10; x++) front = Math.max(front, toneAt(x, y))
  assert('sector: the back beams stay dimmer than the front cone at the lantern', rear <= 3 && rear < front, `back ${rear}, front ${front}`)
  frame(0, { ...rm, data: { bx: .1, by: .9 } })
  const snap = sectorState().pos
  assert('sector: under reduced motion input moves the boat at once', Math.abs(snap[0] - (BAY.x0 + .1 * (BAY.x1 - BAY.x0))) < 1e-6)

  // ── the bay keeps the boat on the card ──
  const left = BAY.x0 - MID_COL, right = BAY.x1 - MID_COL + BOAT_W - 1, top = BAY.y0 - WATER, bottom = BAY.y1 - WATER + BOAT_H - 1
  assert('sector: the bay keeps the whole boat on the card, its hull below the horizon', left >= 0 && right <= 71 && bottom <= 71 && top > 0 && BAY.y0 > HOR + 8, `${left}..${right}, ${top}..${bottom}`)

  // ── frame time ──
  resetSector()
  for (let i = 0; i < 20; i++) frame(i * .21)
  const r = medianLoaded(i => frame(1.5 + i * .37).length, 15)
  assert('sector: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetSector()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('sector')
  sectorChecks(assert)
  done()
}
