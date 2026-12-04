/**
 * The pinball table (#463), in card cells on the 144² TILE card (x right, y down), under the score display (rows 0 to 17). One fixed layout, mirrored about
 * x = 66.5 (x' = 133 - x) wherever it can be, so whole cells stay whole cells and the 2-cell lattice's sites (2i + .5)
 * stay on it. The sim (`./sim.ts`) collides with it; the card (`src/widgets/boards/arcade-pinball-*.ts`) draws it.
 *
 * Top to bottom: an arched top, three rollover lanes, three pop bumpers, a standup bank on the left wall and one on
 * the deflector that keeps a plunged ball out of the right outlane, two slingshots, inlanes and outlanes, two
 * flippers over the drain, and the plunger lane down the right side with a one-way gate at its top.
 */
export type Pt = [number, number]

/** Ball radius (cells). */
export const BALL_R = 2.25
/** Mirror about the table's centre line. */
export const MID = 66.5
export const mirror = ([x, y]: Pt): Pt => [2 * MID - x, y]

/** Surface kinds: a wall, a slingshot's kicking rubber, a standup target, the one-way gate. */
export const WALL = 0, SLING = 1, TARGET = 2, GATE = 3
export interface Seg {
  a: Pt; b: Pt
  kind: number
  /** Restitution off this surface. */
  e: number
  /** Which sling or target (kind SLING / TARGET), else 0. */
  id: number
}

// ── the outline ────────────────────────────────────────────────────────────────────────────────────────
/** The arched top: half an ellipse from the left wall over to the outer right wall. */
export const ARCH = { cx: 71.5, cy: 54, rx: 68.5, ry: 32 }
const ARCH_N = 30
export const archPts: Pt[] = Array.from({ length: ARCH_N + 1 }, (_, i): Pt => {
  const a = Math.PI + (i / ARCH_N) * Math.PI
  return [ARCH.cx + ARCH.rx * Math.cos(a), ARCH.cy + ARCH.ry * Math.sin(a)]
})
export const LEFT_X = 3, RIGHT_X = 140, BOTTOM = 152
/** The plunger lane: its inner wall, its floor (the plunger's tip at rest) and where the ball waits on it. */
export const LANE_X = 130, LANE_TOP = 60, PLUNGER_Y = 128
export const SERVE: Pt = [(LANE_X + RIGHT_X) / 2, PLUNGER_Y - BALL_R]
/** The one-way gate across the lane's top: passes a ball going up, a ball coming down rolls off it to the left. */
export const GATE_SEG: [Pt, Pt] = [[LANE_X, LANE_TOP], [RIGHT_X, LANE_TOP - 6]]

// ── features ───────────────────────────────────────────────────────────────────────────────────────────
/** Rollover lane guides (x) and their span; a lane is the gap between two guides. */
export const GUIDES = [42, 58, 75, 91], GUIDE_Y: [number, number] = [31, 38]
export const LANES = [50, 66.5, 83]
/** Pop bumpers: centres on the 2-cell lattice, radius. */
export const BUMPER_R = 6.5
export const BUMPERS: Pt[] = [[46.5, 56.5], [86.5, 56.5], [66.5, 74.5]]
/** Slingshots: top, bottom, inner corner (left; the right one is its mirror). The top → inner edge kicks. */
const SLING_L: [Pt, Pt, Pt] = [[20, 95], [20, 110], [33, 117]]
export const SLINGS: [Pt, Pt, Pt][] = [SLING_L, SLING_L.map(mirror) as [Pt, Pt, Pt]]
/** Inlane guides (left; mirrored on the right): down the outlane's inner side, then in to the flipper. */
const INLANE_L: Pt[] = [[12, 92], [12, 116], [42, 124]]
export const INLANES: Pt[][] = [INLANE_L, INLANE_L.map(mirror)]
/** Left standups: faces on the left wall (x, y0, y1). */
export const LEFT_BANK: [number, number, number][] = [[7, 62, 67], [7, 70, 75], [7, 78, 83]]
/** The right deflector, from the lane wall down and in; its three standups share it. */
export const DEFLECT: [Pt, Pt] = [[LANE_X, 72], [115, 86]]
export const TARGETS = 6

// ── flippers ───────────────────────────────────────────────────────────────────────────────────────────
/** Pivots, length, end radii, rest and raised angles (radians, left flipper's frame: + turns the tip down). */
export const FLIP = { pivot: [45, 128] as Pt, len: 20, r0: 2.6, r1: 1.4, rest: .5, up: -.42 }
export const PIVOTS: Pt[] = [FLIP.pivot, mirror(FLIP.pivot)]
/** Tip of flipper `side` (0 left, 1 right) at angle `a`. */
export function tipOf(side: number, a: number, len = FLIP.len): Pt {
  const [px, py] = PIVOTS[side], dx = Math.cos(a) * len
  return [side ? px - dx : px + dx, py + Math.sin(a) * len]
}

// ── every static surface the ball meets ────────────────────────────────────────────────────────────────
const seg = (a: Pt, b: Pt, kind = WALL, e = .45, id = 0): Seg => ({ a, b, kind, e, id })
const path = (pts: Pt[], e = .45): Seg[] => pts.slice(1).map((p, i) => seg(pts[i], p, WALL, e))

function build(): Seg[] {
  const out: Seg[] = [
    ...path(archPts, .5),
    seg([LEFT_X, ARCH.cy], [LEFT_X, BOTTOM]),
    seg([RIGHT_X, ARCH.cy], [RIGHT_X, BOTTOM]),
    seg([LANE_X, LANE_TOP], [LANE_X, BOTTOM]),
    seg([LANE_X, PLUNGER_Y], [RIGHT_X, PLUNGER_Y], WALL, .2),
    seg(GATE_SEG[0], GATE_SEG[1], GATE, .2),
    ...GUIDES.map(x => seg([x, GUIDE_Y[0]], [x, GUIDE_Y[1]], WALL, .4)),
    ...INLANES.flatMap(p => path(p, .35)),
  ]
  SLINGS.forEach(([a, b, c], i) => out.push(seg(a, b), seg(b, c), seg(a, c, SLING, .4, i)))
  LEFT_BANK.forEach(([x, y0, y1], i) => out.push(seg([x, y0], [x, y1], TARGET, .5, i), seg([LEFT_X, y0 - 1], [x, y0]), seg([LEFT_X, y1 + 1], [x, y1])))
  const [p, q] = DEFLECT
  for (let i = 0; i < 3; i++) {
    const at = (f: number): Pt => [p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f]
    out.push(seg(at(i / 3 + .03), at((i + 1) / 3 - .03), TARGET, .5, 3 + i))
  }
  out.push(seg(p, q, WALL, .45))
  return out
}
export const SEGS: Seg[] = build()
