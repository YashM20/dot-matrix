/**
 * DESK · what a receipt prints (#464), read on this device when a receipt starts: today's date and time, time on the
 * site (since this page loaded), the boards this tab opened (`src/site/visit.ts`, memory only), the last card seen
 * and the dots drawn this visit (`src/site/stats.ts`). Nothing is stored or sent.
 *
 * The last card is the last card page opened, else the first card of the last board opened before this one. Its
 * stipple samples that card once (its still frame, default data) onto a 14 × 14 halftone, but only a card whose frame
 * is a pure function of its context (`canSample`): a card that keeps state on the main thread (a game, a world, a
 * visitor's focus) is never run from here, so the printer can't move its state, and a huge grid is skipped for the
 * frame time. Those print a drawn card instead. With no card seen yet the receipt prints a drawn printer; in Node
 * (goldens, checks) the date, time, time on site and dots drawn are fixed.
 */
import { dpow } from '../../engine/noise/dmath'
import { sampleLayers } from '../../engine/sampler/gridSampler'
import { dot480 } from '../../engine/theme/tokens'
import { seen } from '../../site/visit'
import { drawn } from '../../site/stats'
import { resolveWidget } from '../../site/routes'
import { catalog } from '../catalog'
import { boardLabel } from '../manifest'
import { registeredPreset } from '../registry'
import type { WidgetPreset } from '../types'
import { STIP, type Visit } from './desk-receipt'

const browser = typeof window !== 'undefined' && typeof document !== 'undefined' && typeof performance !== 'undefined'
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const p2 = (n: number) => String(Math.floor(n)).padStart(2, '0')
/** Seconds as 12:05, or 1:02:05 past an hour. */
export const clockOf = (sec: number) => { const s = Math.max(0, Math.floor(sec)), h = Math.floor(s / 3600); return h ? `${h}:${p2((s / 60) % 60)}:${p2(s % 60)}` : `${p2(s / 60)}:${p2(s % 60)}` }

/** Hand-made 14 × 14 halftones: `#` full, `+` mid, `.` faint. */
const bitmap = (rows: string[]) => {
  const a = new Float32Array(STIP * STIP)
  rows.forEach((r, y) => [...r].forEach((c, x) => { a[y * STIP + x] = c === '#' ? 1 : c === '+' ? .6 : c === '.' ? .3 : 0 }))
  return a
}
/** A printer, for a receipt with no card seen: the paper out of its top with lines on it, the body, its slot. */
export const PRINTER_STIPPLE = bitmap([
  '              ', '   ++++++++   ', '   +......+   ', '   +.####.+   ', '   +......+   ', '   +.###..+   ', '   +......+   ',
  ' ############ ', ' #++++++++++# ', ' ############ ', ' ##########.# ', ' ############ ', '  #        #  ', '              ',
])
/** A card, for a last card the printer doesn't run: a frame, a label line and a field of dots. */
export const CARD_STIPPLE = bitmap([
  '              ', ' ++++++++++++ ', ' +##.  ...  + ', ' +          + ', ' + . . . . .+ ', ' +. # # # . + ', ' + # # # # .+ ',
  ' +. # # # . + ', ' + . # # . .+ ', ' +. . . . . + ', ' +          + ', ' ++++++++++++ ', '              ', '              ',
])
const PRINTER = { name: 'PRINTER', board: 'DESK', stipple: PRINTER_STIPPLE }
/** The receipt in Node and the first frame anywhere: a fixed visit. */
export const DEMO: Visit = { date: '04 DEC 26', time: '14:32', onSite: '12:05', boards: 7, card: PRINTER, total: 48213, typed: '' }

