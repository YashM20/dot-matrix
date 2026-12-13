/**
 * The pond's moon (#696) for `pnpm verify`: at night the koi scene drew the moon's reflection as a long broken column
 * of bright `-` glyphs, which read as a stray straight line in the water. Now it is a small disc at the moon's place.
 *
 *   pnpm exec tsx scripts/verify/pond-moon.ts
 *
 * At full night the koi's whites come down a tone, so the only bright (`value`) marks left are the moon, wave crests
 * and pellets. In a 5-cell-wide band, no chain of bright dots (gaps up to 12 cells, three tiles) may run longer than
 * MAX_RUN cells. The old column ran 40 to 93 cells; the disc stays under 30. The card's cell grid is the same at every
 * size (a phone only draws it smaller and at a lower fps), so one sample covers phone and desktop.
 */
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { moonAcross } from '../../src/engine/life/sky'
import { pondKoi } from '../../src/widgets/boards/pond/koi'
import { mirrorPond } from '../../src/widgets/boards/mirror-pond'
import type { WidgetPreset } from '../../src/widgets/types'
import { freezeWallClock } from '../lib/freeze'
import { pitchOf, theme, visible } from '../lib/stats'
import { checker, type Assert } from '../lib/check'

const N = 144, BAND = 5, GAP = 12, MAX_RUN = 40
const NIGHT: [number, number][] = [[21, 15], [23, 0], [2, 0], [4, 30]]
const TIMES = [0, 3.5, 7, 15.5, 26, 33, 39, 45]
const LOOKS: [string, WidgetPreset, Record<string, number>][] = [
  ['pond-koi', pondKoi, {}],
  ['pond-koi TYPE', pondKoi, { glyphs: 1 }],
  ['pond-koi day 411', pondKoi, { day: 411 }],
  // with the camera live: at rest the card draws its hand and ripple rings over the pond (#694), long on purpose
  ['mirror-pond', mirrorPond, { cam: 1, camState: 2 }],
]

/** The card's bright dots as a cell mask. */
function bright(p: WidgetPreset, t: number, data: Record<string, number>): Uint8Array {
  const pitch = pitchOf(p), g = new Uint8Array(N * N)
  for (const d of sampleLayers(p.layers({ t, data: { ...p.defaults, ...data } }), p.grid, p.style, theme)) {
    if (!visible(d) || d.color !== theme.value) continue
    const x = Math.round(d.x / pitch - .5), y = Math.round(d.y / pitch - .5)
    if (x >= 0 && x < N && y >= 0 && y < N) g[y * N + x] = 1
  }
  return g
}
/** The longest vertical chain of lit cells in any BAND-wide band below the label row: [length, x, y]. */
function longestRun(g: Uint8Array): [number, number, number] {
  let best = 0, bx = 0, by = 0
  for (let x = 0; x + BAND <= N; x++) {
    let start = -1, last = -1
    for (let y = 11; y < N; y++) {
      let on = false
      for (let k = 0; k < BAND && !on; k++) on = g[y * N + x + k] === 1
      if (!on) continue
      if (start < 0 || y - last > GAP + 1) start = y
      last = y
      if (last - start + 1 > best) { best = last - start + 1; bx = x; by = start }
    }
  }
  return [best, bx, by]
}

export function pondMoonChecks(assert: Assert) {
  const lines: string[] = [], missing: string[] = [], RealDate = globalThis.Date
  let worst = 0
  try {
    for (const [name, p, data] of LOOKS) for (const [h, m] of NIGHT) {
      freezeWallClock(2026, 0, 1, h, m)
      const mx = moonAcross(h + m / 60) * N
      for (const t of TIMES) {
        const g = bright(p, t, data), [n, x, y] = longestRun(g)
        worst = Math.max(worst, n)
        if (n > MAX_RUN) lines.push(`${name} ${h}:${String(m).padStart(2, '0')} t ${t}: ${n} cells at x ${x}, y ${y}`)
        // the moon still shows: bright dots within 16 cells of its x (ripples sway it up to a radius). Before 5:00 the
        // moon sits under the third lily pad's drift, and a pad may cover it, so that hour is left out here
        if (h === 4) continue
        let near = 0
        for (let yy = 11; yy < N; yy++) for (let xx = Math.max(0, Math.ceil(mx - 16)); xx < Math.min(N, mx + 16); xx++) near += g[yy * N + xx]
        if (near < 12) missing.push(`${name} ${h}:${m} t ${t}: ${near} dots`)
      }
    }
  } finally { globalThis.Date = RealDate }
  assert(`pond: at night no straight vertical run of bright dots longer than ${MAX_RUN} cells (the old moon column, #696)`, !lines.length, lines.slice(0, 4).join('; ') || `longest ${worst}`)
  assert('pond: at night the moon still shows near its place on its arc', !missing.length, missing.slice(0, 4).join('; '))
}

if (/verify[\\/]pond-moon\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('pond moon')
  pondMoonChecks(assert)
  done('pond moon checks passed')
}
