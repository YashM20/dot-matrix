/**
 * PINBALL's table parts in dots (#463): where every fixed part's dots sit, built once from the table geometry
 * (`src/game/pinball/table.ts`). `./arcade-pinball-draw.ts` lights and moves them per frame.
 * - Rails, guides and target faces on the card grid (1 cell).
 * - Big parts and lamp inserts on the 2-cell lattice (sites at 2i + .5): bumper bitmaps, slingshot fills, arrows.
 * - Round lamps (bonus, shoot again) are single big sites, never clusters of small dots.
 */
import { ARCH, BUMPERS, DEFLECT, GATE_SEG, GUIDES, GUIDE_Y, INLANES, LANE_TOP, LANE_X, LANES, LEFT_BANK, LEFT_X, MID, RIGHT_X, SLINGS, archPts, mirror, type Pt } from '../../game/pinball/table'
import { BONUS_MAX } from '../../game/pinball/sim'

/** Points off the card (the walls run on below it, the ball drains past it) are dropped. */
export const onCard = ([x, y]: Pt) => x >= 0 && y >= 0 && x <= 143 && y <= 143
/** The nearest 2-cell lattice line. */
export const L2 = (n: number) => Math.round((n - .5) / 2) * 2 + .5
const key = (p: Pt) => `${p[0]},${p[1]}`

/** Card cells along a polyline, each once. */
export function cells(pts: Pt[]): Pt[] {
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
export function fill2(x0: number, y0: number, x1: number, y1: number, inside: (x: number, y: number) => boolean): Pt[] {
  const out: Pt[] = []
  for (let y = L2(y0); y <= y1; y += 2) for (let x = L2(x0); x <= x1; x += 2) if (inside(x, y)) out.push([x, y])
  return out
}
const inTri = ([a, b, c]: [Pt, Pt, Pt], x: number, y: number, pad = 0) => {
  const side = (p: Pt, q: Pt) => ((q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0])) / Math.hypot(q[0] - p[0], q[1] - p[1])
  const s1 = side(a, b), s2 = side(b, c), s3 = side(c, a), cw = s1 + s2 + s3 > 0
  return cw ? s1 > pad && s2 > pad && s3 > pad : s1 < -pad && s2 < -pad && s3 < -pad
}
export const archY = (x: number, inset = 0) => ARCH.cy - (ARCH.ry - inset) * Math.sqrt(Math.max(0, 1 - ((x - ARCH.cx) / (ARCH.rx - inset)) ** 2))
const bankY = (y: number) => LEFT_BANK.some(([, y0, y1]) => y >= y0 - 1 && y <= y1 + 1)

// ── rails, guides, walls ───────────────────────────────────────────────────────────────────────────────
export const rail = cells([[LEFT_X, 150], [LEFT_X, ARCH.cy], ...archPts, [RIGHT_X, ARCH.cy], [RIGHT_X, 150]])
/** The dim inner line beside the rail; it steps aside for the plunger lane's top and the left targets. */
export const railIn = cells([[LEFT_X + 2, 150], [LEFT_X + 2, ARCH.cy], ...Array.from({ length: 41 }, (_, i): Pt => {
  const a = Math.PI + (i / 40) * Math.PI
  return [ARCH.cx + (ARCH.rx - 2) * Math.cos(a), ARCH.cy + (ARCH.ry - 2) * Math.sin(a)]
}), [RIGHT_X - 2, ARCH.cy], [RIGHT_X - 2, 150]]).filter(([x, y]) => !(x > LANE_X - 1 && y > LANE_TOP - 6 && x < RIGHT_X - 2.5) && !(x < 8 && bankY(y)))
export const laneWall = cells([[LANE_X, LANE_TOP], [LANE_X, 150]])
export const guides = GUIDES.flatMap(x => cells([[x, GUIDE_Y[0]], [x, GUIDE_Y[1]]]))
export const posts: Pt[] = [...GUIDES.flatMap(x => [[x, GUIDE_Y[0]], [x, GUIDE_Y[1]]] as Pt[]), ...INLANES.map(p => p[0])]
export const inlanes = INLANES.flatMap(p => cells(p))
export const gate = cells(GATE_SEG).filter((_, i) => i % 2 === 0)
export const slingEdges = SLINGS.flatMap(([a, b, c]) => cells([a, b, c]))
export const rubbers = SLINGS.map(([a, , c]) => cells([a, c]))
export const SLING_FRAME = slingEdges.filter(p => !rubbers.some(r => r.some(q => q[0] === p[0] && q[1] === p[1])))
export const slingFill = SLINGS.map(t => fill2(14, 90, 120, 122, (x, y) => inTri(t, x, y, .55)))

