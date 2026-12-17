/**
 * LEVELS · STACK (#653): a tower climbs a shaft into the night, one row of big dots at a time. The sliding row is the
 * card's one red, the thing the moment is about: press and it drops onto the row below, and what hangs past that row's
 * ends breaks off and falls away grey. The tower greys with depth below the top row (fog), the rails scroll a dot a
 * row as the camera climbs, and the stars behind move at a quarter of its pace.
 *
 * The game is `src/game/mini/stack.ts`, a pure sim at 60 Hz; the arcade board's session (`./arcade-kit.ts`) runs it:
 * an attract loop (the autopilot from seed `SEED`, a pure function of t) until the first press, presses timed to the
 * step, a pause when the clock jumps, reduced motion as a still until a press starts a game (`playing`, #495), and a
 * pure draw (#565) that draws the game as it stands. Keys: the card is one button (Space or Enter when it has focus);
 * the card page adds Space, Up and W. The game state lives on the main thread with the input; the sampling worker
 * draws the attract loop while nobody plays (`localState`, #707).
 */
import type { Field, Layer } from '../../engine/types'
import { hash01 } from '../../engine/math'
import { STACK_W, stack, stackAt, type Stack } from '../../game/mini/stack'
import { TILE, layer, layoutFor, type WidgetContext, type WidgetPreset } from '../types'
import { PLAY_BOX, focusRing, message, session, type View } from './arcade-kit'
import { scene, score, title, valued } from './levels-kit'

const T = layoutFor(TILE)
type V3 = [number, number, number]
const KEY = 'drop'
/** Lattice pitch (cells), the base row's centre row at camera 0, rows the top sits above the base before the camera climbs. */
export const K = 6, GROUND = 134, CLIMB = 13
const SIZE = K * .82
/** Column c's centre and row r's, `cam` rows climbed. */
export const colX = (c: number) => 72 - ((STACK_W - 1) * K) / 2 + c * K
const rowY = (r: number, cam: number) => Math.round(GROUND - (r - cam) * K)
/** Frames the camera takes to climb a row; how long a cut piece falls before it is gone. */
const EASE = 10, G = 260

/** Rows the camera has climbed for a tower `h` rows high, eased over the frames since the last drop (whole cells). */
function camera(s: Stack): number {
  const want = (h: number) => Math.max(0, h - CLIMB)
  const u = Math.min(1, (s.frame - s.landAt) / EASE), from = want(s.height - (s.landAt >= 0 && !s.over ? 1 : 0)), to = want(s.height)
  return Math.round((from + (to - from) * (u * u * (3 - 2 * u))) * K) / K
}

/** Stars behind the shaft, a quarter of the camera's pace, wrapping round 160 rows. */
const STARS: V3[] = Array.from({ length: 34 }, (_, n): V3 => [Math.round(4 + hash01(n, 61) * 136), Math.round(hash01(n, 62) * 160), .2 + .35 * hash01(n, 63)])
const stars = (cam: number): V3[] => STARS.flatMap(([x, y, v]): V3[] => {
  const yy = ((Math.round(y + cam * K * .25) % 160) + 160) % 160 - 8
  // clear of the HUD row
  return yy < 16 || yy > 142 ? [] : [[x, yy, v]]
})

/**
 * The hive's spires on the ground behind the tower, at half the camera's pace: dark slabs with a few lit windows, on
 * the card grid. `base` is the ground row on screen; zero above the tallest spire.
 */
const spireTop = (x: number) => { const n = Math.floor((x + 3) / 9); return 12 + Math.round(30 * hash01(n, 64) ** 1.5) }
function spires(base: number): Field {
  const f: Field = (u, v) => {
    const x = Math.round(u * 143), y = Math.round(v * 143), up = base - y, h = spireTop(x)
    if (up < 0 || up > h) return 0
    const n = Math.floor((x + 3) / 9), col = (x + 3) % 9
    if (col === 0) return 0
    if (up === h) return .3
    const lit = col % 3 === 2 && up % 4 === 2 && hash01(n * 31 + col, up) < .35
    return lit ? .55 : .16
  }
  f.bounds = [0, Math.max(0, base - 44), 143, Math.min(143, Math.max(0, base))]
  return f
}

