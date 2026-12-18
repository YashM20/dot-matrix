/**
 * The timeline strip's model (E4, #18), without React: where a time sits on the strip and back, and its lanes.
 *
 * - **Time mapping:** the strip spans 0..length seconds over its lane width. `timeAt` turns a pointer x into a time
 *   (clamped, to the hundredth, as the ANIMATE scrub slider steps), `fracAt` a time into a 0..1 place.
 * - **Lanes:** one for the motion (the enter / change / exit spans, as the TRACKS in ANIMATE), one per data key the
 *   change track moves (its value in the first state, the change's eased progress, then the second), and one per binding a source drives. An LFO's
 *   lane is its wave over the timeline; a clock, the pointer or a fixture does not follow t, so its lane is flat at
 *   its reading now and says LIVE.
 * - **Marks:** the change pair's two states, where each starts on the timeline.
 */
import { ease } from '../../engine/motion'
import type { StudioCard } from '../studio/doc'
import { changePair, DEFAULT_LFO, lfoValue, sourceValue, SOURCES, stateData, trackSpans, type TrackSpan } from '../studio/playback'
import { drives, isParamKey } from '../studio/params'
import { targetsOf } from './bindings'

/** The time (seconds) at x px along a lane `width` px wide, for a timeline `length` s: clamped, to 0.01 s. */
export function timeAt(x: number, width: number, length: number): number {
  if (!(width > 0) || !(length > 0)) return 0
  const t = Math.max(0, Math.min(1, x / width)) * length
  return Math.round(t * 100) / 100
}
/** Where time `t` sits along the strip, 0..1 (clamped). */
export const fracAt = (t: number, length: number) => (length > 0 ? Math.max(0, Math.min(1, t / length)) : 0)
/** A keyboard step on the strip: arrows move 0.1 s (Shift 1 s), Home and End go to the ends; undefined for other keys. */
export function stepTime(key: string, t: number, length: number, big = false): number | undefined {
  const d = big ? 1 : .1
  const next = key === 'ArrowLeft' || key === 'ArrowDown' ? t - d : key === 'ArrowRight' || key === 'ArrowUp' ? t + d : key === 'Home' ? 0 : key === 'End' ? length : undefined
  return next === undefined ? undefined : Math.round(Math.max(0, Math.min(length, next)) * 100) / 100
}

export type Lane =
  | { kind: 'motion'; id: 'motion'; label: string; spans: TrackSpan[] }
  | { kind: 'key'; id: string; label: string; sub: string; key: string; from: number; to: number; span: TrackSpan }
  | { kind: 'binding'; id: string; label: string; sub: string; key: string; live: boolean; at: (t: number) => number }

const LABEL = new Map(SOURCES.map(s => [s.id, s.label]))
const fmt = (v: number) => (Math.abs(v) >= 10 ? v.toFixed(0) : +v.toFixed(2)).toString()

/**
 * The strip's lanes for a card: motion first, then each data key whose value differs between the change pair's two
 * states, then each driving binding (`now`: the wall clock a live source reads). `dataKeys` as the DATA panel lists them.
 */
export function lanesOf(card: StudioCard, dataKeys: readonly string[], now = Date.now()): Lane[] {
  const spans = trackSpans(card), lanes: Lane[] = [{ kind: 'motion', id: 'motion', label: 'MOTION', spans }]
  const [a, b] = changePair(card), A = stateData(card, a), B = stateData(card, b)
  const driven = new Set(card.bindings.filter(drives).map(x => x.key))
  for (const k of dataKeys) {
    if (isParamKey(k) || driven.has(k)) continue
    const from = A[k] ?? 0, to = B[k] ?? 0
    if (from !== to) lanes.push({ kind: 'key', id: `key:${k}`, label: `DATA.${k}`.toUpperCase(), sub: `${fmt(from)} → ${fmt(to)}`, key: k, from, to, span: spans[1] })
  }
  const names = new Map(targetsOf(card, dataKeys).map(x => [x.key, x.label]))
  for (const x of card.bindings) {
    if (!drives(x)) continue
    const src = x.source!, live = src !== 'lfo', reading = live ? sourceValue(src, 0, now) : 0
    const at = src === 'lfo' ? (t: number) => lfoValue(x.lfo ?? DEFAULT_LFO, t) : () => reading
    lanes.push({ kind: 'binding', id: `bind:${x.key}`, label: names.get(x.key) ?? x.key.toUpperCase(), sub: `${LABEL.get(src) ?? src}${live ? ' · LIVE' : ''}`, key: x.key, live, at })
  }
  return lanes
}
/** A lane's 0..1 height at time t (a key lane: its first state's value until the change, the eased change, then the second). */
export function laneValue(lane: Lane, t: number): number | undefined {
  if (lane.kind === 'binding') return lane.at(t)
  if (lane.kind === 'key') {
    const { t0, t1, motion } = lane.span, lo = Math.min(lane.from, lane.to), hi = Math.max(lane.from, lane.to)
    const p = t <= t0 ? 0 : t >= t1 || t1 <= t0 ? 1 : ease[motion.ease]((t - t0) / (t1 - t0))
    const v = lane.from + (lane.to - lane.from) * p
    return hi > lo ? (v - lo) / (hi - lo) : .5
  }
  return undefined
}
/** The track a motion lane is in at t (enter / change / exit), or undefined between them. */
export function trackAt(spans: TrackSpan[], t: number): TrackSpan | undefined {
  return spans.find(s => s.t1 > s.t0 && t >= s.t0 && t <= s.t1)
}
/** The states marked on the strip: the change pair's first at 0, its second where the change starts (one mark when they match). */
export function stateMarks(card: StudioCard): { name: string; t: number }[] {
  const [a, b] = changePair(card)
  if (!a) return []
  return a === b ? [{ name: a, t: 0 }] : [{ name: a, t: 0 }, { name: b, t: Math.min(Math.max(0, card.timeline.changeAt), card.timeline.length) }]
}
