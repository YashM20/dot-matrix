/**
 * PHYSICS · 05 PIT: dot sprites with a spatial hash; grab one and throw it. Pours in, plays, drains out each loop.
 */
import { createParticles, createWorld, nearestParticle, particlesSize, particlesStep, P_DYNAMIC, P_OFF, P_STATIC, setParticle, worldAt, type StepInput } from '../../engine/physics'
import { hash01 } from '../../engine/math'
import type { Tone } from '../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../types'
import { BODY_BOTTOM, T, TILT, clamp, frameOf, hint, mainThread, prepareWorld, siteLayers, tile, touch, type Pt, type Site } from './physics-kit'

// ── 05 PIT ──────────────────────────────────────────────────────────────────
// 45 dot sprites in four sizes. They pour in from above, the autopilot throws two and shakes the pit, then
// the floor opens and they drain; in a live pit the drained ones pour back in. Grab one, throw it.
const BALLS: [number, Tone][] = [[9, 'value'], ...Array.from({ length: 6 }, (): [number, Tone] => [6.2, 'idle']),
  ...Array.from({ length: 14 }, (): [number, Tone] => [4.4, 'mid']), ...Array.from({ length: 30 }, (): [number, Tone] => [3.2, 'faint'])]
const NB = BALLS.length, PIT_PTR = NB
const pitR = new Float32Array(NB + 1); BALLS.forEach(([r], i) => { pitR[i] = r }); pitR[PIT_PTR] = 5
const PIT_FLOOR = BODY_BOTTOM
export const pit = createParticles({ n: NB + 1, radius: pitR, bounds: [2, -400, 142, PIT_FLOOR], restitution: .4, bounce: .3, friction: .85, g: 240, iterations: 3 })
export const P_GRAB = particlesSize(pit), P_DT = 1 / 60, P_PERIOD = 16, P_LEN = Math.round(P_PERIOD / P_DT)
const queue = (i: number): Pt => [10 + hash01(i, 1) * 124, -8 - i * 5.5]
let pitGrab = -1
const held = (i: number) => i === pitGrab
const throwBall = (s: Float32Array, i: number, vx: number, vy: number) => setParticle(pit, s, i, s[pit.X + i], s[pit.Y + i], vx, vy, P_DT)
function pitStep(s: Float32Array, n: number, inp: StepInput) {
  const cyc = n % P_LEN, tau = cyc * P_DT, auto = inp.quiet > 3
  if (cyc === 0) for (let i = 0; i < NB; i++) if (inp.live < 0 || s[pit.Y + i] > 150) { const [x, y] = queue(i); setParticle(pit, s, i, x, y, 0, 30, P_DT) }
  if (auto && cyc === Math.round(5 / P_DT)) throwBall(s, 0, -110, -300)
  if (auto && cyc === Math.round(8.5 / P_DT)) throwBall(s, 1, 140, -280)
  if (auto && cyc === Math.round(11.5 / P_DT)) for (let i = 0; i < NB; i++) throwBall(s, i, (hash01(i, n) - .5) * 60, -60 - 80 * hash01(i, n, 1))
  if (inp.kick) throwBall(s, 0, (hash01(n) - .5) * 200, -320)
  pit.bounds[3] = auto && tau >= 13.2 ? 1e5 : PIT_FLOOR
  pitGrab = s[P_GRAB]
  const p0 = inp.pointers[0]
  if (!p0 || !p0.down) pitGrab = -1
  else if (pitGrab < 0) pitGrab = nearestParticle(pit, s, p0.x, p0.y, 6)
  s[pit.K + PIT_PTR] = P_OFF
  if (p0 && pitGrab < 0) { s[pit.X + PIT_PTR] = s[pit.PX + PIT_PTR] = p0.x; s[pit.Y + PIT_PTR] = s[pit.PY + PIT_PTR] = p0.y; s[pit.K + PIT_PTR] = P_STATIC }
  if (pitGrab >= 0 && p0) {
    // held: follows the hand; its implied velocity is the hand's, so letting go throws it
    const i = pitGrab, x = s[pit.X + i] + (p0.x - s[pit.X + i]) * .5, y = s[pit.Y + i] + (p0.y - s[pit.Y + i]) * .5
    setParticle(pit, s, i, x, y, clamp(p0.vx, -400, 400), clamp(p0.vy, -400, 400), P_DT)
  }
  particlesStep(pit, s, P_DT, inp.gx, inp.gy, held)
  s[P_GRAB] = pitGrab
}
export const pitWorld = createWorld({
  size: P_GRAB + 2, dt: P_DT, lead: 4, period: P_PERIOD, every: 30, maxSteps: 1200, idle: Infinity, maxLiveSteps: 6,
  init: s => { for (let i = 0; i < NB; i++) { const [x, y] = queue(i); setParticle(pit, s, i, x, y, 0, 30, P_DT, P_DYNAMIC) } s[pit.K + PIT_PTR] = P_OFF; s[P_GRAB] = -1 },
  step: pitStep, blend: () => {},
})
/** Site size for a disc of radius r cells (a full card dot is ~.95 of the pitch). */
const discSize = (r: number) => (2 * r) / .95
export const physicsPit: WidgetPreset = {
  id: 'phys-pit', name: 'Physics Pit', label: 'PIT', numbered: true, ...tile, controls: touch('pit', 'Throw a dot'), defaults: { ...TILT },
  prepare: prepareWorld(pitWorld),
  layers: ctx => {
    mainThread()
    const s = worldAt(pitWorld, ctx.t, frameOf(ctx, 'pit'), pureDraw(ctx), !ctx.reducedMotion), sites: Site[] = [], grab = s[P_GRAB]
    for (let i = 0; i < NB; i++) {
      const x = s[pit.X + i], y = s[pit.Y + i], r = pitR[i]
      if (y < 10 - r || y > 144 + r) continue
      sites.push({ x, y, size: discSize(r), tone: BALLS[i][1] })
    }
    return [
      ...siteLayers(sites, .1), ...(grab >= 0 ? [layer(T.dotRing(s[pit.X + grab], s[pit.Y + grab], pitR[grab] + 3, { spacing: 2.6, size: 1 }), 'faint')] : []),
      ...hint(pitWorld, s, 'THROW'),
    ]
  },
}
