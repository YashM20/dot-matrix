/**
 * PINBALL in dots (#463): a sim state → layers on the 144² TILE card, under the score display. Everything is explicit
 * dot sites (placed in `./arcade-pinball-parts.ts`), so a frame costs a few thousand sites and no full-card scan.
 * - Bumpers flash on a hit, slingshots light on a kick, standup faces fill when hit.
 * - Lamp inserts stay dim until play lights them: the centre arrows one per rollover lane, the bonus lamps one per
 *   new lane or target this ball, each inlane's return arrows one per target down on that side.
 * - Flippers are tapered bats: a bright rubber outline on the card grid round a dimmer body, with a round pivot.
 * - The ball is the board's one red, with a two-dot trail in the dim red.
 */
import type { Layer, Tone } from '../../engine/types'
import type { Pin } from '../../game/pinball/sim'
import { BALL_R, FLIP, PIVOTS, PLUNGER_Y, SLINGS, type Pt } from '../../game/pinball/table'
import { layer, type LatticeField } from '../types'
import {
  BONUS_LAMPS, BUMP_SITES, CENTRE_ARROWS, FELT, L2, LANE_LAMPS, RETURN_ARROWS, SHOOT_AGAIN, SLING_FRAME, TARGET_PARTS, apron, bankLamps,
  deflector, gate, guides, inlanes, laneArrows, laneWall, onCard, orbitArrows, orbitLamps, outlaneLamps, posts, rail, railIn, rubbers, slingFill, wood,
} from './arcade-pinball-parts'

const one = () => 1
const sites = (pts: Pt[], size: number, v = 1): LatticeField => ({ field: v === 1 ? one : () => v, sites: pts.every(onCard) ? pts : pts.filter(onCard), size })

/** Flipper `side` at angle a: its rubber outline (card cells), body (2-cell lattice) and pivot. */
function flipper(side: number, a: number): [Pt[], Pt[], Pt] {
  const [px, py] = PIVOTS[side], ux = (side ? -1 : 1) * Math.cos(a), uy = Math.sin(a), edge: Pt[] = [], body: Pt[] = []
  const r0 = FLIP.r0 + 1.3, r1 = FLIP.r1 + .4
  const depth = (x: number, y: number) => {
    const dx = x - px, dy = y - py, f = Math.max(0, Math.min(1, (dx * ux + dy * uy) / FLIP.len))
    return Math.hypot(dx - ux * f * FLIP.len, dy - uy * f * FLIP.len) - (r0 + (r1 - r0) * f)
  }
  for (let y = py - 16; y <= py + 16; y++) for (let x = px - 26; x <= px + 26; x++) {
    const d = depth(x, y)
    if (d > -.75 && d <= .35) edge.push([x, y])
  }
  for (let y = L2(py - 16); y <= py + 16; y += 2) for (let x = L2(px - 26); x <= px + 26; x += 2) {
    if (depth(x, y) <= -1.5 && Math.hypot(x - px, y - py) > 2.2) body.push([x, y])
  }
  return [edge, body, [px, py]]
}

export interface PinHud { lampPhase: number; still: boolean }

/** Every frame's dots grouped by look (tone, size, value): a few dozen layers, not one per part. */
class Pack {
  private m = new Map<string, Layer>()
  add(pts: Pt[], size: number, tone: Tone, v = 1) {
    if (!pts.length) return
    const k = `${tone}|${size}|${v}`, l = this.m.get(k)
    if (l) (l.sites as Pt[]).push(...pts.filter(onCard)); else this.m.set(k, layer(sites([...pts], size, v), tone))
  }
  layers(): Layer[] { return [...this.m.values()] }
}
const checker = (pts: Pt[]) => pts.filter(([x, y]) => (Math.round(x / 2) + Math.round(y / 2)) % 2 === 0)
/** The parts that never change, built once. */
const STATIC: Layer[] = [
  layer(sites(checker(wood), 2, .55), 'faint'),
  layer(sites(checker(apron), 2, .55), 'faint'),
  layer(sites(FELT, 1.4, .8), 'faint'),
  layer(sites(railIn.filter(([x, y]) => (x + y) % 2 === 0), 1, .75), 'mid'),
  layer(sites([...rail, ...laneWall], 1.15), 'value'),
  layer(sites([...guides, ...inlanes, ...deflector, ...SLING_FRAME], 1.05), 'idle'),
  layer(sites(gate, .9), 'mid'),
  layer(sites(posts, 2.4), 'value'),
  layer(sites(TARGET_PARTS.flatMap(t => t.post), 1.9), 'idle'),
]
const blink = (n: number, every: number) => n > 0 && Math.floor(n / every) % 2 === 0

