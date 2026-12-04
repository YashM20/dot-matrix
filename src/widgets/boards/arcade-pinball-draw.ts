/**
 * PINBALL in dots (#463): a sim state → layers on the 144² TILE card. Everything is explicit dot sites, so a frame
 * costs a few thousand sites and no full-card field scan.
 * - Rails and guides on the card grid: a bright outer rail with a dim inner line beside it, so the walls have width.
 * - Big parts on the 2-cell lattice (sites at 2i + .5): the bumpers as hand-made bitmaps (skirt, cap, star) that
 *   flash on a hit, the slingshots as hatched triangles with a bright rubber on the kicking edge, the flippers sampled
 *   from their tapered outline at the bat's angle, the lamp inserts (lane lights, arrows, target lamps).
 * - The playfield between them carries a sparse 4-cell lattice, the cabinet wood round the arch a dim 2-cell fill.
 * - The ball is the board's one red, with a two-dot trail in the dim red.
 */
import type { Layer, Tone } from '../../engine/types'
import { ARCH, BALL_R, BUMPERS, DEFLECT, FLIP, GATE_SEG, GUIDES, GUIDE_Y, INLANES, LANES, LANE_TOP, LANE_X, LEFT_BANK, LEFT_X, MID, PIVOTS, PLUNGER_Y, RIGHT_X, SLINGS, archPts, mirror, type Pt } from '../../game/pinball/table'
import type { Pin } from '../../game/pinball/sim'
import { layer, type LatticeField } from '../types'

const one = () => 1
/** A site layer; points off the card (the walls run on below it, the ball drains past it) are dropped. */
const onCard = ([x, y]: Pt) => x >= 0 && y >= 0 && x <= 143 && y <= 143
const sites = (pts: Pt[], size: number, v = 1): LatticeField => ({ field: v === 1 ? one : () => v, sites: pts.every(onCard) ? pts : pts.filter(onCard), size })
const L2 = (n: number) => Math.round((n - .5) / 2) * 2 + .5
const key = (p: Pt) => `${p[0]},${p[1]}`

/** Card cells along a polyline, each once. */
function cells(pts: Pt[]): Pt[] {
  const seen = new Set<string>(), out: Pt[] = []
  for (let i = 1; i < pts.length; i++) {
    const [ax, ay] = pts[i - 1], [bx, by] = pts[i], n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2)
    for (let k = 0; k <= n; k++) {
      const p: Pt = [Math.round(ax + ((bx - ax) * k) / n), Math.round(ay + ((by - ay) * k) / n)]
      if (!seen.has(key(p))) { seen.add(key(p)); out.push(p) }
    }
  }
  return out
}
/** 2-lattice sites inside a predicate's region, over a box. */
function fill2(x0: number, y0: number, x1: number, y1: number, inside: (x: number, y: number) => boolean): Pt[] {
  const out: Pt[] = []
  for (let y = L2(y0); y <= y1; y += 2) for (let x = L2(x0); x <= x1; x += 2) if (inside(x, y)) out.push([x, y])
  return out
}
const inTri = ([a, b, c]: [Pt, Pt, Pt], x: number, y: number, pad = 0) => {
  const side = (p: Pt, q: Pt) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / Math.hypot(q[0] - p[0], q[1] - p[1])
  const s1 = side(a, b), s2 = side(b, c), s3 = side(c, a), cw = side(a, b) + side(b, c) + side(c, a) > 0
  return cw ? s1 > pad && s2 > pad && s3 > pad : s1 < -pad && s2 < -pad && s3 < -pad
}
const archY = (x: number, inset = 0) => ARCH.cy - (ARCH.ry - inset) * Math.sqrt(Math.max(0, 1 - ((x - ARCH.cx) / (ARCH.rx - inset)) ** 2))

