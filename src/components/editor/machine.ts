/**
 * E4 animate, slice 1 (#18): the state machine of a frame and the prototype mode that runs it, without React.
 *
 * - **Where it lives:** in the frame's card. `card.states` are named data presets; `card.machine` are the edges
 *   (from, to, trigger, mask, ease, ms). Studio JSON exports, frame and document links and the sample worker all
 *   carry the card, so they carry the machine with it. The first state is where a prototype starts.
 * - **Triggers (document v3):** an edge's `on` is one of `TRIGGERS`. `press` and `release` fire from the pointer on
 *   the frame, `after` fires `after` ms once its state is reached, `manual` only from FIRE in ANIMATE. Older
 *   documents (the Studio let `on` be any word) migrate: an unknown word becomes `manual` (`normMachine`).
 * - **Prototype mode:** every frame with edges starts in its first state; a press or a release on the canvas fires
 *   the first matching edge leaving the frame's state (edges from `*` leave every state, after the frame's own).
 *   The transition draws through `firingFrame` (the Studio's buffer-level mask between the two states' dots).
 */
import type { MachineEdge, StudioCard } from '../studio/doc'
import type { Firing } from '../studio/playback'

export const TRIGGERS = ['press', 'release', 'after', 'manual'] as const
export type Trigger = typeof TRIGGERS[number]
/** Edges per card, and the longest `after` wait, ms. */
export const MACHINE_LIMITS = { edges: 64, after: 60_000 } as const
export const isTrigger = (x: unknown): x is Trigger => (TRIGGERS as readonly unknown[]).includes(x)

/**
 * A card's machine as document v3 keeps it: every `on` a trigger (an unknown word becomes `manual`), an `after` wait
 * only on `after` edges (whole ms, 0…60 s, 1 s when missing), and no edge to or from a state the card does not have.
 * Returns `card` itself when nothing changes (so a v3 document validates to itself).
 */
export function normMachine(card: StudioCard): StudioCard {
  if (!Array.isArray(card.machine) || !Array.isArray(card.states)) return card
  const names = new Set(card.states.map(s => s?.name))
  let changed = false
  const machine: MachineEdge[] = []
  for (const e of card.machine) {
    if (!e || typeof e !== 'object' || (e.from !== '*' && !names.has(e.from)) || !names.has(e.to)) { changed = true; continue }
    const raw = typeof e.on === 'string' ? e.on.trim().toLowerCase() : '', on: Trigger = isTrigger(raw) ? raw : 'manual'
    const wait = on === 'after' ? Math.round(Math.max(0, Math.min(MACHINE_LIMITS.after, Number.isFinite(e.after) ? e.after! : 1000))) : undefined
    if (on === e.on && wait === e.after) { machine.push(e); continue }
    const { after: _, ...rest } = e
    machine.push(wait === undefined ? { ...rest, on } : { ...rest, on, after: wait })
    changed = true
  }
  return changed ? { ...card, machine } : card
}
/** Why a (normalised) machine is not a v3 one, or undefined. */
export function machineIssue(card: StudioCard): string | undefined {
  if (card.machine.length > MACHINE_LIMITS.edges) return `machine has ${card.machine.length} edges, more than ${MACHINE_LIMITS.edges}`
  const bad = card.machine.findIndex(e => !isTrigger(e.on) || (e.after !== undefined && (e.on !== 'after' || !Number.isInteger(e.after) || e.after < 0 || e.after > MACHINE_LIMITS.after)))
  return bad < 0 ? undefined : `machine[${bad}] needs a trigger (${TRIGGERS.join(', ')}) and a wait of 0…${MACHINE_LIMITS.after} ms on after edges only`
}

