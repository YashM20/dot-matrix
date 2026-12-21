/** Compiling a Dot Studio card (doc.ts): one engine layer per studio layer, guarded user programs, blends, and the card as an ordinary preset. */
import { compileUntrusted, contextEnv, IRError, type IREnv, type IRGuard, type IRProgram } from '../../engine/ir'
import type { IRRemote } from '../../engine/ir/sandbox/remote'
import '../../engine/noise/ir' // IR noise pack: noise() fbm() turb() voronoi() in studio IR
import { textAt } from '../../engine/layout'
import { lineStep, linesOf } from './textLines'
import type { Field, GridConfig, Layer, Tone } from '../../engine/types'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { buildLayer, type LayerSpec } from '../../spec'
import { specLayerIssue } from './checks'
import { boundParams, paramsAt } from './params'
import { layoutFor, widgetById, withChrome, type WidgetContext, type WidgetPreset } from '../../widgets'
import { type Blend, type TextLayer, type SitesLayer, type StudioLayer, type StudioCard } from './doc-model'
import { PAINT_LIVE, paintCells, stackOrder, pitchOf } from './doc-make'

// ── compile: card → layer function ─────────────────────────────────────────
export interface CompiledCard {
  layers: (ctx: WidgetContext) => Layer[]
  /** IR errors by layer id (that layer draws its last good program, or nothing). */
  errors: Map<string, IRError>
  /** `data.*` keys read by the IR layers, plus the card's data defaults. */
  keys: string[]
  /** Any layer reads t. */
  usesT: boolean
}
export type ProgramCache = Map<string, IRProgram>
const ONE: Field = () => 1
export interface CompileCardOptions {
  /**
   * Guard the card's programs (user content: MAKE, Studio): they share a time budget per frame, and a program
   * that runs past it is paused and the card shows a note instead. Off for trusted cards, so their hot path is unchanged.
   */
  guard?: IRGuard
  /**
   * Sample the guarded programs in the IR sandbox worker while it is `active` (the editor): the guard then only
   * holds their state, and the worker's own guard and the page's watchdog stop slow ones. Needs `guard`.
   */
  remote?: IRRemote
}
/** A program's guard key on a card: a new source, lattice or grid size gets a fresh try. */
export const guardKey = (grid: GridConfig, where: number | string, src: string) => `${grid.cols}x${grid.rows}/${where}|${src}`
const PAUSED_LINES = ['PROGRAM PAUSED', 'TOO SLOW TO DRAW', 'EDIT TO TRY AGAIN']
/** The note a card draws over a paused program: three centred lines of card text. */
function pausedNote(grid: GridConfig): Layer {
  const top = Math.round(grid.rows / 2) - 14, mid = Math.floor(grid.cols / 2)
  const [a, b, c] = PAUSED_LINES.map((s, i) => textAt(grid, s, mid, top + i * 10, { align: 'center' }))
  return { field: (u, v) => Math.max(a(u, v), b(u, v), c(u, v)), tone: 'value' }
}

/** The source each kept program was compiled from: a layer mid-edit runs its last good program, and the IR worker must get that one's source. */
const sourceOf = new WeakMap<IRProgram, string>()
function compileIR(id: string, src: string, errors: Map<string, IRError>, good: ProgramCache): IRProgram | undefined {
  try {
    const p = compileUntrusted(src)
    good.set(id, p); sourceOf.set(p, src)
    return p
  } catch (e) {
    errors.set(id, e instanceof IRError ? e : new IRError(String((e as Error)?.message ?? e)))
    return good.get(id)
  }
}

function blendFields(a: Field, b: Field, mode: Blend): Field {
  const op = mode === 'add' ? (x: number, y: number) => Math.min(1, x + y)
    : mode === 'multiply' ? (x: number, y: number) => x * y
      : mode === 'subtract' ? (x: number, y: number) => Math.max(0, x - y)
        : (x: number, y: number) => Math.max(x, y)
  const f: Field = (u, v) => op(a(u, v), b(u, v))
  // multiply / subtract can only shrink the lower layer; add / max can grow it (no bounds then)
  if ((mode === 'multiply' || mode === 'subtract') && a.bounds) f.bounds = a.bounds
  return f
}

