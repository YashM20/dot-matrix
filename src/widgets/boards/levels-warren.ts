/**
 * LEVELS · 05 WARREN: a top-down maze; the lantern light falls off around the red player dot. A seeded backtracker
 * carves the maze once at load, and a walk from the entry room to the exit is the player's path.
 */
import { HENRY_LEVEL } from '../creditSources'
import { clamp, hash01 } from '../../engine/math'
import { layer, type LatticeField, type WidgetPreset } from '../types'
import { lift, scene, score, title } from './levels-kit'
import { T, onLattice, type Pt } from './levels-shared'

const MZ = 9, MD = MZ * 4 + 1, MK = 3, MO: Pt = [16.5, 20]
/** Maze dots (lattice cells): 1 = wall. Rooms are 3 dots wide, walls one dot; a seeded backtracker carves it. */
const MAZE = (() => {
  const wall = new Uint8Array(MD * MD).fill(1), seen = new Uint8Array(MZ * MZ), stack: Pt[] = [[0, 0]]
  const open = (c: number, r: number) => { wall[r * MD + c] = 0 }
  const room = (i: number, j: number) => { for (let a = 1; a <= 3; a++) for (let b = 1; b <= 3; b++) open(i * 4 + a, j * 4 + b) }
  seen[0] = 1; room(0, 0)
  let step = 0
  while (stack.length) {
    const [i, j] = stack[stack.length - 1]
    const next = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as Pt[]).map(([di, dj]) => [i + di, j + dj] as Pt).filter(([a, b]) => a >= 0 && b >= 0 && a < MZ && b < MZ && !seen[b * MZ + a])
    if (!next.length) { stack.pop(); continue }
    const [a, b] = next[Math.floor(hash01(step++, 77) * next.length)]
    seen[b * MZ + a] = 1; room(a, b)
    // knock through the wall between the rooms
    if (a !== i) { const c = Math.max(a, i) * 4; for (let q = 1; q <= 3; q++) open(c, j * 4 + q) } else { const r = Math.max(b, j) * 4; for (let q = 1; q <= 3; q++) open(i * 4 + q, r) }
    stack.push([a, b])
  }
  // walk from the entry room to the exit room (BFS over room centres), one dot per step
  const prev = new Int32Array(MZ * MZ).fill(-1), queue = [0]
  prev[0] = 0
  while (queue.length) {
    const n = queue.shift()!, i = n % MZ, j = Math.floor(n / MZ)
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = i + di, b = j + dj, m = b * MZ + a
      if (a < 0 || b < 0 || a >= MZ || b >= MZ || prev[m] >= 0 || wall[(j * 4 + 2 + dj * 2) * MD + i * 4 + 2 + di * 2]) continue
      prev[m] = n; queue.push(m)
    }
  }
  const rooms: number[] = []
  for (let n = MZ * MZ - 1; n !== 0; n = prev[n]) rooms.unshift(n)
  rooms.unshift(0)
  const path: Pt[] = [[2, 2]]
  for (let q = 1; q < rooms.length; q++) {
    const [x0, y0] = path[path.length - 1], x1 = (rooms[q] % MZ) * 4 + 2, y1 = Math.floor(rooms[q] / MZ) * 4 + 2
    for (let s = 1; s <= 4; s++) path.push([x0 + ((x1 - x0) * s) / 4, y0 + ((y1 - y0) * s) / 4])
  }
  return { wall, path }
})()
const EXIT: Pt = [MD - 3, MD - 3]
const mazePos = (t: number) => {
  const n = MAZE.path.length, idx = (Math.floor(t * 5) + 60) % (n + 12)
  return { idx: Math.min(idx, n - 1), at: MAZE.path[Math.min(idx, n - 1)] }
}
const warren = (t: number): LatticeField => {
  const { idx, at: [px, py] } = mazePos(t), trail = new Set(MAZE.path.slice(0, idx).map(([c, r]) => r * MD + c))
  return onLattice(MK, MO[0], MO[1], (c, r) => {
    if (c >= MD || r >= MD) return 0
    const d = Math.hypot(c - px, r - py), lit = clamp(1 - d / 11) ** 1.3
    if (MAZE.wall[r * MD + c]) return lift(.12 + .83 * lit)
    if (c === EXIT[0] && r === EXIT[1]) return .95
    if (c === px && r === py) return 0 // the player's own site sits here
    const crumb = trail.has(r * MD + c) && (c + r) % 2 === 0 ? .3 : 0
    return Math.max(crumb, lit > 0 ? .06 + .16 * lit : 0)
  })
}
export const lvWarren: WidgetPreset = {
  id: 'lv-warren', name: 'Level 05', ...scene, animated: true,
  credit: HENRY_LEVEL,
  layers: ({ t }) => {
    const [px, py] = mazePos(t).at
    // one site a size up from the wall dots, centred on the player's lattice cell
    const at: Pt = [MO[0] + (px + .5) * MK - .5, MO[1] + (py + .5) * MK - .5]
    return [layer(warren(t), 'value'), layer(T.dots([at], MK * 1.45), 'active'), title('LEVEL 05'), score('05160')]
  },
}
