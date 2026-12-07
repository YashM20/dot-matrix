/**
 * PINBALL checks (#463):
 * - Swept collisions: hundreds of balls fired at the top speed from all over the table, flippers flailing, never end
 *   a step inside a bumper, a slingshot, a flipper, behind a wall or across the plunger lane's wall; a ball dropped
 *   hard onto a flipper as it swings never passes through it.
 * - Flipper feel: a flip from the middle of the bat sends the ball past the bumpers; a held flipper cradles the ball.
 * - The plunger: a full pull clears the gate into the playfield, a weak one falls back onto the plunger; the gate is
 *   one way.
 * - The game: a seed plus the buttons replays bit for bit, three drains end it, the autopilot finishes its games and
 *   never stalls; hits put their words on the score display and a drain pays the bonus lamps.
 * - The card: the attract loop is a pure function of t and its still shows the ball in play; under reduced motion a
 *   press starts a game that asks for the clock; two fingers hold both flippers; a tap between frames still flips;
 *   20 s idle hands back to the attract loop.
 * Called from verify.ts (`pinballChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/pinball.ts`.
 */
import type { Pointer } from '../src/engine/context'
import { rngFrom } from '../src/game/rng'
import { pinBot } from '../src/game/pinball/bot'
import { BALLS, BONUS_EACH, DT, LEFT, PLUNGE, RIGHT, SWEEP, newPin, onPlunger, pinHash, saying, step, type Pin } from '../src/game/pinball/sim'
import { ARCH, BALL_R, BUMPERS, BUMPER_R, FLIP, LANE_TOP, LANE_X, LEFT_X, PIVOTS, RIGHT_X, SEGS, SLINGS, tipOf, type Pt } from '../src/game/pinball/table'
import { LOOP, STILL_T, attractAt, pinGame, pinMode, pinPlaying, pinballCard, resetPinball } from '../src/widgets/boards/arcade-pinball'
import { withChrome, type WidgetContext } from '../src/widgets/types'
import type { Assert } from './lib/check'
import { fmtLoaded, medianLoaded } from './lib/load'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'

const archY = (x: number) => ARCH.cy - ARCH.ry * Math.sqrt(Math.max(0, 1 - ((x - ARCH.cx) / ARCH.rx) ** 2))
const inTri = ([a, b, c]: [Pt, Pt, Pt], x: number, y: number) => {
  const s = (p: Pt, q: Pt) => (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])
  const s1 = s(a, b), s2 = s(b, c), s3 = s(c, a)
  return (s1 > 0 && s2 > 0 && s3 > 0) || (s1 < 0 && s2 < 0 && s3 < 0)
}
/** Signed distance of the ball from flipper `side`'s centre line (+ above), and its distance along it (0 to 1). */
function flipSide(s: Pin, side: number): [number, number] {
  const [px, py] = PIVOTS[side], [tx, ty] = tipOf(side, s.fa[side]), dx = tx - px, dy = ty - py, l = Math.hypot(dx, dy)
  const f = ((s.x - px) * dx + (s.y - py) * dy) / (l * l), cross = (dx * (s.y - py) - dy * (s.x - px)) / l
  return [side ? cross : -cross, f]
}
/** What solid the ball's centre is inside, or ''. `lane` is the side of the lane wall it was on. */
function inside(s: Pin): string {
  if (s.drain >= 0) return ''
  if (s.x < LEFT_X || s.x > RIGHT_X) return 'outer wall'
  if (s.y < archY(s.x) - .3) return 'arch'
  for (const [cx, cy] of BUMPERS) if (Math.hypot(s.x - cx, s.y - cy) < BUMPER_R + BALL_R - .6) return 'bumper'
  for (const t of SLINGS) if (inTri(t, s.x, s.y)) return 'slingshot'
  for (let side = 0; side < 2; side++) {
    const [d, f] = flipSide(s, side)
    if (f > 0 && f < 1 && Math.abs(d) < FLIP.r0 + (FLIP.r1 - FLIP.r0) * f - .3) return 'flipper'
  }
  return ''
}
/** Distance from (x, y) to the nearest static surface. */
const clearance = (x: number, y: number) => Math.min(...SEGS.map(({ a: [ax, ay], b: [bx, by] }) => {
  const dx = bx - ax, dy = by - ay, f = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy)))
  return Math.hypot(x - ax - dx * f, y - ay - dy * f)
}))
const at = (seed: number, x: number, y: number, vx: number, vy: number): Pin => Object.assign(newPin(seed), { x, y, vx, vy, trail: [] })