export function stackLayers(s: Stack, mode: View<Stack>['mode'], t: number, still: boolean): Layer[] {
  const cam = camera(s), top = s.height - 1, out: Layer[] = []
  out.push(layer(valued(stars(cam), .9), 'value'))
  // the rails: a dot a row, scrolling with the camera; every fifth row a brighter tick
  const rail: V3[] = []
  for (let r = Math.floor(cam) - 2; r < cam + 22; r++) {
    const y = rowY(r, cam)
    if (y < 16 || y > 142) continue
    const tick = r % 5 === 0 && r >= 0
    for (const x of [colX(-1) - 2, colX(STACK_W) + 2]) rail.push([x, y, tick ? .6 : .22])
  }
  out.push(layer(valued(rail, 1.4), 'value'))
  // the ground under the base, while the camera is low, and the spires on it, sinking at half the pace
  const gy = rowY(0, cam) + K, sb = Math.round(GROUND + K + (cam * K) / 2)
  if (sb - 44 < 142) out.push(layer(spires(sb), 'value'))
  if (gy < 142) out.push(layer(valued(Array.from({ length: 33 }, (_, i): V3 => [8 + i * 4, gy, .45]).concat(Array.from({ length: 22 }, (_, i): V3 => [16 + i * 5.5, gy + 4, .2])).filter(([, y]) => y <= 142), 1.6), 'value'))
  // the tower: fogged with depth below the top row, the left block of each row lit, the right in shade
  const blocks: V3[] = []
  s.rows.forEach(([x0, w], i) => {
    const r = s.height - s.rows.length + i, y = rowY(r, cam), d = top - r
    if (y < 16 || y > 142) return
    const flash = d === 0 && s.perfect && s.frame - s.landAt < 18 && !still
    const v = flash ? 1 : Math.max(.42, .9 - .035 * d)
    for (let c = 0; c < w; c++) blocks.push([colX(x0 + c), y, Math.min(1, v * (c === 0 ? 1.08 : c === w - 1 ? .82 : 1))])
  })
  out.push(layer(valued(blocks, SIZE), 'value'))
  // the cut pieces fall away from the tower and grey as they go
  const debris: V3[] = []
  for (const c of s.cuts) {
    const age = (s.frame - c.at) / 60, side = c.x0 + c.w / 2 < STACK_W / 2 ? -1 : 1
    for (let i = 0; i < c.w; i++) {
      const x = Math.round(colX(c.x0 + i) + side * age * 14), y = Math.round(rowY(c.row, cam) + .5 * G * age * age)
      if (y <= 142) debris.push([x, y, Math.max(.15, .6 - age * .45)])
    }
  }
  out.push(layer(valued(debris, SIZE), 'value'))
  // the sliding row: the one red
  if (!s.over) {
    const y = rowY(s.height, cam), p = stackAt(s)
    out.push(layer(T.dots(Array.from({ length: s.w }, (_, c) => [colX(p + c), y] as [number, number]), SIZE), 'active'))
    // the height beside it
    out.push(layer(T.text(String(s.height), colX(STACK_W) + 6, y - 3), 'idle'))
  }
  if (s.perfect && s.frame - s.landAt < 40 && !s.over && mode === 'play') out.push(layer(T.text('PERFECT', 72, rowY(top, cam) + 6, { align: 'center' }), 'value'))
  out.push(title('STACK'), score(String(Math.min(99999, s.score)).padStart(5, '0')))
  const blink = still || t % 1.2 < .8
  if (mode === 'attract' && blink) out.push(...message(['PUSH START', 'TAP TO DROP'], 22))
  if (mode === 'paused') out.push(...message(['PAUSED', 'TAP TO GO ON'], 22))
  return out
}

export const SEED = 23, LOOP = 24, STILL_T = 9
export const stackSession = session(stack, { key: KEY, kind: 'press', loop: LOOP, seed: SEED, still: STILL_T })

function frame(ctx: WidgetContext): Layer[] {
  const v = stackSession.frame(ctx), still = !!ctx.reducedMotion && !ctx.playing
  const out = stackLayers(v.s, v.mode, still ? 0 : ctx.t, still)
  // three lines: the tower's top row sits just under the third
  if (v.mode === 'over') out.push(...message(['TOPPLED', `${v.record ? 'NEW BEST' : 'SCORE'} ${v.s.score}`, 'TAP TO PLAY AGAIN'], 22))
  return [...out, ...focusRing(ctx, KEY)]
}

export const lvStack: WidgetPreset = {
  id: 'lv-stack', name: 'Stack', ...scene, animated: true, fps: 30, concept: false,
  defaults: { [KEY]: 0 },
  controls: [{ key: KEY, kind: 'button', box: PLAY_BOX, label: 'Stack: press to drop the sliding row' }],
  keys: { Space: KEY, ArrowUp: KEY, KeyW: KEY },
  layers: frame,
  playing: () => stackSession.playing(),
  localState: () => stackSession.local(),
}
