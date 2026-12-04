/**
 * The pinball sim (#463): one ball, two flippers, a plunger, stepped at a fixed 60 Hz from held buttons. Its whole
 * state is plain data (the PRNG state inside), so a seed plus the buttons per step replays a game bit for bit
 * (scripts/pinball.ts). No DOM, no clock: the card (src/widgets/boards/arcade-pinball.ts) feeds it.
 *
 * Swept collisions: each frame splits into substeps so short that the ball moves at most `SWEEP` of its radius
 * against any surface per substep, its own speed plus the fastest flipper's tip speed. A ball that starts a substep
 * clear of a wall is then still on the wall's near side at the end, so the push out along the contact normal always
 * sends it back the way it came: it never tunnels, however hard it is hit. Flippers turn inside the substeps too, so
 * a flip strikes the ball where the bat really is.
 */
import { nextRandom } from '../rng'
import { BALL_R, BOTTOM, BUMPERS, BUMPER_R, FLIP, GATE, GUIDE_Y, LANES, LANE_X, PIVOTS, PLUNGER_Y, SEGS, SERVE, SLING, TARGET, TARGETS, tipOf, type Pt } from './table'

export const DT = 1 / 60
/** Buttons, as a bit mask per step. */
export const LEFT = 1, RIGHT = 2, PLUNGE = 4
export const BALLS = 3
/** Gravity down the slope and the speed cap (cells/s), flipper swing (rad/s), kicks (cells/s). */
const G = 215, MAX_V = 440, W_UP = 18, W_DOWN = 11, KICK_BUMPER = 160, KICK_SLING = 105
/** Fraction of the ball's radius it may travel per substep, and the substep cap. */
export const SWEEP = .45, MAX_SUB = 40
/** Frames from a drain to the next ball; frames to full plunger charge. */
const DRAIN_FRAMES = 70, CHARGE_FRAMES = 45
export const SCORE = { sling: 10, target: 50, lane: 100, bumper: 100, bank: 500, lanes: 1000 }

export interface Pin {
  frame: number
  score: number
  over: boolean
  /** mulberry32 state. */
  rng: number
  x: number; y: number; vx: number; vy: number
  /** The ball in play, 1 to BALLS. */
  ball: number
  /** Frames since the ball drained, or -1 while it is on the table. */
  drain: number
  /** Plunger pull, 0 to 1. */
  charge: number
  /** How far the autopilot pulls the plunger for this ball. */
  pull: number
  /** Buttons held last step. */
  held: number
  /** Flipper angles (left, right) and their angular speed on the last substep. */
  fa: [number, number]
  fw: [number, number]
  lanes: number[]
  targets: number[]
  /** Flash frames left: bumpers, slings, the lit lanes, the two target banks. */
  bump: number[]
  sling: number[]
  laneFlash: number
  bankFlash: number[]
  /** The lane whose rollover the ball is on, or -1. */
  roll: number
  /** The last positions, newest first (x, y pairs), for the trail. */
  trail: number[]
  /** The display's word for the last event, the frame it came and its weight (a bigger event wins over a smaller). */
  say: string
  sayAt: number
  sayW: number
  /** Bonus lamps lit this ball (lanes and targets), paid at the drain. */
  bonus: number
}

export function newPin(seed: number): Pin {
  const s: Pin = {
    frame: 0, score: 0, over: false, rng: seed >>> 0, x: SERVE[0], y: SERVE[1], vx: 0, vy: 0, ball: 1, drain: -1,
    charge: 0, pull: 1, held: 0, fa: [FLIP.rest, FLIP.rest], fw: [0, 0], lanes: [0, 0, 0], targets: new Array(TARGETS).fill(0),
    bump: [0, 0, 0], sling: [0, 0], laneFlash: 0, bankFlash: [0, 0], roll: -1, trail: [], say: '', sayAt: -999, sayW: 0, bonus: 0,
  }
  serve(s)
  return s
}
function serve(s: Pin) {
  s.bonus = 0
  s.x = SERVE[0]; s.y = SERVE[1]; s.vx = s.vy = 0; s.drain = -1; s.charge = 0; s.trail = []
  s.pull = .82 + .18 * nextRandom(s)
}
/** Frames an event word stays on the display; most bonus lamps. */
export const SAY_FRAMES = 50, BONUS_MAX = 5, BONUS_EACH = 100
/** Put an event word on the display, unless a bigger one is still showing. */
export function say(s: Pin, word: string, w: number) {
  if (w >= s.sayW || s.frame - s.sayAt > SAY_FRAMES) { s.say = word; s.sayAt = s.frame; s.sayW = w }
}
/** The event word showing now, or ''. */
export const saying = (s: Pin) => (s.frame - s.sayAt <= SAY_FRAMES ? s.say : '')
/** The ball waits on the plunger. */
export const onPlunger = (s: Pin) => s.drain < 0 && s.x > LANE_X && s.y > PLUNGER_Y - 8