const lum = (hex: string) => { const m = /^#([0-9a-f]{6})/i.exec(hex); if (!m) return .5; const n = parseInt(m[1], 16); return ((n >> 16) * .3 + ((n >> 8) & 255) * .59 + (n & 255) * .11) / 255 }
/**
 * Boards whose cards keep state on the main thread, and cards that do on other boards: the worker build stubs their
 * modules (vite.config.ts `mainThreadOnly`; scripts/desk.ts keeps the two lists equal).
 */
export const MAIN_THREAD_BOARDS: readonly string[] = ['pond', 'physics', 'tree', 'frames', 'arcade', 'optics', 'desk']
export const MAIN_THREAD_CARDS: readonly string[] = ['mat-ice', 'mat-kintsugi', 'light-sector']
/** Cells above which a card is too big to sample in a frame. */
const MAX_CELLS = 160 * 160
/** Whether the printer may run this card's layers: a pure card (no game, typing, held keys, media, live feed or handover) of a modest size. */
export function canSample(p: WidgetPreset, board = catalog.find(r => r[0] === p.id)?.[2] ?? ''): boolean {
  if (p.playing || p.typing || p.keys || p.media || p.liveData || p.handover) return false
  if (MAIN_THREAD_BOARDS.includes(board) || MAIN_THREAD_CARDS.includes(p.id)) return false
  return p.grid.cols * p.grid.rows <= MAX_CELLS
}
const stipples = new Map<string, Float32Array | null>()
/** A card's still frame as a STIP × STIP halftone (0 to 1), or null when it draws nothing on the CPU or may not be run. */
export function stippleOf(p: WidgetPreset): Float32Array | null {
  if (stipples.has(p.id)) return stipples.get(p.id)!
  if (!canSample(p)) { stipples.set(p.id, null); return null }
  let out: Float32Array | null = null
  try {
    const pitch = p.grid.pitch ?? 2.25, w = p.grid.cols * pitch, h = p.grid.rows * pitch, side = Math.max(w, h)
    const dots = sampleLayers(p.layers({ t: 0, data: { ...p.defaults }, reducedMotion: true, grid: p.grid }), p.grid, p.style, dot480)
    const bins = new Float32Array(STIP * STIP)
    for (const d of dots) {
      const i = Math.min(STIP - 1, Math.floor(((d.x + (side - w) / 2) / side) * STIP)), j = Math.min(STIP - 1, Math.floor(((d.y + (side - h) / 2) / side) * STIP))
      if (i >= 0 && j >= 0) bins[j * STIP + i] += d.r * d.r * d.opacity * lum(d.color)
    }
    const sorted = [...bins].sort((a, b) => a - b), top = sorted[Math.floor(sorted.length * .94)] || sorted[sorted.length - 1]
    if (top > 0) out = bins.map(v => { const x = Math.min(1, v / top); return x < .12 ? 0 : dpow(x, .8) })
  } catch { out = null }
  stipples.set(p.id, out)
  return out
}

/** The first words of `s` that fit `n` glyphs (upper case), or its first `n` glyphs. */
export const words = (s: string, n: number) => {
  const w = s.toUpperCase().split(/\s+/).filter(Boolean)
  let out = ''
  for (const x of w) { const next = out ? `${out} ${x}` : x; if (next.length > n) break; out = next }
  return out || s.toUpperCase().slice(0, n)
}
/** The last card this tab saw, with its stipple; the drawn printer when there is none to sample. */
function lastCard(self: string): Visit['card'] {
  const route = seen.card ? resolveWidget({ key: seen.card, scope: '' }, catalog) : undefined
  let id = route && route.slug !== self ? route.slug : ''
  if (!id) {
    const board = [...seen.boards].reverse().find(b => b !== 'desk')
    id = board ? catalog.find(r => r[2] === board)?.[0] ?? '' : ''
  }
  const p = id ? registeredPreset(id) : undefined
  if (!p) return PRINTER
  const board = catalog.find(r => r[0] === p.id)?.[2] ?? ''
  return { name: words(p.name, 11), board: board ? words(boardLabel(board), 11) : '', stipple: stippleOf(p) ?? CARD_STIPPLE }
}
/** What a receipt reads from this tab, as a key: a still receipt is printed again when it changes. */
export const visitKey = () => `${seen.boards.join()}|${seen.card}|${browser ? drawn.dots : 0}`

/** The visit now, for a receipt starting now. In Node the clock and the dots are fixed; boards and the card are what this tab noted (none: the demo's). */
export function visitNow(self: string, typed: string): Visit {
  if (!browser) return seen.boards.length || seen.card ? { ...DEMO, boards: new Set([...seen.boards, 'desk']).size, card: lastCard(self), typed } : { ...DEMO, typed }
  const d = new Date()
  return {
    date: `${p2(d.getDate())} ${MONTHS[d.getMonth()]} ${p2(d.getFullYear() % 100)}`, time: `${p2(d.getHours())}:${p2(d.getMinutes())}`,
    onSite: clockOf(performance.now() / 1000), boards: new Set([...seen.boards, 'desk']).size, card: lastCard(self), total: drawn.dots, typed,
  }
}