export function pinballChecks(assert: Assert): void {
  // ── swept collisions: fire at full speed from everywhere, flippers flailing ──
  const rand = rngFrom(463)
  let shots = 0, bad = ''
  const lane = (s: Pin) => (s.y > LANE_TOP + 3 ? (s.x > LANE_X ? 1 : 0) : -1)
  while (shots < 600) {
    const s = at(1, 6 + rand() * 132, 20 + rand() * 120, 0, 0)
    if (inside(s) || lane(s) === 1 || clearance(s.x, s.y) < BALL_R + .5 || Math.hypot(s.x - PIVOTS[0][0], s.y - PIVOTS[0][1]) < 24 || Math.hypot(s.x - PIVOTS[1][0], s.y - PIVOTS[1][1]) < 24) continue
    const a = rand() * Math.PI * 2
    s.vx = 440 * Math.cos(a); s.vy = 440 * Math.sin(a); shots++
    let side = lane(s), buttons = 0
    for (let f = 0; f < 120 && s.drain < 0 && !bad; f++) {
      if (f % 5 === 0) buttons = Math.floor(rand() * 4)
      step(s, buttons)
      const now = lane(s), what = inside(s) || (side >= 0 && now >= 0 && now !== side ? 'plunger lane wall' : '')
      if (what) bad = `shot ${shots} at frame ${f}: ${what} (${s.x.toFixed(1)}, ${s.y.toFixed(1)})`
      if (now >= 0) side = now
    }
    if (bad) break
  }
  assert('pinball: 600 balls at top speed with the flippers flailing never end a step inside a bumper, slingshot, flipper or wall', !bad, bad || `${shots} shots, sweep ${SWEEP} of the radius`)
  // a ball dropped hard onto each flipper as it swings up stays on the near side of the bat
  let through = ''
  for (let side = 0; side < 2 && !through; side++) for (const f of [.15, .4, .65, .9]) for (const v of [120, 280, 440]) {
    const [tx, ty] = tipOf(side, FLIP.rest, FLIP.len * f), s = at(2, tx, ty - BALL_R - FLIP.r0 - 1.5, 0, v)
    // through = above the bat one step, below it the next, inside its length
    let was = flipSide(s, side)[0]
    for (let k = 0; k < 40 && s.drain < 0; k++) {
      step(s, side ? RIGHT : LEFT)
      const [d, along] = flipSide(s, side)
      if (along > .05 && along < .95 && was > 0 && d < 0) { through = `side ${side} at ${f} of the bat, ${v} cells/s, frame ${k}`; break }
      was = d
    }
  }
  assert('pinball: a ball dropped onto a swinging flipper at up to top speed never passes through the bat', !through, through)

  // ── flipper feel ──
  const shot = (f: number) => {
    const [tx, ty] = tipOf(0, FLIP.rest, FLIP.len * f), s = at(3, tx, ty - BALL_R - 3, 0, 0)
    let up = 0, flipped = false
    for (let k = 0; k < 40 && s.drain < 0; k++) {
      flipped ||= flipSide(s, 0)[0] < BALL_R + FLIP.r0 + .8
      step(s, flipped ? LEFT : 0)
      up = Math.max(up, -s.vy)
    }
    return up
  }
  // 250 cells/s up the slope climbs about 145 rows: past the bumpers to the top lanes
  const ups = [.45, .65, .85].map(shot)
  assert('pinball: a flip from the middle of the bat to its tip sends the ball up the table fast enough to reach the top lanes', ups.every(u => u > 250), ups.map(u => u.toFixed(0)).join(', ') + ' cells/s')
  {
    const s = at(4, 52, 112, 0, 0)
    let k = 0
    for (; k < 240; k++) step(s, LEFT)
    assert('pinball: a held flipper cradles the ball (it comes to rest on the bat)', s.drain < 0 && Math.hypot(s.vx, s.vy) < 5 && flipSide(s, 0)[0] > 0, `speed ${Math.hypot(s.vx, s.vy).toFixed(1)} at (${s.x.toFixed(0)}, ${s.y.toFixed(0)})`)
  }

  // ── plunger and gate ──
  {
    const s = newPin(5)
    for (let k = 0; k < 50; k++) step(s, PLUNGE)
    let k = 0
    while (k++ < 180 && s.x > LANE_X - 2) step(s, 0)
    assert('pinball: a full pull clears the gate into the playfield', s.x < LANE_X - 2 && s.drain < 0, `(${s.x.toFixed(0)}, ${s.y.toFixed(0)}) after ${k} frames`)
    const w = newPin(6)
    step(w, PLUNGE); step(w, 0)
    let up = w.y
    for (let j = 0; j < 180; j++) { step(w, 0); up = Math.min(up, w.y) }
    assert('pinball: a weak pull falls back onto the plunger', onPlunger(w) && up < 120, `top at row ${up.toFixed(0)}`)
    const g = at(7, 136, LANE_TOP - 14, 0, 40)
    let entered = false
    for (let j = 0; j < 120; j++) { step(g, 0); if (g.x > LANE_X && g.y > LANE_TOP + 2) entered = true }
    assert('pinball: the gate is one way: a ball falling onto it rolls off into the playfield', !entered && g.x < LANE_X, `(${g.x.toFixed(0)}, ${g.y.toFixed(0)})`)
  }

  // ── the game ──
  {
    const a = newPin(9), inputs: number[] = []
    for (let i = 0; i < 3600; i++) { const b = pinBot(a); inputs.push(b); step(a, b) }
    const b = newPin(9)
    for (const i of inputs) step(b, i)
    assert('pinball: replaying the recorded buttons reproduces the game bit for bit', pinHash(a) === pinHash(b), `${pinHash(a)}, score ${a.score}`)
    // nobody flips: every ball drains, and the third ends the game
    const d = newPin(10)
    let f = 0
    for (; f < 60 * 180 && !d.over; f++) step(d, onPlunger(d) && d.charge < .9 ? PLUNGE : 0)
    assert('pinball: three drained balls end the game', d.over && d.ball === BALLS, `ball ${d.ball}, ${(f / 60).toFixed(0)} s`)
    let worst = 0, longest = 0, paid = 0, unpaid = 0
    const words = new Set<string>()
    for (let seed = 1; seed <= 12; seed++) {
      const s = newPin(seed * 7919)
      let still = 0, n = 0
      for (; n < 60 * 600 && !s.over; n++) {
        const score = s.score, bonus = s.bonus, rolling = s.drain < 0
        step(s, pinBot(s))
        const w = saying(s)
        if (w) words.add(w)
        if (rolling && s.drain === 0) { if (s.score - score >= bonus * BONUS_EACH) paid += bonus; else unpaid++ }
        still = s.drain < 0 && !onPlunger(s) && Math.hypot(s.vx, s.vy) < 3 ? still + 1 : 0
        worst = Math.max(worst, still)
      }
      longest = Math.max(longest, s.over ? n : Infinity)
    }
    assert('pinball: the autopilot finishes its games and the ball never stalls on the table', Number.isFinite(longest) && worst < 360, `longest ${(longest / 60).toFixed(0)} s, longest stop ${(worst / 60).toFixed(1)} s`)
    const want = ['BUMPER', 'LANE', 'TARGET', 'BALL 2', 'BALL 3']
    assert('pinball: the score display gets its event words, and every drain pays the bonus lamps lit that ball', want.every(x => words.has(x)) && unpaid === 0 && paid > 0, `${[...words].join(', ')}; ${paid} bonus lamps paid`)
  }

  // ── the card ──
  {
    const h1 = pinHash(attractAt(7.3)); attractAt(2.1)
    assert('pinball: the attract loop is a pure function of t and loops', pinHash(attractAt(7.3)) === h1 && pinHash(attractAt(LOOP + 7.3)) === h1)
    const still = attractAt(STILL_T)
    assert('pinball: the reduced-motion still shows the ball on the table', still.drain < 0 && !onPlunger(still) && still.y < 120, `(${still.x.toFixed(0)}, ${still.y.toFixed(0)})`)
    resetPinball()
    const L = pinballCard.layers
    // a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
    const ctx = (t: number, data: Record<string, number> = {}, more: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: pinballCard.grid, data: { fl: 0, fr: 0, plunge: 0, ...data }, ...more })
    L(ctx(0, {}, { reducedMotion: true }))
    const idle = pinMode()
    L(ctx(0, { fl: 1 }, { reducedMotion: true }))
    assert('pinball: under reduced motion the card holds still until a press, which starts a game that asks for the clock', idle === 'attract' && pinMode() === 'play' && pinPlaying() && !!pinballCard.playing?.())
    let t = 5
    L(ctx(t, {}, { reducedMotion: true, playing: true }))
    const f0 = pinGame().frame
    for (let k = 0; k < 30; k++) L(ctx((t += 1 / 60), {}, { reducedMotion: true, playing: true }))
    assert('pinball: with the host clock the game steps', pinGame().frame - f0 >= 28, `${pinGame().frame - f0} steps`)
    const finger = (id: number, x: number, down: boolean, tDown: number): Pointer => ({ id, x, y: 80, inside: true, down, tDown, tUp: down ? 0 : tDown + .01, vx: 0, vy: 0, pressure: .5 })
    for (let k = 0; k < 8; k++) L(ctx((t += 1 / 60), {}, { pointers: [finger(1, 20, true, 5.6), finger(2, 110, true, 5.6)] }))
    assert('pinball: two fingers hold both flippers at once', pinGame().fa.every(a => a <= FLIP.up + 1e-9), pinGame().fa.map(a => a.toFixed(2)).join(' '))
    for (let k = 0; k < 30; k++) L(ctx((t += 1 / 60)))
    const tap = t + .005
    L(ctx((t += 1 / 60), {}, { pointers: [finger(3, 20, false, tap)] }))
    L(ctx((t += 1 / 60), {}, { pointers: [finger(3, 20, false, tap)] }))
    assert('pinball: a tap that comes and goes between two frames still flips', pinGame().fa[0] < FLIP.rest - .3, pinGame().fa[0].toFixed(2))
    // the live-card budget: a warm frame at 60 fps (one sim step, the layers, the sampling), mid-game
    const frameCost = medianLoaded(() => sampleLayers(withChrome(pinballCard)(ctx((t += 1 / 60), { plunge: 0 })), pinballCard.grid, pinballCard.style, dot480).length, 31)
    assert('pinball: card frame ≤ 4 ms mid-game (one step, layers + sample, median warm × load)', frameCost.ms <= 4 * frameCost.load, `${fmtLoaded(frameCost)}, ${frameCost.value} dots`)
    for (let k = 0; k < 22 * 30; k++) L(ctx((t += 1 / 30)))
    assert('pinball: 20 s without input hands the card back to the attract loop', pinMode() === 'attract' || pinMode() === 'over', pinMode())
    resetPinball()
    void DT
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('pinball')
  pinballChecks(assert)
  done()
}