// ── contacts ───────────────────────────────────────────────────────────────────────────────────────────
const near: Pt = [0, 0]
/** Closest point on segment ab to p, written into `near`; returns its parameter along ab. */
function closest(ax: number, ay: number, bx: number, by: number, px: number, py: number): number {
  const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy
  const f = l ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / l)) : 0
  near[0] = ax + dx * f; near[1] = ay + dy * f
  return f
}
/** Push the ball out to `reach` from `near` and bounce it off the surface moving at (sx, sy). Returns the normal and the approach speed. */
function contact(s: Pin, reach: number, e: number, sx = 0, sy = 0): [number, number, number] | undefined {
  const dx = s.x - near[0], dy = s.y - near[1], d = Math.hypot(dx, dy)
  if (d >= reach || d < 1e-9) return undefined
  const nx = dx / d, ny = dy / d
  s.x += nx * (reach - d); s.y += ny * (reach - d)
  const rx = s.vx - sx, ry = s.vy - sy, vn = rx * nx + ry * ny
  if (vn < 0) {
    // bounce, with a little friction along the surface
    const tx = rx - vn * nx, ty = ry - vn * ny
    s.vx = sx + tx * .985 - e * vn * nx; s.vy = sy + ty * .985 - e * vn * ny
  }
  return [nx, ny, -vn]
}
/** Set the speed along n to at least `kick`. */
function kick(s: Pin, nx: number, ny: number, k: number) {
  const vn = s.vx * nx + s.vy * ny
  if (vn < k) { s.vx += (k - vn) * nx; s.vy += (k - vn) * ny }
}

/** Each surface's box grown by the ball's radius: a ball outside it can't touch the surface. */
const BOXES = SEGS.map(({ a, b }) => [Math.min(a[0], b[0]) - BALL_R, Math.min(a[1], b[1]) - BALL_R, Math.max(a[0], b[0]) + BALL_R, Math.max(a[1], b[1]) + BALL_R])

/** Resolve every contact; true when there was one. */
function collide(s: Pin): boolean {
  let any = false
  for (let i = 0; i < SEGS.length; i++) {
    const g = SEGS[i], box = BOXES[i]
    if (s.x < box[0] || s.y < box[1] || s.x > box[2] || s.y > box[3]) continue
    const [ax, ay] = g.a, [bx, by] = g.b
    closest(ax, ay, bx, by, s.x, s.y)
    if (g.kind === GATE) {
      // one way: only a ball whose centre is above the gate meets it
      const nx = ay - by, ny = bx - ax, up = ny < 0 ? 1 : -1
      if (((s.x - ax) * nx + (s.y - ay) * ny) * up <= 0) continue
    }
    const hit = contact(s, BALL_R, g.e)
    if (!hit) continue
    any = true
    const [nx, ny, vin] = hit
    if (g.kind === SLING && vin > 20) {
      kick(s, nx, ny, KICK_SLING); s.sling[g.id] = 9; s.score += SCORE.sling
    } else if (g.kind === TARGET && vin > 15) {
      s.score += s.targets[g.id] ? SCORE.sling : SCORE.target
      if (!s.targets[g.id]) s.bonus = Math.min(BONUS_MAX, s.bonus + 1)
      s.targets[g.id] = 1
      say(s, 'TARGET', 2)
      const bank = g.id < 3 ? 0 : 1, ids = [0, 1, 2].map(i => i + bank * 3)
      if (ids.every(i => s.targets[i])) { for (const i of ids) s.targets[i] = 0; s.score += SCORE.bank; s.bankFlash[bank] = 50; say(s, 'TARGETS', 3) }
    }
  }
  BUMPERS.forEach(([cx, cy], i) => {
    near[0] = cx; near[1] = cy
    const hit = contact(s, BALL_R + BUMPER_R, .5)
    if (!hit) return
    any = true
    kick(s, hit[0], hit[1], KICK_BUMPER); s.bump[i] = 8; s.score += SCORE.bumper; say(s, 'BUMPER', 1)
  })
  for (let side = 0; side < 2; side++) {
    const [px, py] = PIVOTS[side]
    if (Math.abs(s.x - px) > FLIP.len + 6 || Math.abs(s.y - py) > FLIP.len + 6) continue
    const [tx, ty] = tipOf(side, s.fa[side])
    const f = closest(px, py, tx, ty, s.x, s.y), r = FLIP.r0 + (FLIP.r1 - FLIP.r0) * f
    // the bat's own speed at the contact point (y down: + turns the left tip down, the right tip mirrored)
    const w = s.fw[side], rx = near[0] - px, ry = near[1] - py
    const sx = side ? w * ry : -w * ry, sy = side ? -w * rx : w * rx
    if (contact(s, BALL_R + r, .28, sx, sy)) any = true
  }
  return any
}