// ── the static table ───────────────────────────────────────────────────────────────────────────────────
const rail = cells([[LEFT_X, 150], [LEFT_X, ARCH.cy], ...archPts, [RIGHT_X, ARCH.cy], [RIGHT_X, 150]])
const railIn = cells([[LEFT_X + 2, 150], [LEFT_X + 2, ARCH.cy], ...Array.from({ length: 41 }, (_, i): Pt => {
  const a = Math.PI + (i / 40) * Math.PI
  return [ARCH.cx + (ARCH.rx - 2) * Math.cos(a), ARCH.cy + (ARCH.ry - 2) * Math.sin(a)]
}), [RIGHT_X - 2, ARCH.cy], [RIGHT_X - 2, 150]]).filter(([x, y]) => !(x > LANE_X - 1 && y > LANE_TOP - 6 && x < RIGHT_X - 2.5))
const laneWall = cells([[LANE_X, LANE_TOP], [LANE_X, 150]])
const guides = GUIDES.flatMap(x => cells([[x, GUIDE_Y[0]], [x, GUIDE_Y[1]]]))
const posts: Pt[] = [...GUIDES.flatMap(x => [[x, GUIDE_Y[0]], [x, GUIDE_Y[1]]] as Pt[]), ...INLANES.map(p => p[0])]
const inlanes = INLANES.flatMap(p => cells(p))
const deflector = cells(DEFLECT)
const gate = cells(GATE_SEG).filter((_, i) => i % 2 === 0)
const bankBacks = LEFT_BANK.flatMap(([x, y0, y1]) => cells([[LEFT_X, y0 - 1], [x, y0], [x, y1], [LEFT_X, y1 + 1]]))
const slingEdges = SLINGS.flatMap(([a, b, c]) => cells([a, b, c]))
const rubbers = SLINGS.map(([a, , c]) => cells([a, c]))
const SLING_FRAME = slingEdges.filter(p => !rubbers.some(r => r.some(q => q[0] === p[0] && q[1] === p[1])))
const slingFill = SLINGS.map(t => fill2(14, 90, 120, 122, (x, y) => inTri(t, x, y, .55)))
/** The apron: a dim fill under the inlane guides, round the flippers, clear of the outlanes and the drain. */
const guideY = (x: number) => { const [, [x1, y1], [x2, y2]] = INLANES[0]; return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1) }
const apron = fill2(13, 112, 120, 143, (x0, y) => {
  const x = x0 > MID ? 2 * MID - x0 : x0
  return x < FLIP.pivot[0] - 1 ? y > guideY(x) + 3.5 && x > 14 : x < 55 && y > 141
})
/** Cabinet wood round the arch, a dim 2-cell fill above it. */
const wood = fill2(0, 12, 143, 60, (x, y) => y < archY(x) - 2.5 && x > -1 && x < 144)
/** Bumper bitmap, 7 × 7 on the 2-cell lattice: `#` skirt, `o` cap, `*` star. */
const BUMP = ['..###..', '.#ooo#.', '#oo*oo#', '#o***o#', '#oo*oo#', '.#ooo#.', '..###..']
const bumpSites = (c: Pt, ch: string): Pt[] => BUMP.flatMap((row, j) => [...row].flatMap((p, i): Pt[] => (p === ch ? [[c[0] + (i - 3) * 2, c[1] + (j - 3) * 2]] : [])))
const ring = (c: Pt, r: number, n: number): Pt[] => Array.from({ length: n }, (_, i): Pt => [Math.round(c[0] + r * Math.cos((i / n) * Math.PI * 2)), Math.round(c[1] + r * Math.sin((i / n) * Math.PI * 2))])
const BUMP_SITES = BUMPERS.map(c => ({ skirt: bumpSites(c, '#'), cap: bumpSites(c, 'o'), star: bumpSites(c, '*'), base: ring(c, 9, 22), halo: ring(c, 10.5, 26) }))
/** An up arrow (chevron) on the 2-cell lattice, its tip at (x, y). */
const chevron = (x: number, y: number): Pt[] => [[x, y], [x - 2, y + 2], [x + 2, y + 2], [x - 4, y + 4], [x + 4, y + 4]]
const ARROWS = [0, 1, 2].map(i => chevron(MID, 98.5 + i * 6))
const laneLamp = (x: number): Pt[] => [[L2(x - 1.5), 28.5], [L2(x + 1.5), 28.5], [L2(x - 1.5), 30.5], [L2(x + 1.5), 30.5]]
/** Standup target faces on the 2-cell lattice: three on the left wall, three along the deflector's front. */
const TARGET_FACES: Pt[][] = [
  ...LEFT_BANK.map(([, y0, y1]) => [L2(y0 + 1), L2((y0 + y1) / 2), L2(y1 - 1)].map(y => [6.5, y] as Pt)),
  ...[0, 1, 2].map(i => {
    const [p, q] = DEFLECT, at = (f: number): Pt => [L2(p[0] + (q[0] - p[0]) * f - 1.2), L2(p[1] + (q[1] - p[1]) * f - 1.2)]
    return [at(i / 3 + .08), at(i / 3 + .25)]
  }),
]
/** Lamps beside the targets, the inlanes and the outlanes, and the shoot-again lamp over the drain. */
const bankLamps: Pt[] = [...LEFT_BANK.map(([, y0, y1]) => [12.5, L2((y0 + y1) / 2)] as Pt), ...[0, 1, 2].map(i => {
  const f = (i + .5) / 3, [p, q] = DEFLECT
  return [L2(p[0] + (q[0] - p[0]) * f - 5), L2(p[1] + (q[1] - p[1]) * f - 5)] as Pt
})]
const laneSideLamps: Pt[] = [[16.5, 100.5], [8.5, 100.5], ...([[16.5, 100.5], [8.5, 100.5]] as Pt[]).map(p => mirror(p))]
const shootAgain: Pt[] = [[MID - 1, 120.5], [MID + 1, 120.5]].map(([x, y]) => [L2(x), y] as Pt)
/** The plunger lane's own arrows. */
const laneArrows = [0, 1, 2].map(i => [[134.5, 76.5 + i * 8], [132.5, 78.5 + i * 8], [136.5, 78.5 + i * 8]] as Pt[])
/** Orbit lamps up the left side, and arrows up the right that point the way round the top. */
const orbitLamps: Pt[][] = [0, 1, 2, 3].map(i => [[16.5, 38.5 + i * 7], [18.5, 38.5 + i * 7], [16.5, 40.5 + i * 7], [18.5, 40.5 + i * 7]])
const orbitArrows = [0, 1, 2].map(i => chevron(116.5, 40.5 + i * 7))