// ── standup targets: a rectangular face on a post ──────────────────────────────────────────────────────
/** Deflector coordinates: along (0 at its top, 1 at its foot) and across (cells; + is behind it, away from play). */
const [DP, DQ] = DEFLECT, DLEN = Math.hypot(DQ[0] - DP[0], DQ[1] - DP[1])
const DU: Pt = [(DQ[0] - DP[0]) / DLEN, (DQ[1] - DP[1]) / DLEN], DN: Pt = [DU[1], -DU[0]]
const dAt = (f: number, across = 0): Pt => [DP[0] + DU[0] * f * DLEN + DN[0] * across, DP[1] + DU[1] * f * DLEN + DN[1] * across]
/** Each target's face: its outline and inside cells, and the post behind it. */
export interface Target { edge: Pt[]; inside: Pt[]; post: Pt[] }
function leftTarget([x, y0, y1]: [number, number, number]): Target {
  const edge: Pt[] = [], inside: Pt[] = [], ym = Math.round((y0 + y1) / 2)
  for (let y = y0; y <= y1; y++) for (let cx = x - 2; cx <= x; cx++) (y === y0 || y === y1 || cx !== x - 1 ? edge : inside).push([cx, y])
  return { edge, inside, post: [[LEFT_X + 1, ym]] }
}
function deflectTarget(i: number): Target {
  const f0 = i / 3 + .05, f1 = (i + 1) / 3 - .05, all = new Set<string>(), out: Pt[] = []
  const inFace = (x: number, y: number) => {
    const dx = x - DP[0], dy = y - DP[1], f = (dx * DU[0] + dy * DU[1]) / DLEN, a = dx * DN[0] + dy * DN[1]
    return f >= f0 && f <= f1 && a >= -.6 && a <= 3 && x < LANE_X
  }
  const box = [dAt(f0, -1), dAt(f1, -1), dAt(f0, 4), dAt(f1, 4)], xs = box.map(p => p[0]), ys = box.map(p => p[1])
  for (let y = Math.floor(Math.min(...ys)); y <= Math.max(...ys); y++) for (let x = Math.floor(Math.min(...xs)); x <= Math.max(...xs); x++) {
    if (inFace(x, y)) { all.add(key([x, y])); out.push([x, y]) }
  }
  // the outline is every face cell with a side neighbour outside the face
  const edge = out.filter(([x, y]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([u, v]) => !all.has(key([x + u, y + v]))))
  const inside = out.filter(p => !edge.includes(p))
  const m = dAt((f0 + f1) / 2, 5)
  return { edge, inside, post: [[Math.round(m[0]), Math.round(m[1])]] }
}
export const TARGET_PARTS: Target[] = [...LEFT_BANK.map(leftTarget), ...[0, 1, 2].map(deflectTarget)]
/** The deflector line where no target face covers it. */
const faces = new Set(TARGET_PARTS.flatMap(t => [...t.edge, ...t.inside]).map(key))
export const deflector = cells(DEFLECT).filter(p => !faces.has(key(p)))
/** Lamps beside the targets. */
export const bankLamps: Pt[] = [...LEFT_BANK.map(([, y0, y1]) => [12.5, L2((y0 + y1) / 2)] as Pt), ...[0, 1, 2].map(i => {
  const p = dAt((i + .5) / 3, -5)
  return [L2(p[0]), L2(p[1])] as Pt
})]

// ── lamp inserts ───────────────────────────────────────────────────────────────────────────────────────
/** A filled arrow on the 2-cell lattice, its tip at (x, y): rows of 1, 3 and 5 sites. `down` flips it. */
export const arrow = (x: number, y: number, down = false): Pt[] => [0, 1, 2].flatMap(r => Array.from({ length: 2 * r + 1 }, (_, i): Pt => [x + (i - r) * 2, down ? y - r * 2 : y + r * 2]))
/** A thin chevron (tip and two arms) on the 2-cell lattice. */
export const chevron = (x: number, y: number, down = false): Pt[] => [[x, y], [x - 2, y + (down ? -2 : 2)], [x + 2, y + (down ? -2 : 2)], [x - 4, y + (down ? -4 : 4)], [x + 4, y + (down ? -4 : 4)]]
/** Three arrows up the centre, lit one per rollover lane. */
export const CENTRE_ARROWS = [2, 1, 0].map(i => arrow(MID, 94.5 + i * 8))
/** Bonus lamps across the lower playfield, one per bonus step. */
export const BONUS_LAMPS: Pt[] = Array.from({ length: BONUS_MAX }, (_, i): Pt => [MID + (i - (BONUS_MAX - 1) / 2) * 8, 88.5])
/** Return arrows down each inlane, lit one per target down in that side's bank. */
export const RETURN_ARROWS: Pt[][][] = [0, 1].map(side => [0, 1, 2].map(i => {
  const x = side ? 2 * MID - 16.5 : 16.5, y = 98.5 + i * 6
  return [[x - 2, y - 2], [x, y - 2], [x + 2, y - 2], [x, y]] as Pt[]
}))
export const outlaneLamps: Pt[] = [[8.5, 102.5], mirror([8.5, 102.5])]
export const SHOOT_AGAIN: Pt = [MID, 120.5]
/** Rollover lane lamps, between the guides. */
const laneY = L2((GUIDE_Y[0] + GUIDE_Y[1]) / 2 - 1)
export const laneLamp = (x: number): Pt[] => [[L2(x - 1.5), laneY], [L2(x + 1.5), laneY], [L2(x - 1.5), laneY + 2], [L2(x + 1.5), laneY + 2]]
export const LANE_LAMPS = LANES.map(laneLamp)
/** The plunger lane's own arrows. */
export const laneArrows = [0, 1, 2].map(i => [[134.5, 76.5 + i * 8], [132.5, 78.5 + i * 8], [136.5, 78.5 + i * 8]] as Pt[])
/** Orbit lamps up the left side, and arrows up the right that point the way round the top. */
export const orbitLamps: Pt[][] = [0, 1, 2, 3].map(i => [[16.5, 42.5 + i * 6], [18.5, 42.5 + i * 6], [16.5, 44.5 + i * 6], [18.5, 44.5 + i * 6]])
export const orbitArrows = [0, 1, 2].map(i => chevron(116.5, 44.5 + i * 7))

