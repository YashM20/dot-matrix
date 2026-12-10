/**
 * Motion voice note (#668): a voice message player whose icon is made of dots that travel. Tap PLAY and its
 * dots fly into PAUSE while the note plays; at the end they gather into REPLAY, then settle back into PLAY.
 * Each change is an optimal-transport migration (`engine/migrate/transport`): every dot gets its own place in
 * the next icon and the pairing keeps the paths short, so dots that are already close barely move. PLAY into
 * PAUSE splits 9 dots, PAUSE into REPLAY lets 18 spares fade where they stand, REPLAY into PLAY splits again.
 *
 * At rest every icon dot sits on whole cells (3-cell pitch); in flight they leave the grid, the farthest first,
 * so all of them land together. The red is the waveform bar playing now.
 */
import type { Layer, Tone } from '../../engine/types'
import { ease } from '../../engine/motion/easing'
import { transport, TRANSPORT_STRIDE, type Transport, type TransportDot } from '../../engine/migrate/transport'
import { layer } from '../types'
import { PRESS, T, at, loopCard, span, type Pt } from './motion-kit'

// ── the icons: hand-made 11 × 11 bitmaps on a 3-cell pitch ──────────────────
const PLAY = [
  '.##........', '.###.......', '.#####.....', '.######....', '.########..', '.#########.',
  '.########..', '.######....', '.#####.....', '.###.......', '.##........',
]
const PAUSE = Array.from({ length: 11 }, () => '.###...###.')
const REPLAY = [
  '......#....', '...#####...', '..######...', '.##...#..#.', '##.......##', '##.......##',
  '##.......##', '##.......##', '.##.....##.', '..#######..', '...#####...',
]
const ICON = { cx: 72, cy: 62, pitch: 3, size: 2.5 }
/** An icon's dots in card cells: whole cells, centred on the button. */
const dotsOf = (rows: string[]): TransportDot[] => rows.flatMap((row, j) => [...row].flatMap((ch, i) =>
  ch === '#' ? [{ x: ICON.cx + (i - 5) * ICON.pitch, y: ICON.cy + (j - 5) * ICON.pitch, r: ICON.size }] : []))
const ICONS = { play: dotsOf(PLAY), pause: dotsOf(PAUSE), replay: dotsOf(REPLAY) }
type IconId = keyof typeof ICONS

// ── the loop (seconds) ──────────────────────────────────────────────────────
/** Tap at TAP, the note plays for NOTE, each icon change takes FLY; DONE waits before the icon resets. */
const V = { tap: .5, press: .15, note: 3.2, fly: .7, done: 1.2, period: 7.1 }
const playEnd = V.tap + V.note, reset = playEnd + V.fly + V.done
/** The three changes: when each starts, from and to, and how unequal counts travel. */
const MOVES = [
  { t0: V.tap, from: 'play', to: 'pause', spares: 'split' },
  { t0: playEnd, from: 'pause', to: 'replay', spares: 'fade' },
  { t0: reset, from: 'replay', to: 'play', spares: 'split' },
] as const
/** Each move's pairing is built the first time it flies, then reused; a frame writes into one buffer. */
const built: (Transport | undefined)[] = []
const move = (i: number) => (built[i] ??= transport(ICONS[MOVES[i].from], ICONS[MOVES[i].to], { spares: MOVES[i].spares, stagger: .3, arc: .12, ease: ease.emphasized }))
const frameBuf = new Float64Array(Math.max(...Object.values(ICONS).map(d => d.length)) * TRANSPORT_STRIDE)

/** Which icon rests at loop time `lt`, or the move in flight and its progress. */
function iconAt(lt: number): { rest: IconId } | { move: number; p: number } {
  for (let i = MOVES.length - 1; i >= 0; i--) {
    const m = MOVES[i]
    if (lt >= m.t0) return lt < m.t0 + V.fly ? { move: i, p: (lt - m.t0) / V.fly } : { rest: m.to }
  }
  return { rest: 'play' }
}

/** A move's frame as site layers: in-flight sizes snap to quarter steps of the icon dot, so a frame is a few layers. */
function flightLayers(m: Transport, p: number): Layer[] {
  const f = m.frame(p, frameBuf), groups = new Map<number, Pt[]>()
  for (let k = 0; k < m.count; k++) {
    const w = k * TRANSPORT_STRIDE, q = Math.round((f[w + 2] / ICON.size) * 4)
    if (q <= 0) continue
    let g = groups.get(q)
    if (!g) groups.set(q, (g = []))
    g.push([f[w], f[w + 1]])
  }
  return [...groups].map(([q, pts]) => layer(T.dots(pts, (ICON.size * q) / 4, undefined, 0), 'value'))
}

// ── the waveform: 23 bars of dots 2 cells apart, heights hand-set ───────────
const WAVE = { x0: 17, dx: 5, cy: 110, sp: 2, size: 1.6 }
const HEIGHTS = [2, 3, 5, 4, 6, 3, 2, 4, 6, 5, 3, 4, 2, 3, 5, 6, 4, 3, 5, 2, 3, 2, 1]
const bars: Pt[][] = HEIGHTS.map((h, i) => Array.from({ length: h }, (_, j): Pt => [WAVE.x0 + i * WAVE.dx, WAVE.cy + (j - (h - 1) / 2) * WAVE.sp]))
/** Bars before the playhead in value, the bar under it in red while playing, the rest in mid. */
function wave(played: number, playing: boolean): Layer[] {
  const n = bars.length, head = Math.min(n - 1, Math.floor(played * n)), done = played >= 1
  const tone = (i: number): Tone => (done || i < head ? 'value' : i === head && playing ? 'active' : 'mid')
  const by = new Map<Tone, Pt[]>()
  bars.forEach((b, i) => { const t = tone(i), g = by.get(t); if (g) g.push(...b); else by.set(t, [...b]) })
  return [...by].map(([t, pts]) => layer(T.dots(pts, WAVE.size), t))
}
const clock = (s: number) => `0:${String(Math.floor(s)).padStart(2, '0')}`

export const voiceCard = loopCard({
  id: 'mo-voice', name: 'Voice Note', period: V.period, settled: 2.6, fps: 24,
  draw: lt => {
    const played = span(lt, V.tap, V.note), playing = lt >= V.tap && lt < playEnd
    const pv = lt >= V.tap && lt < V.tap + V.press ? PRESS : 1, now = iconAt(lt)
    const icon = 'rest' in now ? [layer(T.dots(ICONS[now.rest].map((d): Pt => [d.x, d.y]), ICON.size, undefined, 0), 'value')] : flightLayers(move(now.move), now.p)
    return [
      layer(T.text('VOICE NOTE', 6, 16), 'mid'),
      layer(T.text(clock(playing ? played * V.note : lt >= playEnd && lt < reset ? V.note : 0), 138, 16, { align: 'right' }), playing ? 'value' : 'mid'),
      layer(at(T.dotRing(ICON.cx, ICON.cy, 36, { spacing: 2.6, size: 1.3 }), pv), playing ? 'idle' : 'mid'),
      ...icon,
      ...wave(lt < reset ? played : 0, playing),
    ]
  },
  foot: lt => {
    const now = iconAt(lt)
    if ('move' in now) { const m = MOVES[now.move]; return [m.to === 'pause' ? 'PLAYING' : m.to === 'replay' ? 'PLAYED' : 'READY', `${ICONS[m.from].length} → ${ICONS[m.to].length} DOTS`] }
    return [now.rest === 'pause' ? 'PLAYING' : now.rest === 'replay' ? 'PLAYED' : 'READY', `${ICONS[now.rest].length} DOTS`]
  },
})
