/**
 * LEVELS · the two space stages: 06 VOID, a warp starfield whose streaks grow and brighten as they near, with the hive
 * waiting at the centre, and 07 QUEEN, the boss, a lattice-4 sprite whose one red eye lights the shell around it.
 * The playable game (`src/game/`) draws the same queen from here, through `./levels.ts`.
 */
import { HENRY_LEVEL } from '../creditSources'
import { clamp, hash01 } from '../../engine/math'
import { layer, type WidgetPreset } from '../types'
import { SHIP } from '../sprites'
import { lift, scene, score, title, valued } from './levels-kit'
import { T, onLattice, sprite, type Pt, type V3 } from './levels-shared'

// ── 06 void: warp starfield; streaks grow and brighten as they near, the hive waits at the centre ─
const WARP = { cx: 72, cy: 78, f: 24, depth: 4, speed: 1.5, trail: .45 }
const WARP_STARS = Array.from({ length: 120 }, (_, n) => {
  const a = hash01(n, 51) * Math.PI * 2, r = .12 + 1.3 * Math.sqrt(hash01(n, 52))
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, z: hash01(n, 53) * WARP.depth }
})
const warpSites = (t: number) => {
  const bands: V3[][] = [[], [], []]
  for (const s of WARP_STARS) {
    const z = ((((s.z - t * WARP.speed) % WARP.depth) + WARP.depth) % WARP.depth) + .15
    const b = clamp(1.15 - z / WARP.depth) ** 1.2, band = z < 1.2 ? 0 : z < 2.6 ? 1 : 2
    const [hx, hy] = [WARP.cx + (WARP.f * s.x) / z, WARP.cy + (WARP.f * s.y) / z], [tx, ty] = [WARP.cx + (WARP.f * s.x) / (z + WARP.trail), WARP.cy + (WARP.f * s.y) / (z + WARP.trail)]
    const L = Math.hypot(hx - tx, hy - ty), n = Math.max(1, Math.round(L / 1.6))
    for (let q = 0; q <= n; q++) {
      const x = Math.round(hx + ((tx - hx) * q) / n), y = Math.round(hy + ((ty - hy) * q) / n)
      if (x < 1 || x > 142 || y < 15 || y > 142 || (y > 128 && Math.abs(x - 72) < 30)) continue
      bands[band].push([x, y, b * (1 - (.75 * q) / (n + 1))])
    }
  }
  return bands
}
export const lvVoid: WidgetPreset = {
  id: 'lv-void', name: 'Level 06', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const [near, mid, far] = warpSites(t)
    return [
      layer(valued(far, .8), 'value'), layer(valued(mid, 1.1), 'value'), layer(valued(near, 1.5), 'value'),
      layer({ ...T.dotRing(WARP.cx, WARP.cy, 7, { spacing: 2.3, size: .9 }), field: () => .35 }, 'value'),
      layer(T.dots([[WARP.cx, WARP.cy]], 4.5), 'active'),
      layer(T.text('HIVE 0.4 LY', 72, 134, { align: 'center' }), 'idle'),
      title('LEVEL 06'), score('06600'),
    ]
  },
}

// ── 07 queen: the boss, a lattice-4 sprite whose one red eye lights the shell around it ─────────
/** Left half + centre column of the queen (mirrored): 9/6/3 = lit top, body, shadow; E = the eye. */
const QUEEN_HALF = [
  '..9........', '...9.......', '....9......', '....9999999', '...66666666', '..666666666', '.6666666EEE', '66666666EEE',
  '666666666EE', '66.66666666', '.3333333333', '33..333.333', '3...3.3..33', '3..3...3...', '..3.....3..',
]
export const QUEEN = QUEEN_HALF.map(s => s + [...s.slice(0, 10)].reverse().join(''))
export const QK = 4, QW = QUEEN[0].length, EYE: Pt = [10, 7]
/** Shell tones 9/6/3 → lit top, body, underside; the open eye is emissive, so shell dots near it brighten. */
const queenBody = (open: boolean, ox: number, oy: number) => onLattice(QK, ox, oy, (c, r) => {
  const ch = QUEEN[r]?.[c]
  if (!ch || ch === '.') return 0
  if (ch === 'E') return open ? 0 : r === EYE[1] ? .5 : 0 // shut: a lid line
  const glow = open ? .45 * Math.exp(-Math.hypot(c - EYE[0], r - EYE[1]) / 2.4) : 0
  return Math.min(.95, lift(+ch / 9) + glow)
})
/** The eye, with a void pupil that follows the player's ship. */
const queenEye = (look: number, ox: number, oy: number) => onLattice(QK, ox, oy, (c, r) => (QUEEN[r]?.[c] === 'E' && !(r === EYE[1] && c === EYE[0] + look) ? 1 : 0))
const SHIP_K = 1.3
export const lvQueen: WidgetPreset = {
  id: 'lv-queen', name: 'Level 07', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const ox = 30 + Math.round(3 * Math.sin(t * .7)), oy = 20 + Math.round(2 * Math.sin(t * 1.4)), mid = ox + (QW * QK) / 2
    const shipX = 72 + Math.round(30 * Math.sin(t * .9)), look = shipX < mid - 12 ? -1 : shipX > mid + 12 ? 1 : 0
    const open = !(t % 4 > 2.6 && t % 4 < 2.85)
    // three bullet columns falling from the mandibles, 20 cells/s
    const shots: Pt[] = [-16, 0, 16].flatMap((dx, n) => [0, 1, 2].map(q => [mid + dx, oy + 62 + ((t * 20 + n * 17 + q * 5) % 48)] as Pt)).filter(([, y]) => y < 112)
    const HP = 20, hp = 13
    return [
      layer(queenBody(open, ox, oy), 'value'), layer(queenEye(look, ox, oy), 'active'),
      layer(T.dots(shots, 1.5), 'value'),
      layer(sprite(SHIP, SHIP_K, shipX - 5.85, 116), 'value'),
      layer(T.text('QUEEN', 5, 134), 'idle'),
      layer(T.dots(Array.from({ length: hp }, (_, n) => [38 + n * 5.25, 137] as Pt), 2), 'value'),
      layer(T.dots(Array.from({ length: HP - hp }, (_, n) => [38 + (n + hp) * 5.25, 137] as Pt), 2), 'faint'),
      title('LEVEL 07'), score('08420'),
    ]
  },
}