// ── one step ───────────────────────────────────────────────────────────────────────────────────────────
export function step(s: Pin, buttons: number): void {
  s.frame++
  for (let i = 0; i < 3; i++) if (s.bump[i]) s.bump[i]--
  for (let i = 0; i < 2; i++) { if (s.sling[i]) s.sling[i]--; if (s.bankFlash[i]) s.bankFlash[i]-- }
  if (s.laneFlash) s.laneFlash--
  if (s.over) { s.held = buttons; return }
  // a flipper press moves the lit lanes along (lane change)
  const press = buttons & ~s.held
  if (press & LEFT) s.lanes.push(s.lanes.shift()!)
  if (press & RIGHT) s.lanes.unshift(s.lanes.pop()!)
  s.held = buttons
  if (s.drain >= 0) {
    if (++s.drain >= DRAIN_FRAMES) { if (s.ball >= BALLS) s.over = true; else { s.ball++; serve(s); say(s, `BALL ${s.ball}`, 3) } }
    flippers(s, buttons, DT)
    return
  }
  // the plunger: hold to pull, let go to fire
  if (buttons & PLUNGE) s.charge = Math.min(1, s.charge + 1 / CHARGE_FRAMES)
  else if (s.charge > 0) {
    if (onPlunger(s) && Math.abs(s.vy) < 40) s.vy = -(150 + 270 * s.charge)
    s.charge = 0
  }
  const want = (side: number) => (buttons & (side ? RIGHT : LEFT)) !== 0
  const tip = Math.max(...[0, 1].map(i => (want(i) ? s.fa[i] > FLIP.up : s.fa[i] < FLIP.rest) ? (want(i) ? W_UP : W_DOWN) * FLIP.len : 0))
  const v = Math.hypot(s.vx, s.vy) + G * DT
  const n = Math.max(1, Math.min(MAX_SUB, Math.ceil(((v + tip) * DT) / (SWEEP * BALL_R))))
  const h = DT / n
  for (let k = 0; k < n; k++) {
    flippers(s, buttons, h)
    s.vy += G * h
    s.x += s.vx * h; s.y += s.vy * h
    if (collide(s)) collide(s)
  }
  const sp = Math.hypot(s.vx, s.vy)
  if (sp > MAX_V) { s.vx *= MAX_V / sp; s.vy *= MAX_V / sp }
  s.trail.unshift(s.x, s.y)
  if (s.trail.length > 12) s.trail.length = 12
  rollovers(s)
  if (!Number.isFinite(s.x + s.y) || s.x < 0 || s.x > 144 || s.y < 4) serve(s)
  else if (s.y > BOTTOM - 4) { s.drain = 0; s.score += s.bonus * BONUS_EACH }
}

function flippers(s: Pin, buttons: number, h: number) {
  for (let side = 0; side < 2; side++) {
    const up = (buttons & (side ? RIGHT : LEFT)) !== 0, a = s.fa[side]
    const next = up ? Math.max(FLIP.up, a - W_UP * h) : Math.min(FLIP.rest, a + W_DOWN * h)
    s.fw[side] = (next - a) / h; s.fa[side] = next
  }
}

/** The top lanes light as the ball rolls through them; all three pay and reset. */
function rollovers(s: Pin) {
  const lane = s.y > GUIDE_Y[0] && s.y < GUIDE_Y[1] ? LANES.findIndex(x => Math.abs(s.x - x) < 6) : -1
  if (lane >= 0 && lane !== s.roll) {
    s.score += SCORE.lane
    if (!s.lanes[lane]) s.bonus = Math.min(BONUS_MAX, s.bonus + 1)
    s.lanes[lane] = 1
    say(s, 'LANE', 2)
    if (s.lanes.every(Boolean)) { s.lanes.fill(0); s.score += SCORE.lanes; s.laneFlash = 60; say(s, 'LANES 1000', 3) }
  }
  s.roll = lane
}

/** FNV-1a 32 of the state, for replay checks. */
export function pinHash(s: Pin): string {
  const str = JSON.stringify(s)
  let h = 0x811c9dc5
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) }
  return (h >>> 0).toString(16).padStart(8, '0')
}
