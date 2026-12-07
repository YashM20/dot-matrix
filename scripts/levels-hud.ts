/**
 * LOCK-ON checks (#462, src/widgets/boards/levels-hud*.ts):
 * - The attract loop is a pure function of t (any visit order, t and t + the loop bit-equal); it locks and fires on
 *   every 6 s cycle.
 * - The one red: lit only while a lock holds, and only on the brackets (at most one bracket's worth of dots).
 * - The drones' clearings never touch over the loop, and the still frame shows one clean lock.
 * - The corner readouts stay clear of the eye's ring, the city stays inside the eye, the lock time stops at 9.9.
 * - The fast city bake (it marches only where a tower can lean) matches the full march.
 * - Play: hovering steers the reticle; holding on a drone locks it after three clicks, releasing fires (the drone goes,
 *   two energy steps go), holding off target never locks, a quick tap marks the nearest drone and the lock runs by
 *   itself, the held keys steer, 15 s idle hands back to the attract loop (a moving hover counts as input), a t = 0
 *   probe changes nothing.
 * - Reduced motion: one locked still; a press starts play and the card declares `playing`.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load).
 * Called from verify.ts (`lockChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/levels-hud.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { Pointer } from '../src/engine/context'
import type { DotInstance, Layer } from '../src/engine/types'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import { CYCLE, LOOP, STILL_T, attractFrame, lockMode, lockState, lvLock as card, resetLock, targetAt } from '../src/widgets/boards/levels-hud'
import { bakeCity } from '../src/widgets/boards/levels-hud-city'
import { AIR, EYE, energyCorner, eyeLayer, headingCorner, heldText, lockCorner, ringLayers, targetCorner } from '../src/widgets/boards/levels-hud-draw'
import { fmtLoaded, medianLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const draw = withChrome(card), red = dot480.dotActive, pitch = card.grid.pitch ?? 2.25
// a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
const ctxOf = (t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: card.grid, ...extra, data: { ...card.defaults, ...extra.data } })
const frame = (t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampleLayers(draw(ctxOf(t, extra)), card.grid, card.style, dot480)
const hash = (d: DotInstance[]) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
const reds = (d: DotInstance[]) => d.filter(x => x.color === red && x.r > 0 && x.opacity > 0)
const ptr = (x: number, y: number, down: boolean, t: number): Pointer => ({ id: 1, x, y, inside: true, down, tDown: t, tUp: 0, vx: 0, vy: 0, pressure: down ? 1 : 0 })

export function lockChecks(assert: Assert): void {
  // ── attract: pure, seamless, locks and fires each cycle ──
  resetLock()
  const h = (t: number) => hash(frame(t))
  const a = h(7.3), mixed = [h(2), h(19.5), h(7.3), h(7.3 + LOOP)]
  resetLock()
  assert('lock: an attract frame depends on t only (any visit order, and t + the loop)', mixed[2] === a && mixed[3] === a && h(7.3) === a && mixed[0] !== a)
  let lockedCycles = 0, fired = 0, redOff = 0, most = 0
  for (let c = 0; c < LOOP / CYCLE; c++) {
    let locked = false, fire = false
    for (let p = 0; p < CYCLE; p += .1) {
      const t = c * CYCLE + p, f = attractFrame(t), r = reds(frame(t)).length
      if (f.locked) locked = true
      if (f.burst) fire = true
      if (!f.locked && r) redOff++
      most = Math.max(most, r)
    }
    if (locked) lockedCycles++
    if (fire) fired++
  }
  assert('lock: every attract cycle locks on a drone and fires', lockedCycles === LOOP / CYCLE && fired === LOOP / CYCLE, `${lockedCycles} locks, ${fired} bursts in ${LOOP / CYCLE} cycles`)
  assert('lock: red only while the lock holds, and only one set of brackets', redOff === 0 && most > 0 && most <= 28, `${redOff} red frames off lock, at most ${most} red dots`)

  // the drones keep their clearings apart over the whole loop, so the plane never crosses a locking drone
  let gap = Infinity, when = 0
  for (let t = 0; t < LOOP; t += .05) for (let i = 0; i < 3; i++) for (let j = i + 1; j < 3; j++) {
    const a = targetAt(i, t), b = targetAt(j, t), d = Math.hypot(a.x - b.x, a.y - b.y) - AIR[a.kind] - AIR[b.kind]
    if (d < gap) { gap = d; when = t }
  }
  assert('lock: no two drone clearings ever touch over the loop', gap >= 0, `closest clearings ${gap.toFixed(1)} cells apart (t ${when.toFixed(2)})`)
  // the still: one drone locked in the eye, every other drone clear of its clearing and its brackets
  const st = attractFrame(STILL_T), lk = st.targets[st.sel]
  const clean = !!lk && st.locked && Math.hypot(lk.x - EYE.x, lk.y - EYE.y) + 13 <= EYE.r && st.targets.every((o, i) => !o || i === st.sel || Math.hypot(o.x - lk.x, o.y - lk.y) >= AIR[lk.kind] + AIR[o.kind])
  assert('lock: the still frame shows one clean lock (one drone in the brackets, the others apart)', clean, lk ? `${lk.kind} at ${lk.x.toFixed(0)}, ${lk.y.toFixed(0)}` : 'nothing selected')

  // ── layout: the corners stay off the ring, the city inside the eye ──
  const out = (ls: Layer[]) => sampleLayers(ls, card.grid, card.style, dot480).filter(d => d.r > 0 && d.opacity > 0)
  const corners = out([...headingCorner(359), ...targetCorner('wing', 999), ...targetCorner(null, 0), ...energyCorner(5), ...lockCorner('LOCK', 3, 9.9), ...lockCorner('SCAN', 0, null)])
  const ring = out(ringLayers(0))
  let near = Infinity
  for (const c of corners) for (const q of ring) near = Math.min(near, Math.hypot(c.x - q.x, c.y - q.y) / pitch)
  assert('lock: the corner readouts stay clear of the compass ring (3 cells of air)', near >= 3, `nearest ${near.toFixed(1)} cells`)
  const city = out([eyeLayer(attractFrame(5).view)])
  const far = Math.max(...city.map(d => Math.hypot(d.x / pitch - .5 - EYE.x, d.y / pitch - .5 - EYE.y)))
  assert('lock: the city stays inside the bezel', far <= EYE.inner - 1, `farthest city dot ${far.toFixed(1)} cells out`)
  // the bake marches only near the towers: it must match a march at every site
  let same = 0
  const views = [0, 3.1, 7.7, 12.2, 17.9, 21.4].map(s => attractFrame(s).view), fast = new Float32Array(144 * 144), full = new Float32Array(144 * 144)
  for (const v of views) {
    bakeCity(v, 1, 144, EYE.x, EYE.y, EYE.r, fast); bakeCity(v, 1, 144, EYE.x, EYE.y, EYE.r, full, true)
    if (fast.every((x, i) => x === full[i])) same++
  }
  assert('lock: the city bake (marching only near towers) matches a march at every site', same === views.length, `${same} of ${views.length} views`)
  const lockAt = (s: number) => hash(out(lockCorner('LOCK', 3, s)))
  assert('lock: the lock time shows at most 9.9 (at ten seconds and past)', heldText(10) === '9.9' && heldText(12.34) === '9.9' && heldText(3.21) === '3.2' && lockAt(12.3) === lockAt(9.9) && lockAt(9.9) !== lockAt(9.8), `10 → ${heldText(10)}, 12.34 → ${heldText(12.34)}`)

  // ── play: hover steers, hold locks, release fires ──
  resetLock()
  frame(1)
  const g0 = targetAt(0, 1.05)
  frame(1.05, { pointers: [ptr(g0.x, g0.y, true, 1.05)] })
  assert('lock: a press on the card starts play', lockMode() === 'play')
  let t = 1.05
  for (let i = 0; i < 45; i++) { t += 1 / 30; const g = targetAt(0, t); frame(t, { pointers: [ptr(g.x, g.y, true, 1.05)] }) }
  const held = lockState()
  assert('lock: holding on a drone locks it after three clicks', held.sel === 0 && held.prog >= 1.2, `sel ${held.sel}, ${held.prog.toFixed(2)} s held`)
  t += 1 / 30
  const before = lockState().energy
  frame(t, { pointers: [ptr(targetAt(0, t).x, targetAt(0, t).y, false, 1.05)] })
  const after = lockState()
  assert('lock: releasing a held lock fires: the drone goes and two energy steps with it', after.dead[0] > t && after.energy === before - 2 && after.sel !== 0, `energy ${before} → ${after.energy}`)
  // off target: hold on an empty corner of the eye
  for (let i = 0; i < 60; i++) { t += 1 / 30; frame(t, { pointers: [ptr(EYE.x - 30, EYE.y + 30, true, t - i / 30)] }) }
  assert('lock: holding off any drone never locks', lockState().prog < .3, `${lockState().prog.toFixed(2)} s`)
  t += 1 / 30; frame(t, { pointers: [] })
  // a tap marks the drone nearest the tap, and the lock runs by itself
  const g1 = targetAt(1, t)
  frame(t + 1 / 30, { pointers: [ptr(g1.x + 3, g1.y + 3, true, t + 1 / 30)] })
  frame(t + 2 / 30, { pointers: [{ ...ptr(g1.x + 3, g1.y + 3, false, t + 1 / 30), up: true }] })
  t += 2 / 30
  for (let i = 0; i < 45; i++) { t += 1 / 30; frame(t) }
  const m = lockState()
  assert('lock: a quick tap marks the nearest drone and the lock runs on its own', m.marked && m.sel === 1 && m.prog >= 1.2, `sel ${m.sel}, marked ${m.marked}, ${m.prog.toFixed(2)} s`)
  // the held keys steer the reticle
  const r0 = lockState()
  frame(t + 1 / 30, { data: { aim: .5, aimY: .5 } })
  resetLock(); frame(40); frame(40.03, { data: { kright: 1 } })
  const k0 = lockState().rx
  for (let i = 2; i < 20; i++) frame(40 + i / 30, { data: { kright: 1 } })
  assert('lock: the held keys steer the reticle', lockMode() === 'play' && lockState().rx > k0 + 8, `${k0.toFixed(1)} → ${lockState().rx.toFixed(1)} (was ${r0.rx.toFixed(1)})`)
  frame(0)
  assert('lock: a t = 0 probe while the clock runs leaves the game alone', lockMode() === 'play')
  frame(41); frame(57)
  assert('lock: 15 s without input hands the card back to the attract loop', lockMode() === 'attract')
  // a hover that moves is input: it keeps the game going; a hover that stays still lets it go back
  resetLock(); frame(60); frame(60.03, { data: { kright: 1 } })
  const hover = (s: number, x: number) => frame(60 + s, { pointers: [ptr(EYE.x + x, EYE.y, false, 0)] })
  for (let s = 1; s <= 20; s++) hover(s, s % 2 ? 6 : -6)
  const awake = lockMode() === 'play'
  for (let s = 21; s <= 37; s++) hover(s, -6)
  assert('lock: a moving hover resets the 15 s idle timer, a still one does not', awake && lockMode() === 'attract', `after 20 s of hover: ${awake ? 'play' : 'attract'}, after 17 s still: ${lockMode()}`)

  // ── reduced motion ──
  resetLock()
  const still = [3, 11, 20].map(s => frame(s, { reducedMotion: true }))
  assert('lock: reduced motion holds one still frame, locked (its red shows)', still.every(s => hash(s) === hash(still[0])) && reds(still[0]).length > 0 && attractFrame(STILL_T).locked)
  frame(21, { reducedMotion: true, data: { lock: 1 } })
  assert('lock: under reduced motion a press starts play and the card declares `playing`', lockMode() === 'play' && card.playing?.() === true)
  resetLock()

  // ── frame time ──
  for (let i = 0; i < 20; i++) frame(i * .21)
  const r = medianLoaded(i => frame(1.5 + i * .37).length, 15)
  assert('lock: a frame (layers + sample) in ≤ 4 ms (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  resetLock()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('lock')
  lockChecks(assert)
  done()
}