/** Sparse playfield texture: a 4-cell lattice, kept clear of every part. */
function felt(): Pt[] {
  const busy: Pt[] = [...guides, ...inlanes, ...deflector, ...slingEdges, ...bankBacks, ...laneWall]
  const near = (x: number, y: number, r: number) => busy.some(([a, b]) => Math.abs(a - x) < r && Math.abs(b - y) < r)
  const out: Pt[] = []
  for (let y = 22; y < 134; y += 4) for (let x = 8; x < LANE_X - 3; x += 4) {
    if (y < archY(x, 6)) continue
    if (BUMPERS.some(([bx, by]) => Math.hypot(x - bx, y - by) < 11)) continue
    if ([...ARROWS, ...orbitLamps, ...orbitArrows, apron].flat().some(([ax, ay]) => Math.abs(ax - x) < 3.5 && Math.abs(ay - y) < 3.5)) continue
    if (near(x, y, 3) || (y > 118 && Math.abs(x - MID) < 34) || (y > 112 && (x < 12 || x > 121))) continue
    out.push([x, y])
  }
  return out
}
const FELT = felt()

// ── the moving parts ───────────────────────────────────────────────────────────────────────────────────
/** 2-lattice sites inside flipper `side`'s tapered outline at angle a: [body, edge]. */
function flipper(side: number, a: number): [Pt[], Pt[]] {
  const [px, py] = PIVOTS[side], ux = (side ? -1 : 1) * Math.cos(a), uy = Math.sin(a), body: Pt[] = [], edge: Pt[] = []
  for (let y = L2(py - 14); y <= py + 14; y += 2) for (let x = L2(px - 24); x <= px + 24; x += 2) {
    const dx = x - px, dy = y - py, f = Math.max(0, Math.min(1, (dx * ux + dy * uy) / FLIP.len))
    const d = Math.hypot(dx - ux * f * FLIP.len, dy - uy * f * FLIP.len), r = FLIP.r0 + (FLIP.r1 - FLIP.r0) * f + .9
    if (d <= r - .9) body.push([x, y]); else if (d <= r + .35) edge.push([x, y])
  }
  return [body, edge]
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
  layer(sites([...guides, ...inlanes, ...deflector, ...bankBacks, ...SLING_FRAME], 1.05), 'idle'),
  layer(sites(gate, .9), 'mid'),
  layer(sites(posts, 2.4), 'value'),
  layer(sites([...laneSideLamps], 1.4), 'mid'),
]