export function pinLayers(s: Pin, hud: PinHud): Layer[] {
  const P = new Pack(), ph = hud.lampPhase
  // slingshots: filled body and a bright rubber; a kick lights the body
  SLINGS.forEach((_, i) => {
    const lit = s.sling[i] > 0
    P.add(slingFill[i], 1.7, lit ? 'idle' : 'mid')
    P.add(rubbers[i], lit ? 1.5 : 1.25, 'value')
  })
  // bumpers: skirt, cap and star; a hit flashes the skirt and throws a halo of light
  BUMP_SITES.forEach((b, i) => {
    const hit = s.bump[i] > 0
    P.add(hit ? b.halo : b.base, 1.1, hit ? 'idle' : 'faint')
    P.add(b.skirt, 1.8, hit ? 'value' : 'idle'); P.add(b.cap, 1.35, hit ? 'idle' : 'mid'); P.add(b.star, 1.7, 'value')
  })
  // standups: a face on a post, filled while it is down; a finished bank blinks
  TARGET_PARTS.forEach((t, i) => {
    const on = !!s.targets[i] || blink(s.bankFlash[i < 3 ? 0 : 1], 5)
    P.add(t.edge, 1.05, on ? 'value' : 'idle'); P.add(t.inside, 1.05, on ? 'value' : 'faint')
    P.add([bankLamps[i]], 1.7, on ? 'value' : 'faint')
  })
  // lamp inserts, dim until lit
  const lanes = s.lanes.reduce((n, v) => n + (v ? 1 : 0), 0), laneFlash = blink(s.laneFlash, 6)
  LANE_LAMPS.forEach((l, i) => P.add(l, 1.6, s.lanes[i] || laneFlash ? 'value' : 'faint'))
  CENTRE_ARROWS.forEach((a, i) => P.add(a, 1.6, laneFlash || i < lanes ? 'value' : 'faint'))
  BONUS_LAMPS.forEach((p, i) => P.add([p], 3.4, i < s.bonus ? 'value' : 'faint'))
  RETURN_ARROWS.forEach((side, k) => {
    const down = [0, 1, 2].filter(i => s.targets[k * 3 + i]).length
    side.forEach((a, i) => P.add(a, 1.5, i < down ? 'value' : 'faint'))
  })
  P.add(outlaneLamps, 1.6, 'faint')
  P.add([SHOOT_AGAIN], 3, s.ball === 1 && s.drain < 0 && ph % 2 ? 'idle' : 'faint')
  laneArrows.forEach((a, i) => P.add(a, 1.6, s.charge > (2 - i) / 3 ? 'value' : 'faint'))
  orbitLamps.forEach((a, i) => P.add(a, 1.6, (ph >> 1) % 4 === i ? 'idle' : 'faint'))
  orbitArrows.forEach((a, i) => P.add(a, 1.6, ph % 3 === i ? 'idle' : 'faint'))
  // the plunger: its tip under the ball, pulled down by the charge, the rod and spring under it
  const tipY = L2(PLUNGER_Y + 1 + Math.round(s.charge * 8)), rod: Pt[] = [], spring: Pt[] = []
  for (let y = tipY + 2; y < 144; y += 2) { rod.push([134.5, y]); spring.push([132, y], [137, y]) }
  P.add(spring, 1, 'mid', .8); P.add(rod, 1.6, 'idle'); P.add([[132.5, tipY], [134.5, tipY], [136.5, tipY]], 1.9, 'value')
  // flippers
  for (let side = 0; side < 2; side++) {
    const [edge, body, pivot] = flipper(side, s.fa[side])
    P.add(body, 1.5, 'mid'); P.add(edge, 1.1, 'value'); P.add([pivot], 1.7, 'value')
  }
  return [...STATIC, ...P.layers(), ...ball(s)]
}

/** The ball: one red dot, and two dimmer ones where it was two and four frames ago (when it has moved off them). */
function ball(s: Pin): Layer[] {
  if (s.drain >= 0) return []
  const at: Pt = [Math.round(s.x), Math.round(s.y)], trail: Pt[] = []
  for (const [k, min] of [[4, 3], [8, 5.5]] as const) {
    const x = s.trail[k], y = s.trail[k + 1]
    if (x !== undefined && Math.hypot(x - s.x, y - s.y) > min) trail.push([Math.round(x), Math.round(y)])
  }
  return [
    ...trail.map((p, i) => layer(sites([p], i ? 2.2 : 3), 'activeDim')),
    layer(sites([at], BALL_R * 2), 'active'),
  ]
}