// ── edits (pure, on a card) ─────────────────────────────────────────────────
/** A new edge: from the first state to the last (or itself), on press, with the change track's motion. */
export function newEdge(card: StudioCard): MachineEdge {
  const names = card.states.map(s => s.name), from = names[0] ?? '', to = names[names.length - 1] ?? from
  const { mask, ease, ms } = card.transitions.change
  return { from, to, on: 'press', mask, ease, ms }
}
export const addEdge = (card: StudioCard): StudioCard => (card.machine.length >= MACHINE_LIMITS.edges || !card.states.length ? card : { ...card, machine: [...card.machine, newEdge(card)] })
export const removeEdge = (card: StudioCard, i: number): StudioCard => ({ ...card, machine: card.machine.filter((_, j) => j !== i) })
/** Change edge `i`; a trigger change brings or drops the `after` wait. */
export function setEdge(card: StudioCard, i: number, p: Partial<MachineEdge>): StudioCard {
  return normMachine({ ...card, machine: card.machine.map((e, j) => (j === i ? { ...e, ...p } : e)) })
}
/** A state name as the machine keeps it: letters, digits, `_` and `-`, ≤ 32 chars, not `*`. */
export const stateName = (s: string) => s.replace(/[^\w-]/g, '').slice(0, 32)
/** Rename a state; its edges follow. Refused (card unchanged) for an empty or taken name. */
export function renameState(card: StudioCard, from: string, to: string): StudioCard {
  const name = stateName(to)
  if (!name || name === from || card.states.some(s => s.name === name) || !card.states.some(s => s.name === from)) return card
  const re = (n: string) => (n === from ? name : n)
  return { ...card, states: card.states.map(s => (s.name === from ? { ...s, name } : s)), machine: card.machine.map(e => ({ ...e, from: re(e.from), to: re(e.to) })) }
}
/** Make a state the first one (where a prototype starts). */
export function startAt(card: StudioCard, name: string): StudioCard {
  const i = card.states.findIndex(s => s.name === name)
  return i <= 0 ? card : { ...card, states: [card.states[i], ...card.states.filter((_, j) => j !== i)] }
}

// ── the run of one frame in prototype mode (pure: each step returns the next run) ─────────────────────
export interface Run {
  state: string
  /** When the frame reached `state` (ms, the end of the transition into it): `after` edges count from here. */
  since: number
  firing?: Firing
}
export const startRun = (card: StudioCard, now: number): Run => ({ state: card.states[0]?.name ?? '', since: now })
/** The edge a trigger takes from `state`: the first of the state's own, else the first from `*`. */
export function edgeFor(card: StudioCard, state: string, on: Trigger): MachineEdge | undefined {
  return card.machine.find(e => e.on === on && e.from === state) ?? card.machine.find(e => e.on === on && e.from === '*')
}
/** Take edge `e` now (`still`: reduced motion, the change shows at once). The firing names the real `from` state. */
export function take(run: Run, e: MachineEdge, now: number, still = false): Run {
  const ms = still ? 0 : Math.max(0, e.ms)
  return { state: e.to, since: now + ms, firing: ms > 0 ? { edge: { ...e, from: run.state, ms }, start: now } : undefined }
}
/** A press or release on the frame: the next run, or undefined when no edge takes it. */
export function trigger(card: StudioCard, run: Run, on: 'press' | 'release', now: number, still = false): Run | undefined {
  const e = edgeFor(card, run.state, on)
  return e ? take(run, e, now, still) : undefined
}
/** Time passing: a finished transition ends, and an `after` edge whose wait is over fires. Returns `run` when nothing changed. */
export function tick(card: StudioCard, run: Run, now: number, still = false): Run {
  let r = run
  if (r.firing && now - r.firing.start >= r.firing.edge.ms) r = { state: r.state, since: r.since }
  if (r.firing) return r
  const e = edgeFor(card, r.state, 'after')
  return e && now - r.since >= (e.after ?? 0) ? take(r, e, Math.max(now, r.since), still) : r
}
/** Whether a card has anything for prototype mode to run. */
export const hasMachine = (card: StudioCard) => card.machine.some(e => e.on !== 'manual') && card.states.length > 0

// ── prototype mode: the runs of the frames on the canvas (module state, like PAINT_LIVE) ───────────────
const runs = new Map<string, Run>()
/** The transition a frame is in the middle of (the canvas draws it), if any. */
export const firingOf = (id: string): Firing | undefined => runs.get(id)?.firing
export const runOf = (id: string): Run | undefined => runs.get(id)
export const setRun = (id: string, r: Run | undefined) => { if (r) runs.set(id, r); else runs.delete(id) }
export const clearRuns = () => runs.clear()
export const runIds = () => [...runs.keys()]