export function pinLayers(s: Pin, hud: PinHud): Layer[] {
  const P = new Pack()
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
  // lamp inserts: lit lanes, the arrows chasing up the middle and round the orbit, target lamps
  const flashOn = s.laneFlash > 0 && Math.floor(s.laneFlash / 6) % 2 === 0, ph = hud.lampPhase
  LANES.forEach((x, i) => P.add(laneLamp(x), 1.6, s.lanes[i] || flashOn ? 'value' : 'mid'))
  ARROWS.forEach((a, i) => P.add(a, 1.6, ph % 4 === 2 - i ? 'value' : i === 0 && s.lanes.some(Boolean) ? 'idle' : 'mid'))
  bankLamps.forEach((p, i) => {
    const bank = i < 3 ? 0 : 1, on = s.targets[i] || (s.bankFlash[bank] > 0 && Math.floor(s.bankFlash[bank] / 5) % 2 === 0)
    P.add([p], 1.7, on ? 'value' : 'mid')
  })
  TARGET_FACES.forEach((f, i) => P.add(f, 1.75, s.targets[i] ? 'value' : 'idle'))
  P.add(shootAgain, 1.6, ph % 2 ? 'idle' : 'mid')
  laneArrows.forEach((a, i) => P.add(a, 1.6, s.charge > (2 - i) / 3 ? 'value' : 'mid'))
  orbitLamps.forEach((a, i) => P.add(a, 1.6, (ph >> 1) % 4 === i ? 'idle' : 'mid'))
  orbitArrows.forEach((a, i) => P.add(a, 1.6, ph % 3 === i ? 'idle' : 'mid'))
  // the plunger: its tip under the ball, pulled down by the charge, the rod and spring under it
  const tipY = L2(PLUNGER_Y + 1 + Math.round(s.charge * 8)), rod: Pt[] = [], spring: Pt[] = []
  for (let y = tipY + 2; y < 144; y += 2) { rod.push([134.5, y]); spring.push([132, y], [137, y]) }
  P.add(spring, 1, 'mid', .8); P.add(rod, 1.6, 'idle'); P.add([[132.5, tipY], [134.5, tipY], [136.5, tipY]], 1.9, 'value')
  // flippers
  for (let side = 0; side < 2; side++) {
    const [body, edge] = flipper(side, s.fa[side])
    P.add(edge, 1.45, 'idle'); P.add(body, 1.8, 'value'); P.add([[L2(PIVOTS[side][0]), L2(PIVOTS[side][1])]], 1.2, 'mid')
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
  const tones: Tone[] = ['activeDim', 'activeDim']
  return [
    ...trail.map((p, i) => layer(sites([p], i ? 2.2 : 3), tones[i])),
    layer(sites([at], BALL_R * 2), 'active'),
  ]
}
