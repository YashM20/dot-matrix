/** Undo history (doc.ts) of any immutable document: a Studio card, the MAKE editor's multi-frame document. */
import { type StudioCard } from './doc-model'

// ── undo / redo ────────────────────────────────────────────────────────────
/** Undo history of any immutable document (a Studio card, the MAKE editor's multi-frame document). */
export interface History<T = StudioCard> { past: T[]; present: T; future: T[]; tag?: string; at: number }
export const HISTORY_LIMIT = 100
/** Edits with the same `tag` within this many ms merge into one undo step (typing, dragging a slider). */
export const COALESCE_MS = 700
export const historyOf = <T = StudioCard>(present: T): History<T> => ({ past: [], present, future: [], at: 0 })
export function commit<T>(h: History<T>, next: T, tag?: string, now = Date.now()): History<T> {
  if (next === h.present) return h
  if (tag && tag === h.tag && now - h.at < COALESCE_MS && h.past.length) return { ...h, present: next, future: [], at: now }
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [], tag, at: now }
}
export const undo = <T>(h: History<T>): History<T> => h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future], at: 0 } : h
export const redo = <T>(h: History<T>): History<T> => h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1), at: 0 } : h
