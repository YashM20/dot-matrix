/**
 * PHYSICS · 04 JELLY: a shape-matched soft body with eyes; poke it, grab and stretch it.
 */
import { PBD } from '../creditSources'
import { createSoft, createWorld, softFrame, softInit, softNearest, softSize, softStep, worldAt, type StepInput } from '../../engine/physics'
import type { Field, Tone } from '../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../types'
import { T, TILT, blendHead, clamp, frameOf, hint, mainThread, tile, touch, type Pt } from './physics-kit'

// ── 04 JELLY ────────────────────────────────────────────────────────────────
// A 40-particle ring with shape matching (rotation + some squash) and an area constraint. It hops, gets
// poked from the side and pressed from above; a hand pokes it, a press grabs and stretches it.
const FLOOR = 128
export const soft = createSoft({ count: 40, cx: 72, cy: 100, rx: 34, ry: 25, flat: .45, stiffness: .16, squash: .45, pressure: .6, perimeter: .5, iterations: 4, g: 240, bounds: [4, 14, 140, FLOOR], friction: .85 })
export const J_REST = FLOOR - Math.max(...soft.qy), J_GRAB = softSize(soft), J_DT = 1 / 60, J_PERIOD = 8
const pokeA = { x: 0, y: 0, r: 0 }, pokeB = { x: 0, y: 0, r: 0 }, pokes: { x: number; y: number; r: number }[] = [], jGrab = { p: 0, x: 0, y: 0 }
const hop = (s: Float32Array, up: number) => { for (let i = 0; i < soft.n; i++) s[soft.PY + i] = s[soft.Y + i] + up }
function jellyStep(s: Float32Array, n: number, inp: StepInput) {
  const tau = (n * J_DT) % J_PERIOD
  pokes.length = 0
  if (inp.quiet > 3) {
    if (Math.abs(tau - .6) < J_DT / 2) hop(s, 2.3)
    if (tau >= 3.6 && tau < 4.6) { const k = Math.sin(Math.PI * (tau - 3.6)); pokeA.x = 152 - 44 * k; pokeA.y = 112; pokeA.r = 10; pokes.push(pokeA) }
    if (tau >= 6 && tau < 6.9) { const k = Math.sin((Math.PI * (tau - 6)) / .9); pokeA.x = 72; pokeA.y = 38 + 30 * k; pokeA.r = 16; pokes.push(pokeA) }
  }
  if (inp.kick) hop(s, 2.3)
  let grab = s[J_GRAB]
  const p0 = inp.pointers[0]
  if (!p0 || !p0.down) grab = -1
  else if (grab < 0) grab = softNearest(soft, s, p0.x, p0.y, 10)
  if (p0 && grab < 0) { pokeB.x = p0.x; pokeB.y = p0.y; pokeB.r = 6; pokes.push(pokeB) }
  if (grab >= 0 && p0) { jGrab.p = grab; jGrab.x = p0.x; jGrab.y = p0.y }
  softStep(soft, s, J_DT, { gx: inp.gx, gy: inp.gy, pokes, grab: grab >= 0 ? jGrab : undefined })
  s[J_GRAB] = grab
}
export const jellyWorld = createWorld({
  size: J_GRAB + 2, dt: J_DT, lead: .3, period: J_PERIOD, seam: .8, every: 30, maxSteps: 900, maxLiveSteps: 6,
  init: s => { softInit(soft, s, 72, J_REST); s[J_GRAB] = -1 }, step: jellyStep, blend: blendHead(J_GRAB),
})
// raster on a 3-cell lattice under the label (the rim on the same pitch): value + tone per lattice cell, rebuilt per frame
const JL = 3, JOY = 12, JC = 48, JR = 44
/** The eye shine as one dot: the centroid of the cells it covers this frame, and how many. */
const shine = { x: 0, y: 0, n: 0 }
const jVal = new Float32Array(JC * JR), jTone = new Int8Array(JC * JR), jIn = new Uint8Array(JC * JR), xs = new Float64Array(64)
const J_TONES: Tone[] = ['faint', 'mid', 'idle', 'value']
function jellyRaster(s: Float32Array, t: number): [number, number] {
  jVal.fill(0); jIn.fill(0); shine.x = shine.y = shine.n = 0
  const { n, X, Y } = soft, f = softFrame(soft, s), cs = Math.cos(f.angle), sn = Math.sin(f.angle)
  let y0 = Infinity, y1 = -Infinity, x0 = Infinity, x1 = -Infinity
  for (let i = 0; i < n; i++) { y0 = Math.min(y0, s[Y + i]); y1 = Math.max(y1, s[Y + i]); x0 = Math.min(x0, s[X + i]); x1 = Math.max(x1, s[X + i]) }
  const blink = (t % 3.3) > 3.12 ? .15 : 1
  const r0 = Math.max(0, Math.ceil((y0 - JOY + .5) / JL - .5)), r1 = Math.min(JR - 1, Math.floor((y1 - JOY + .5) / JL - .5))
  for (let r = r0; r <= r1; r++) {
    const y = JOY + (r + .5) * JL - .5
    let m = 0
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const yi = s[Y + i], yj = s[Y + j]
      if ((yi > y) !== (yj > y) && m < xs.length) xs[m++] = s[X + i] + ((y - yi) * (s[X + j] - s[X + i])) / (yj - yi)
    }
    for (let a = 1; a < m; a++) { const v = xs[a]; let b = a - 1; while (b >= 0 && xs[b] > v) { xs[b + 1] = xs[b]; b-- } xs[b + 1] = v }
    for (let q = 0; q + 1 < m; q += 2) {
      const c0 = Math.max(0, Math.ceil((xs[q] + .5) / JL - .5)), c1 = Math.min(JC - 1, Math.floor((xs[q + 1] + .5) / JL - .5))
      for (let c = c0; c <= c1; c++) {
        const x = (c + .5) * JL - .5, dx = x - f.cx, dy = y - f.cy
        const lx = (cs * dx + sn * dy) / soft.rx, ly = (-sn * dx + cs * dy) / soft.ry
        // eyes: void holes in the body frame; they blink every 3.3 s
        const i = r * JC + c, ex = Math.abs(lx) - .33, ey = (ly + .12) / (.2 * blink)
        jIn[i] = 1
        if ((ex / .11) ** 2 + ey * ey < 1) continue
        const hl = ((lx + .42) / .2) ** 2 + ((ly + .5) / .13) ** 2
        // the shine is one dot drawn over the body (below), at the centroid of the cells it would light
        if (hl < 1) { shine.x += x; shine.y += y; shine.n++ }
        let tone = 1, v = clamp(.62 - .3 * ly, .35, .95)
        if (ly > .5) { tone = 0; v = .7 }
        jVal[i] = v; jTone[i] = tone
      }
    }
  }
  // the body cells under the shine dot stay empty, so no lattice dot hides half under it
  if (shine.n) {
    const sx = shine.x / shine.n, sy = shine.y / shine.n
    for (let r = r0; r <= r1; r++) for (let c = 0; c < JC; c++) if (Math.hypot((c + .5) * JL - .5 - sx, JOY + (r + .5) * JL - .5 - sy) < 3.2) jVal[r * JC + c] = 0
  }
  // the rim: body cells with a 4-neighbour outside the body (one lattice cell ≈ 2 card cells, a soft glassy edge)
  for (let r = r0; r <= r1; r++) for (let c = 0; c < JC; c++) {
    const i = r * JC + c
    if (!jIn[i] || !jVal[i]) continue
    if (c === 0 || c === JC - 1 || r === 0 || r === JR - 1 || !jIn[i - 1] || !jIn[i + 1] || !jIn[i - JC] || !jIn[i + JC]) { jTone[i] = 2; jVal[i] = .9 }
  }
  return [x0, x1]
}
const jellyField: Field = (u, v) => jVal[Math.round(v * (JR - 1)) * JC + Math.round(u * (JC - 1))]
const jellyToneOf = (_: number, u: number, v: number): Tone => J_TONES[jTone[Math.round(v * (JR - 1)) * JC + Math.round(u * (JC - 1))]]
export const physicsJelly: WidgetPreset = {
  id: 'phys-jelly', name: 'Physics Jelly', label: 'JELLY', numbered: true, ...tile, controls: touch('jelly', 'Poke the jelly'), defaults: { ...TILT },
  credit: PBD,
  layers: ctx => {
    mainThread()
    const s = worldAt(jellyWorld, ctx.t, frameOf(ctx, 'jelly'), pureDraw(ctx), !ctx.reducedMotion), [x0, x1] = jellyRaster(s, ctx.t)
    let bottom = -Infinity
    for (let i = 0; i < soft.n; i++) bottom = Math.max(bottom, s[soft.Y + i])
    // contact shadow: the floor under the jelly lights up, narrowing as it leaves the floor
    const lift = clamp(1 - (FLOOR - bottom) / 30, 0, 1), cx = (x0 + x1) / 2, half = ((x1 - x0) / 2) * (.3 + .6 * lift)
    const floor: Pt[] = [], contact: Pt[] = []
    for (let x = 2; x <= 142; x += 3) (Math.abs(x - cx) < half ? contact : floor).push([x, FLOOR + 4])
    return [
      { field: jellyField, lattice: JL, origin: [0, JOY], toneOf: jellyToneOf },
      layer(T.dots(floor, .9), 'faint'), layer(T.dots(contact, 1.3), 'mid'),
      ...(shine.n ? [layer(T.dots([[shine.x / shine.n, shine.y / shine.n]], 4.2), 'value')] : []),
      ...hint(jellyWorld, s, 'POKE'),
    ]
  },
}
