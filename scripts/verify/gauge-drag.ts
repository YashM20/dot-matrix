/**
 * Gauge and dial drag stability checks (#684) for `pnpm verify`:
 *  - monotonic touchpad-like pointer traces with sub-pixel jitter never step backwards on stepped dials,
 *    continuous knobs, sliders or cranks, and hold still when the pointer stops near a boundary;
 *  - dial angle mapping stays pinned at the arc ends in the dead zone and holds its value near the centre;
 *  - springs clamp negative elapsed time (quantized clock frames after an input update) and support snapping
 *    while a pointer drag owns the value.
 * On its own: `tsx scripts/verify/gauge-drag.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { quantizeTime } from '../../src/engine/clock'
import type { Control } from '../../src/engine/context'
import { beginDrag, dragValue, toLocal } from '../../src/engine/interaction'
import { DataSprings, criticalSpring, underdampedSpring } from '../../src/engine/motion'
import { angleOf, dialArc, polar, type Dial } from '../../src/widgets/dials'
import { knobCard, sliderCard } from '../../src/widgets/boards/components'
import { SPD, rangeCard, speedCard } from '../../src/widgets/boards/dash-dials'
import { checker, type Assert } from '../lib/check'

const TAU = Math.PI * 2
/** Range dial geometry matching `dash-dials.ts` (`RNG`). */
const RNG: Dial = { cx: 72, cy: 82, r: 54, start: TAU * .7, sweep: TAU * .6 }

/** Deterministic sub-pixel jitter in [-amp, +amp] CSS px, shaped like a capacitive touchpad trace. */
const jitter = (i: number, amp = .35) => (((i * 37) % 11) / 5 - 1) * amp

/** Feed a client-space trace through `toLocal` + `beginDrag` + `dragValue` on a 324 px TILE card. */
function runTrace(c: Control, pts: [number, number][], data: Record<string, number> = {}): number[] {
  const rect = { left: 10, top: 20, width: 324, height: 324 }, grid = { cols: 144, rows: 144 }
  const first = toLocal(pts[0][0], pts[0][1], rect, grid)
  const start = beginDrag(c, first.x, first.y, data)
  const out: number[] = []
  for (const [cx, cy] of pts) {
    const p = toLocal(cx, cy, rect, grid)
    out.push(dragValue(c, start, p)[c.key])
  }
  return out
}

/** Cell coordinates to CSS client coordinates on the same 324 px TILE card. */
const toClient = (x: number, y: number): [number, number] => [10 + ((x + .5) / 144) * 324, 20 + ((y + .5) / 144) * 324]

/** Count backward steps (drops exceeding `eps`) in a forward sequence. */
function reversals(xs: number[], eps = 1e-9): number {
  let bad = 0
  for (let i = 1; i < xs.length; i++) if (xs[i] < xs[i - 1] - eps) bad++
  return bad
}