// ── fills ──────────────────────────────────────────────────────────────────────────────────────────────
/** The apron: a dim fill under the inlane guides, round the flippers, clear of the outlanes and the drain. */
const guideY = (x: number) => { const [, [x1, y1], [x2, y2]] = INLANES[0]; return y1 + ((y2 - y1) * (x - x1)) / (x2 - x1) }
export const apron = fill2(13, 112, 120, 143, (x0, y) => {
  const x = x0 > MID ? 2 * MID - x0 : x0
  return x < 44 ? y > guideY(x) + 3.5 && x > 14 : x < 55 && y > 141
})
/** Cabinet wood between the score display and the arch, a dim 2-cell fill. */
export const wood = fill2(0, 20, 143, 60, (x, y) => y < archY(x) - 2.5)
/** Bumper bitmap, 7 × 7 on the 2-cell lattice: `#` skirt, `o` cap, `*` star. */
const BUMP = ['..###..', '.#ooo#.', '#oo*oo#', '#o***o#', '#oo*oo#', '.#ooo#.', '..###..']
const bumpSites = (c: Pt, ch: string): Pt[] => BUMP.flatMap((row, j) => [...row].flatMap((p, i): Pt[] => (p === ch ? [[c[0] + (i - 3) * 2, c[1] + (j - 3) * 2]] : [])))
const ring = (c: Pt, r: number, n: number): Pt[] => Array.from({ length: n }, (_, i): Pt => [Math.round(c[0] + r * Math.cos((i / n) * Math.PI * 2)), Math.round(c[1] + r * Math.sin((i / n) * Math.PI * 2))])
export const BUMP_SITES = BUMPERS.map(c => ({ skirt: bumpSites(c, '#'), cap: bumpSites(c, 'o'), star: bumpSites(c, '*'), base: ring(c, 9, 22), halo: ring(c, 10.5, 26) }))

/** The felt's lattice: x from FX by 4 while under LANE_X − 3, y from FY by 4 while under FY_END. */
const FX = 8, FY = 24, FY_END = 134, FW = Math.ceil((LANE_X - 3 - FX) / 4), FH = Math.ceil((FY_END - FY) / 4)
/**
 * Marks every felt node within r of a point on both axes (|a − x| < r and |b − y| < r). Each point reaches only the
 * nodes round it, so the felt costs the parts' points once, not once per node (#794: scanning every point for each of
 * the ~800 nodes was most of the arcade chunk's start-up, about 150 ms at 4x on a phone).
 */
function blocked(mask: Uint8Array, pts: Pt[], r: number) {
  for (const [a, b] of pts) {
    const i0 = Math.max(0, Math.ceil((a - r - FX) / 4)), i1 = Math.min(FW - 1, Math.floor((a + r - FX) / 4))
    const j0 = Math.max(0, Math.ceil((b - r - FY) / 4)), j1 = Math.min(FH - 1, Math.floor((b + r - FY) / 4))
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (Math.abs(a - (FX + 4 * i)) < r && Math.abs(b - (FY + 4 * j)) < r) mask[j * FW + i] = 1
  }
}
/** Sparse playfield texture: a 4-cell lattice, kept clear of every part. */
export function felt(): Pt[] {
  const busy: Pt[] = [...guides, ...inlanes, ...deflector, ...slingEdges, ...laneWall, ...TARGET_PARTS.flatMap(t => t.edge)]
  const lamps: Pt[] = [...CENTRE_ARROWS, ...RETURN_ARROWS.flat(), ...orbitLamps, ...orbitArrows, ...LANE_LAMPS, apron, BONUS_LAMPS, bankLamps, outlaneLamps, [SHOOT_AGAIN]].flat()
  const mask = new Uint8Array(FW * FH)
  blocked(mask, lamps, 4); blocked(mask, busy, 3)
  const out: Pt[] = []
  for (let j = 0, y = FY; y < FY_END; j++, y += 4) for (let i = 0, x = FX; x < LANE_X - 3; i++, x += 4) {
    if (y < archY(x, 6)) continue
    if (BUMPERS.some(([bx, by]) => Math.hypot(x - bx, y - by) < 11)) continue
    if (mask[j * FW + i] || (y > 118 && Math.abs(x - MID) < 34) || (y > 112 && (x < 12 || x > 121))) continue
    out.push([x, y])
  }
  return out
}
export const FELT = felt()