/** Spec layers already through the spec layer validator → its reason, or '' (edits keep an unchanged layer's object). */
const specChecked = new WeakMap<object, string>()
/** Why a spec layer must not reach `buildLayer` (an edit in the inspector skips `validateCard`), or ''. */
function checkedSpec(spec: LayerSpec, name: string): string {
  if (!spec || typeof spec !== 'object') return `spec layer ${name}: not an object`
  let issue = specChecked.get(spec)
  if (issue === undefined) specChecked.set(spec, (issue = specLayerIssue(spec, 'spec') ?? ''))
  return issue && `spec layer ${name}: ${issue}`
}

/** Compile a card once per document change; the returned `layers(ctx)` is cheap per frame. */
export function compileCard(card: StudioCard, good: ProgramCache = new Map(), opts: CompileCardOptions = {}): CompiledCard {
  const errors = new Map<string, IRError>(), keys = new Set(Object.keys(card.data)), guard = opts.guard, guarded: string[] = []
  let usesT = false
  /** The field through the guard (when there is one); undefined while the program is paused. */
  const remote = guard && opts.remote
  const guardIt = (key: string, cost: number, f: () => Field, sandboxed?: () => Field): Field | undefined => {
    if (!guard) return f()
    if (guard.state(key) === 'paused') return undefined
    return sandboxed && remote?.active ? sandboxed() : guard.field(key, cost, f())
  }
  /** A program's field from the sandbox worker (reported to the guard under `key`). */
  const inWorker = (key: string, prog: IRProgram, src: string, env: IREnv) => remote!.field(prog, src, key, env, guard)
  const L = layoutFor(card.grid)
  /** One engine layer per studio layer; a text layer of several lines gives one per line (textLines.ts). */
  type Builder = (ctx: WidgetContext, presetFrames: Map<string, Layer[]>) => Layer | Layer[] | undefined
  const builders: { layer: StudioLayer; build: Builder }[] = []
  for (const l of stackOrder(card.layers)) {
    if (!l.visible) continue
    if (l.kind === 'spec') { const issue = checkedSpec(l.spec, l.name); if (issue) { errors.set(l.id, new IRError(issue)); continue } }
    const tone = (t: Tone | undefined): Tone | undefined => (l.tone === 'preset' ? t : l.tone)
    if (l.kind === 'ir' || l.kind === 'sites') {
      const prog = compileIR(l.id, l.src || '1', errors, good)
      if (prog) { prog.info.data.forEach(k => keys.add(k)); usesT ||= prog.info.t }
      const key = guardKey(card.grid, l.kind === 'ir' ? l.lattice : 'sites', l.src || '1')
      if (l.kind === 'ir') {
        const lattice = l.lattice > 1 ? l.lattice : undefined
        if (guard) guarded.push(key)
        builders.push({ layer: l, build: ctx => { const env = () => contextEnv(ctx, card.grid), field = prog && guardIt(key, prog.info.cost, () => prog(env()), () => inWorker(key, prog, sourceOf.get(prog) ?? (l.src || '1'), env())); return field && { field, tone: tone('auto'), ...(lattice && { lattice }) } } })
      } else {
        // bound params (E4 bindings, params.ts) place the sites again each frame from the frame's data
        const bound = boundParams(card, l), size = l.size
        const place = ({ shape, cx, cy, r, x1, y1, spacing, start, sweep }: SitesLayer['params']) => shape === 'line' ? L.dotLine(cx, cy, x1, y1, { spacing, size }) : shape === 'disc' ? L.dotDisc(cx, cy, r, { spacing, size }) : L.dotRing(cx, cy, r, { spacing, size, start, sweep })
        const geo0 = place(l.params)
        const isOne = (l.src || '1').trim() === '1'
        if (guard && !isOne) guarded.push(key)
        builders.push({ layer: l, build: ctx => { const env = () => contextEnv(ctx, card.grid), field = prog && (isOne ? ONE : guardIt(key, prog.info.cost, () => prog(env()), () => inWorker(key, prog, sourceOf.get(prog) ?? (l.src || '1'), env()))); return field && { ...(bound.length ? place(paramsAt(l.params, bound, ctx.data)) : geo0), field, tone: tone('idle') } } })
      }
    } else if (l.kind === 'text') {
      const { text, align, scale, smooth } = l.params, bound = boundParams(card, l)
      const lines = linesOf(text.slice(0, 64)), step = lineStep(l.params, l.lattice)
      const line = (s: string, col: number, r: number): Layer => l.lattice > 1
        ? { ...L.big(s, col, r, { lattice: l.lattice, smooth, align, scale }), tone: tone('value') }
        : { field: textAt(card.grid, s, col, r, { align, scale, smooth }), tone: tone('value') }
      // one line: the one layer it always was; more: a layer per line that has text, each `step` rows down
      const lay = ({ col, row }: TextLayer['params']): Layer | Layer[] => lines.length === 1 ? line(lines[0], col, row) : lines.flatMap((s, i) => (s.trim() ? [line(s, col, row + i * step)] : []))
      const built = lay(l.params)
      // a bound column or row (E4 bindings, params.ts) lays the text out again each frame, in whole cells
      builders.push({ layer: l, build: bound.length ? ctx => lay(paramsAt(l.params, bound, ctx.data)) : () => built })
    } else if (l.kind === 'paint') {
      const sub = latticeGrid(card.grid, l.lattice), cells = paintCells(l), { cols, rows, id } = l
      const lattice = l.lattice > 1 ? l.lattice : undefined
      const field: Field = (u, v) => {
        const c = Math.round(u * (sub.cols - 1)), r = Math.round(v * (sub.rows - 1))
        if (c < 0 || r < 0 || c >= cols || r >= rows) return 0
        return (PAINT_LIVE.get(id) ?? cells)[r * cols + c] / 255
      }
      const built: Layer = { field, tone: tone('value'), ...(lattice && { lattice }) }
      builders.push({ layer: l, build: () => built })
    } else if (l.kind === 'spec') {
      let build: ((ctx: WidgetContext) => Layer) | undefined
      let cost = 0, key = ''
      if ('src' in l.spec && typeof l.spec.src === 'string') { try { const p = compileUntrusted(l.spec.src); p.info.data.forEach(k => keys.add(k)); usesT ||= p.info.t; cost = p.info.cost; key = guardKey(card.grid, 'spec', l.spec.src) } catch { /* reported by buildLayer */ } }
      // an `ir` spec layer's program samples in the sandbox worker too (its key decided before the frame: `remote.active` holds for the frame)
      const k = key, sandboxed = !!k && l.spec.kind === 'ir'
      try { build = buildLayer(l.spec, card.grid, sandboxed ? (prog, src, env) => (remote?.active ? inWorker(k, prog, src, env) : prog(env)) : undefined) } catch (e) { errors.set(l.id, new IRError(`spec layer: ${(e as Error).message}`)) }
      if (guard && key) guarded.push(key)
      if (build) builders.push({ layer: l, build: ctx => { const x = build(ctx), field = key ? guardIt(key, cost, () => x.field, sandboxed ? () => x.field : undefined) : x.field; return field && { ...x, field, tone: tone(x.tone) } } })
    } else {
      const p = widgetById(l.params.preset)
      if (!p) { errors.set(l.id, new IRError(`no preset "${l.params.preset}"`)); continue }
      usesT ||= !!p.animated
      const lf = withChrome(p)
      builders.push({
        layer: l, build: (ctx, frames) => {
          let ls = frames.get(p.id)
          if (!ls) frames.set(p.id, (ls = lf(ctx)))
          const src = ls[l.params.index]
          return src && { ...src, tone: tone(src.tone) }
        },
      })
    }
  }
  const layers = (ctx: WidgetContext): Layer[] => {
    const out: Layer[] = [], frames = new Map<string, Layer[]>()
    guard?.begin()
    for (const { layer, build } of builders) {
      const built = build(ctx, frames)
      if (!built) continue
      for (const x of Array.isArray(built) ? built : [built]) {
        const below = out[out.length - 1]
        if (layer.blend !== 'normal' && below) out[out.length - 1] = { ...below, field: blendFields(below.field, x.field, layer.blend) }
        else out.push(x)
      }
    }
    if (guard && guarded.some(k => guard.state(k) === 'paused')) out.push(pausedNote(card.grid))
    return out
  }
  return { layers, errors, keys: [...keys].sort(), usesT }
}

/** The card as an ordinary preset (exports, `toDevice`, the fidelity gates, the bar sheet). */
export function cardPreset(card: StudioCard, compiled: CompiledCard = compileCard(card)): WidgetPreset {
  return {
    id: card.reference ? `${card.reference}` : `studio-${card.id}`, name: card.name, group: 'composite',
    grid: { ...card.grid, pitch: pitchOf(card.grid) }, style: card.style, defaults: { ...card.data },
    controls: card.controls.length ? card.controls : undefined, animated: card.animated || compiled.usesT, layers: compiled.layers,
  }
}