export function gaugeDragChecks(assert: Assert) {
  const speedCtl = speedCard.controls![0]
  const rangeCtl = rangeCard.controls![0]
  const knobCtl = knobCard.controls![0]
  const sliderCtl = sliderCard.controls![0]

  // 1) Monotonic clockwise touchpad traces with sub-pixel jitter along SPEED and RANGE
  for (const [name, ctl, dial] of [['dash-speed', speedCtl, SPD], ['dash-range', rangeCtl, RNG]] as const) {
    const pts: [number, number][] = []
    const steps = 1000
    for (let i = 0; i <= steps; i++) {
      const f = .08 + (.84 * i) / steps
      const [x, y] = polar(dial.cx, dial.cy, dial.r, angleOf(dial, f))
      const [cx, cy] = toClient(x, y)
      pts.push([cx + jitter(i, .65), cy + jitter(i + 3, .65)])
    }
    const vals = runTrace(ctl, pts, { [ctl.key]: .08 })
    const back = reversals(vals)
    const litCounts = vals.map(v => dialArc(dial, 0, v)[1]?.sites?.length ?? 0)
    const litBack = reversals(litCounts, 0)
    assert(`${name}: monotonic touchpad drag with sub-pixel jitter never steps backwards`,
      back === 0 && litBack === 0 && vals[vals.length - 1] > .85,
      `${back} value reversals, ${litBack} lit-dot reversals, end=${vals[vals.length - 1].toFixed(3)}`)

    // Reverse drag: counter-clockwise with sub-pixel jitter never steps forwards
    const revVals = runTrace(ctl, [...pts].reverse(), { [ctl.key]: .92 })
    const fwd = reversals(revVals.map(v => -v))
    assert(`${name}: reverse touchpad drag with sub-pixel jitter never steps forwards`,
      fwd === 0 && revVals[revVals.length - 1] < .15,
      `${fwd} forward reversals, end=${revVals[revVals.length - 1].toFixed(3)}`)

    // Pointer stops right on a half-step boundary and jitters in place: value holds still
    const step = ctl.step ?? .01
    const boundary = (Math.floor(.5 / step) + .5) * step
    const [bx, by] = polar(dial.cx, dial.cy, dial.r, angleOf(dial, boundary))
    const [bcx, bcy] = toClient(bx, by)
    const stopPts: [number, number][] = []
    for (let i = 0; i < 40; i++) stopPts.push([bcx + (i & 1 ? .4 : -.4), bcy + (i & 1 ? -.4 : .4)])
    const stopped = runTrace(ctl, stopPts, { [ctl.key]: boundary - step })
    const flips = stopped.slice(1).filter((v, i) => v !== stopped[i]).length
    assert(`${name}: pointer stopped on a step boundary with touchpad jitter holds still`,
      flips === 0, `${flips} flips across 40 samples (${stopped.slice(0, 6).join(', ')})`)
  }

  // 2) Angle wrap near the ends of the arc, and centre dead zone during a drag
  for (const [name, ctl, dial] of [['dash-speed', speedCtl, SPD], ['dash-range', rangeCtl, RNG]] as const) {
    const dead = TAU - dial.sweep
    // Drag clockwise past max (1.0) across 6 o'clock in the dead zone
    const hiPts: [number, number][] = []
    for (let i = 0; i <= 40; i++) {
      const a = dial.start + dial.sweep * .75 + (dial.sweep * .25 + dead * .75) * (i / 40)
      hiPts.push(toClient(...polar(dial.cx, dial.cy, dial.r, a)))
    }
    const hiVals = runTrace(ctl, hiPts, { [ctl.key]: .75 })
    assert(`${name}: dragging past max into the dead zone stays at 1 and never wraps to 0`,
      reversals(hiVals) === 0 && hiVals[hiVals.length - 1] === 1,
      `min=${Math.min(...hiVals).toFixed(3)}, end=${hiVals[hiVals.length - 1].toFixed(3)}`)

    // Drag counter-clockwise past min (0.0) across 6 o'clock in the dead zone
    const loPts: [number, number][] = []
    for (let i = 0; i <= 40; i++) {
      const a = dial.start + dial.sweep * .25 - (dial.sweep * .25 + dead * .75) * (i / 40)
      loPts.push(toClient(...polar(dial.cx, dial.cy, dial.r, a)))
    }
    const loVals = runTrace(ctl, loPts, { [ctl.key]: .25 })
    assert(`${name}: dragging past min into the dead zone stays at 0 and never wraps to 1`,
      reversals(loVals.map(v => -v)) === 0 && loVals[loVals.length - 1] === 0,
      `max=${Math.max(...loVals).toFixed(3)}, end=${loVals[loVals.length - 1].toFixed(3)}`)

    // Drag from 0.2 up to 0.7, then brush through the centre: holds ~0.7 instead of jumping back to press value 0.2
    const ctrPts: [number, number][] = [
      toClient(...polar(dial.cx, dial.cy, dial.r, angleOf(dial, .2))),
      toClient(...polar(dial.cx, dial.cy, dial.r, angleOf(dial, .45))),
      toClient(...polar(dial.cx, dial.cy, dial.r, angleOf(dial, .7))),
      toClient(dial.cx + 2, dial.cy - 1),
      toClient(dial.cx - 1, dial.cy + 2),
    ]
    const ctrVals = runTrace(ctl, ctrPts, { [ctl.key]: .2 })
    assert(`${name}: passing near the centre mid-drag holds current value`,
      ctrVals[3] === ctrVals[2] && ctrVals[4] === ctrVals[2] && ctrVals[2] > .65,
      ctrVals.map(v => v.toFixed(3)).join(' -> '))
  }

  // 3) Shared control path: continuous knob, stepped slider and crank with sub-pixel jitter
  {
    // Continuous knob (ui-knob): drag right + up with sub-pixel jitter, then stop with jitter
    const pts: [number, number][] = []
    for (let i = 0; i <= 120; i++) {
      const x = 72 + (i / 120) * 80, y = 78 - (i / 120) * 60
      const [cx, cy] = toClient(x, y)
      pts.push([cx + jitter(i, .4), cy + jitter(i + 5, .4)])
    }
    const [sx, sy] = pts[pts.length - 1]
    for (let i = 0; i < 30; i++) pts.push([sx + (i & 1 ? .35 : -.35), sy + (i & 1 ? -.35 : .35)])
    const vals = runTrace(knobCtl, pts, { gain: .1 })
    // after the first upward jitter at the stop establishes the peak, all remaining oscillations hold still
    const stopFlips = vals.slice(123).filter((v, i) => v !== vals[122 + i]).length
    assert('ui-knob: continuous drag with sub-pixel jitter never steps backwards and holds still when stopped',
      reversals(vals) === 0 && stopFlips === 0 && vals[vals.length - 1] > .7,
      `${reversals(vals)} reversals, ${stopFlips} stop flips, end=${vals[vals.length - 1].toFixed(3)}`)

    // Stepped slider (ui-slider)
    const sPts: [number, number][] = []
    for (let i = 0; i <= 800; i++) {
      const [cx, cy] = toClient(6 + (132 * i) / 800, 51)
      sPts.push([cx + jitter(i, .65), cy + jitter(i + 2, .65)])
    }
    const sVals = runTrace(sliderCtl, sPts, { value: 0 })
    assert('ui-slider: stepped drag with sub-pixel jitter never steps backwards',
      reversals(sVals) === 0 && sVals[sVals.length - 1] >= .95,
      `${reversals(sVals)} reversals, end=${sVals[sVals.length - 1].toFixed(3)}`)

    // Stepped crank with jitter
    const crank: Control = { key: 'c', kind: 'crank', box: [22, 22, 100, 100], min: 0, max: 1, step: 1 / 24, label: 'C' }
    const cPts: [number, number][] = []
    for (let i = 0; i <= 1000; i++) {
      const a = (i / 1000) * TAU * .8
      const [cx, cy] = toClient(72 + 40 * Math.cos(a), 72 + 40 * Math.sin(a))
      cPts.push([cx + jitter(i, .65), cy + jitter(i + 4, .65)])
    }
    const cVals = runTrace(crank, cPts, { c: 0 })
    assert('crank: stepped drag with sub-pixel jitter never steps backwards',
      reversals(cVals) === 0 && cVals[cVals.length - 1] > .7,
      `${reversals(cVals)} reversals, end=${cVals[cVals.length - 1].toFixed(3)}`)
  }

  // 4) Springs: negative tau clamp (quantized clock vs unquantized set time) and direct-drag snap
  {
    const cs = criticalSpring(.4, .8, .6, .12, -.04)
    const us = underdampedSpring(.4, .8, .6, 2, .3, -.04)
    assert('springs: negative elapsed time clamps to 0 instead of stepping away from x0',
      cs.x === .4 && cs.v === .8 && us.x === .4 && us.v === .8,
      `critical=${cs.x.toFixed(4)}, underdamped=${us.x.toFixed(4)}`)

    // Simulate a 12 fps dash-range drag where DataSprings.set runs at live clock time and frames draw at quantized t
    const ds = new DataSprings(.12)
    ds.set({ soc: .2 }, 1)
    const sampled: number[] = []
    for (let i = 1; i <= 40; i++) {
      const now = 1 + i * .016
      ds.set({ soc: .2 + i * .015 }, now)
      sampled.push(ds.at(quantizeTime(now, 12).t).soc)
      sampled.push(ds.at(now).soc)
    }
    assert('DataSprings: monotonic drag sampled at quantized 12 fps and live clock never steps backwards',
      reversals(sampled) === 0 && sampled[sampled.length - 1] > .5,
      `${reversals(sampled)} reversals, end=${sampled[sampled.length - 1].toFixed(3)}`)

    // Direct-drag snap: a grabbed gauge takes over from the demo loop immediately
    const snapFn = (ds as unknown as { snap?: (t: Record<string, number>, now: number) => void }).snap
    let snappedOk = false
    if (typeof snapFn === 'function') {
      const ds2 = new DataSprings(.12)
      ds2.set({ drive: 1, speed: .4 }, 0)
      snapFn.call(ds2, { drive: 0, speed: .2 }, 1)
      const at1 = ds2.at(1)
      snappedOk = at1.drive === 0 && at1.speed === .2
    }
    assert('DataSprings.snap: hands control over immediately with zero velocity', snappedOk)
  }

  // 5) DotCanvas reads DataSprings on the live clock and snaps active drag keys (its live frames in useLiveFrames.ts,
  //    the spring transient's start in useTransients.ts)
  {
    const live = readFileSync('src/components/useLiveFrames.ts', 'utf8'), transients = readFileSync('src/components/useTransients.ts', 'utf8')
    assert('DotCanvas: live springs read sharedClock().time() instead of quantized frame t',
      /springsRef\.current\.at\(sharedClock\(\)\.time\(\)\)/.test(live))
    assert('DotCanvas: active drags snap their spring keys',
      /input\.dragKeys\.current/.test(transients) && /springs\.set\(target,\s*now,\s*drag\.size/.test(transients))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  gaugeDragChecks(assert)
  done('gauge drag checks passed')
}
