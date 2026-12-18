/**
 * Dot Studio document model (P6-D), React-free so `scripts/studio.ts` can test it in Node.
 *
 * A card = grid + style + layers + data defaults + controls + bindings + states/machine + transitions.
 * Every layer becomes an ordinary engine `Layer` (field + tone, on a lattice or sites) and the whole
 * card is sampled through Field → Grid Sampler → Renderer like any preset. The document is plain JSON:
 * it saves to localStorage / a file as is, and `adapter.ts` maps it to spec v0 now and spec v1 later.
 */
import { compileUntrusted, contextEnv, IRError, IR_LIMITS, type IREnv, type IRGuard, type IRProgram } from '../../engine/ir'
import type { IRRemote } from '../../engine/ir/sandbox/remote'
import '../../engine/noise/ir' // IR noise pack: noise() fbm() turb() voronoi() in studio IR
import { textAt } from '../../engine/layout'
import { foldText } from '../../data/text'
import { lineStep, linesOf } from './textLines'
import type { Control } from '../../engine/context'
import type { DotStyle, Field, GridConfig, Layer, Tone } from '../../engine/types'
import { ease, masks, type EaseName, type MaskName } from '../../engine/motion'
import { SHARE_GRIDS, type SharedProgram } from '../../lib/share'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { base64Bytes, BASE64, fromBase64, toBase64 } from '../../spec/codec'
import { buildLayer, LAYER_KINDS, type LayerSpec } from '../../spec'
import { bindingsIssue, controlsIssue, gridIssue, sitesIssue, specLayerIssue, textIssue } from './checks'
import { boundParams, paramsAt } from './params'
import { layoutFor, tileStyle, TILE, widgetById, withChrome, type WidgetContext, type WidgetPreset } from '../../widgets'

export const STUDIO_VERSION = 1
export type LayerKind = 'ir' | 'text' | 'sites' | 'preset-layer' | 'spec' | 'paint'
/**
 * How a layer meets the layer below it (in z order). `normal`: its own layer, the sampler's max-value
 * composite (later wins ties). The others fold this layer's field into the one below and draw in the
 * lower layer's tone and lattice: `add` = clamp(a + b), `multiply` = a·b (a mask), `subtract` = a − b
 * (a knockout), `max` = max(a, b). Both fields are read at the lower layer's u/v.
 */
export type Blend = 'normal' | 'add' | 'multiply' | 'subtract' | 'max'
export const BLENDS: Blend[] = ['normal', 'add', 'multiply', 'subtract', 'max']
/** Tone choices; `preset` keeps a reference layer's own tone. */
export type LayerTone = Tone | 'preset'
export const TONES: Tone[] = ['auto', 'value', 'mid', 'idle', 'faint', 'active', 'activeDim']
/** Lattice ladder (MASTER-PLAN §2.2 G3): the only pitches the inspector offers. */
export const LATTICES = [1, 1.3, 1.6, 2, 2.5, 3, 4]
export const SITE_SIZES = [1, 1.3, 1.6, 2, 2.5, 3, 4]

interface LayerBase { id: string; name: string; tone: LayerTone; z: number; blend: Blend; visible: boolean }
export interface IRLayer extends LayerBase { kind: 'ir'; src: string; lattice: number }
export interface TextLayer extends LayerBase {
  kind: 'text'
  params: { text: string; col: number; row: number; align: 'left' | 'center' | 'right'; scale: number; smooth: boolean }
  /** > 1: hero text on its own lattice (`T.big`), else 5×7 card text (`textAt`). `text` may hold lines (`\n`, textLines.ts). */
  lattice: number
}
export interface SitesLayer extends LayerBase {
  kind: 'sites'
  params: { shape: 'ring' | 'line' | 'disc'; cx: number; cy: number; r: number; x1: number; y1: number; spacing: number; start: number; sweep: number }
  /** Field IR read at each site's card u/v (default `1`). */
  src: string
  size: number
}
/** A read-only layer of an existing preset: `withChrome(preset)(ctx)[index]`, live with the card's t and data. */
export interface PresetLayer extends LayerBase { kind: 'preset-layer'; params: { preset: string; index: number } }
/** Any card spec v1 layer (raster, generator, bound text, site lists…), built by `src/spec` `buildLayer`; edited as JSON. */
export interface SpecLayer extends LayerBase { kind: 'spec'; spec: LayerSpec }
/**
 * Painted dots (the MAKE editor's draw tool): one u8 value (÷255) per cell of the layer's lattice grid,
 * row-major, `cols`×`rows`, as canonical base64. Cells are locked to the lattice (a resized card crops
 * or pads them, it never stretches them); the field is read nearest-cell like a raster.
 */
export interface PaintLayer extends LayerBase { kind: 'paint'; lattice: number; cols: number; rows: number; cells: string }
export type StudioLayer = IRLayer | TextLayer | SitesLayer | PresetLayer | SpecLayer | PaintLayer

export interface Motion { mask: MaskName; ease: EaseName; ms: number }
export interface StudioState { name: string; data: Record<string, number> }
/** One state-machine edge (MASTER-PLAN §3.6). `on`: its trigger; `after`: an after edge's wait, ms (editor/machine.ts). */
export interface MachineEdge { from: string; to: string; on: string; mask: MaskName; ease: EaseName; ms: number; after?: number }
export type SourceId = 'lfo' | 'clock.sec' | 'clock.min' | 'clock.hour' | 'pointer.x' | 'pointer.y' | 'pointer.down' | 'weather.temp' | 'github.today'
export type LfoShape = 'sine' | 'triangle' | 'saw' | 'square'
/** An LFO source's wave (editor document v4): its shape, cycles a second and how far it swings about the middle, 0..1. */
export interface Lfo { shape: LfoShape; rate: number; depth: number }
/**
 * A binding: `key` (a data key, or a layer parameter `@layer.param`, params.ts) is a slider over min..max, or driven by a
 * source mapped onto min..max each frame (`boundValues`, playback.ts). `lfo` only on an LFO source.
 */
export interface Binding { key: string; kind: 'slider' | 'source'; min: number; max: number; step: number; source?: SourceId; lfo?: Lfo }

export interface StudioCard {
  kind: 'dot480.studio'
  v: number
  id: string
  name: string
  grid: GridConfig
  style: DotStyle
  layers: StudioLayer[]
  /** Data defaults (`data.*` the layers read). */
  data: Record<string, number>
  controls: Control[]
  bindings: Binding[]
  states: StudioState[]
  machine: MachineEdge[]
  transitions: { enter: Motion; change: Motion; exit: Motion }
  /** Timeline length and where the change track starts, seconds. */
  timeline: { length: number; changeAt: number }
  /** Set when the card was imported from a preset (its layers are a read-only reference stack). */
  reference?: string
  /** Re-sample every frame (any layer reads `t`, or a reference preset is animated). */
  animated: boolean
}

// ── construction ───────────────────────────────────────────────────────────
let seq = 0
export const newId = (prefix = 'l') => `${prefix}${Date.now().toString(36).slice(-4)}${(seq++).toString(36)}`
const base = (name: string, z: number): LayerBase => ({ id: newId(), name, tone: 'auto', z, blend: 'normal', visible: true })
export const irLayer = (src: string, o: Partial<IRLayer> = {}): IRLayer => ({ ...base('field', 0), kind: 'ir', src, lattice: 1, ...o })
export const textLayer = (text: string, o: Partial<Omit<TextLayer, 'params'>> & { params?: Partial<TextLayer['params']> } = {}): TextLayer => {
  const { params, ...rest } = o
  return { ...base('text', 0), tone: 'value', kind: 'text', lattice: 1, ...rest, params: { text, col: 8, row: 8, align: 'left', scale: 1, smooth: false, ...params } }
}
/** An empty paint layer covering `grid` on `lattice` (the grid it will be sampled on). */
export const paintLayer = (grid: GridConfig, o: Partial<Omit<PaintLayer, 'cols' | 'rows' | 'cells'>> & { cells?: Uint8Array } = {}): PaintLayer => {
  const { cells, ...rest } = o, lattice = rest.lattice ?? 1, sub = latticeGrid(grid, lattice)
  const bytes = cells && cells.length === sub.cols * sub.rows ? cells : new Uint8Array(sub.cols * sub.rows)
  return { ...base('paint', 0), tone: 'value', kind: 'paint', ...rest, lattice, cols: sub.cols, rows: sub.rows, cells: toBase64(bytes) }
}
/**
 * Cells being painted right now, by layer id: a stroke edits a copy here (the compiled field reads it
 * first), and the finished stroke is committed as one document edit. React-free, module-level.
 */
export const PAINT_LIVE = new Map<string, Uint8Array>()
const paintMemo = new Map<string, Uint8Array>()
/** The decoded cells of a paint layer (memoised by the base64 string; a handful of layers at most). */
export function paintCells(l: PaintLayer): Uint8Array {
  let a = paintMemo.get(l.cells)
  if (!a) {
    a = fromBase64(l.cells)
    if (paintMemo.size > 48) paintMemo.delete(paintMemo.keys().next().value!)
    paintMemo.set(l.cells, a)
  }
  return a
}
export const sitesLayer = (o: Partial<Omit<SitesLayer, 'params'>> & { params?: Partial<SitesLayer['params']> } = {}): SitesLayer => {
  const { params, ...rest } = o
  return { ...base('sites', 0), tone: 'idle', kind: 'sites', src: '1', size: 2, ...rest, params: { shape: 'ring', cx: 72, cy: 76, r: 44, x1: 120, y1: 76, spacing: 4.5, start: 0, sweep: Math.PI * 2, ...params } }
}

export const DEFAULT_TRANSITIONS: StudioCard['transitions'] = {
  enter: { mask: 'bayer', ease: 'decelerate', ms: 420 },
  change: { mask: 'diagonal', ease: 'emphasized', ms: 360 },
  exit: { mask: 'bayer', ease: 'accelerate', ms: 220 },
}

export function newCard(name = 'untitled'): StudioCard {
  return {
    kind: 'dot480.studio', v: STUDIO_VERSION, id: newId('c'), name,
    grid: { ...TILE }, style: { ...tileStyle }, layers: [], data: {}, controls: [], bindings: [],
    states: [{ name: 'idle', data: {} }], machine: [], transitions: structuredClone(DEFAULT_TRANSITIONS),
    timeline: { length: 3, changeAt: 1.2 }, animated: true,
  }
}

/** Re-number `z` to the array order (index 0 = bottom). */
export const normalizeZ = (layers: StudioLayer[]): StudioLayer[] => layers.map((l, i) => (l.z === i ? l : { ...l, z: i }))
/** Layers bottom → top: by `z`, ties by array order. */
export const stackOrder = (layers: StudioLayer[]): StudioLayer[] => layers.map((l, i) => [l, i] as const).sort((a, b) => a[0].z - b[0].z || a[1] - b[1]).map(([l]) => l)

// ── imports ────────────────────────────────────────────────────────────────
const pitchOf = (g: GridConfig) => g.pitch ?? 4
/** A preset as a read-only reference stack: one `preset-layer` per layer it draws at t = 0 with its defaults. */
export function importPreset(id: string): StudioCard {
  const p = widgetById(id)
  if (!p) throw new Error(`no preset "${id}"`)
  const layers = withChrome(p)({ t: 0, data: { ...p.defaults } })
  const card = newCard(p.name.toLowerCase())
  card.grid = { ...p.grid, pitch: pitchOf(p.grid) }
  card.style = { ...p.style }
  card.data = { ...p.defaults }
  card.states = [{ name: 'default', data: { ...p.defaults } }]
  card.controls = p.controls ? structuredClone(p.controls) : []
  card.reference = id
  card.animated = !!p.animated
  card.layers = layers.map((l, i): PresetLayer => ({
    id: newId(), name: `${id} #${i}${l.field.text ? ` "${l.field.text}"` : l.sites ? ' sites' : l.lattice ? ` ${l.lattice}×` : ''}`.slice(0, 64), // a long text layer's name
    kind: 'preset-layer', params: { preset: id, index: i }, tone: 'preset', z: i, blend: 'normal', visible: true,
  }))
  card.bindings = Object.entries(p.defaults ?? {}).slice(0, 8).map(([key, v]) => ({ key, kind: 'slider', min: Math.min(0, v), max: Math.max(1, v * 2 || 1), step: Number.isInteger(v) && Math.abs(v) > 1 ? 1 : .01 }))
  return card
}

/** A DOTS program (`src/lib/share.ts`) as a one-layer card on its grid, lattice and tone. */
export function importDots(p: SharedProgram): StudioCard {
  const card = newCard(programTitle(p.src))
  card.grid = { ...SHARE_GRIDS[p.grid] }
  card.layers = [irLayer(p.src, { name: 'dots program', tone: p.tone, lattice: p.lattice })]
  card.animated = /\bt\b/.test(p.src)
  return card
}
const programTitle = (src: string) => (/^\s*\/\/\s*([A-Za-z0-9][\w -]{0,23})/.exec(src)?.[1].split(/[:—-]/)[0].trim() || 'dots').toLowerCase()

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

// ── validation + JSON ──────────────────────────────────────────────────────
/**
 * Layers a card may hold: its own (`MAX_LAYERS`), plus the read-only layers of a preset it references (#143). A preset
 * frame gets one `preset-layer` per layer the preset draws (56 for the largest today), and they cost what the board
 * itself costs (the preset is drawn once per frame for all of them), so they get their own, larger cap.
 */
export const MAX_LAYERS = 24, MAX_REF_LAYERS = 96
/** Why these layers don't fit one card, or undefined. */
export function layersIssue(layers: readonly { kind?: string }[]): string | undefined {
  const refs = layers.filter(l => l?.kind === 'preset-layer').length, own = layers.length - refs
  if (own > MAX_LAYERS) return `a card holds at most ${MAX_LAYERS} layers of its own (this one has ${own})`
  if (refs > MAX_REF_LAYERS) return `a card holds at most ${MAX_REF_LAYERS} reference layers (this one has ${refs})`
  return undefined
}
const num = (x: unknown, lo: number, hi: number, what: string) => { if (typeof x !== 'number' || !Number.isFinite(x) || x < lo || x > hi) throw new Error(`studio card: ${what} must be a number in ${lo}..${hi}`); return x }
const str = (x: unknown, max: number, what: string) => { if (typeof x !== 'string' || x.length > max) throw new Error(`studio card: ${what} must be a string of ≤ ${max} chars`); return x }
const oneOf = <T extends string>(x: unknown, list: readonly T[], what: string): T => { if (!list.includes(x as T)) throw new Error(`studio card: ${what} must be one of ${list.join(', ')}`); return x as T }
const dataOf = (x: unknown, what: string) => {
  if (!x || typeof x !== 'object' || Array.isArray(x)) throw new Error(`studio card: ${what} must be an object of numbers`)
  // up to 1e12, like a binding's range: live cards keep text as 32-bit ids (`textId`), past 1e9
  for (const [k, v] of Object.entries(x)) { str(k, 32, `${what} key`); num(v, -1e12, 1e12, `${what}.${k}`) }
  return x as Record<string, number>
}
const MASKS = Object.keys(masks) as MaskName[], EASES = Object.keys(ease) as EaseName[]
const motionOf = (m: unknown, what: string): Motion => {
  const o = m as Motion
  if (!o || typeof o !== 'object') throw new Error(`studio card: ${what} missing`)
  oneOf(o.mask, MASKS, `${what}.mask`); oneOf(o.ease, EASES, `${what}.ease`); num(o.ms, 0, 10000, `${what}.ms`)
  return o
}

/** `s` folded to the dot font (#412); the characters it lacks go into `gone`. */
const folded = (s: string, gone?: Set<string>, lines = false) => { const f = foldText(s, lines); for (const ch of f.dropped) gone?.add(ch); return f.text }

/**
 * Check a parsed document; throws an `Error` naming the first bad field. Returns the same object, with the literal
 * text of its text layers folded to the dot font in place (`foldText`: upper case, É → E, ß → SS); the characters the
 * font lacks are dropped and added to `dropped`, so an import can name them.
 */
export function validateCard(x: unknown, dropped?: Set<string>): StudioCard {
  const c = x as StudioCard
  if (!c || typeof c !== 'object') throw new Error('studio card: expected an object')
  if (c.kind !== 'dot480.studio') throw new Error('studio card: not a Dot Studio document (kind)')
  num(c.v, 1, STUDIO_VERSION, 'v')
  str(c.id, 64, 'id'); str(c.name, 64, 'name')
  const bad = (issue: string | undefined) => { if (issue) throw new Error(`studio card: ${issue}`) }
  bad(gridIssue(c.grid))
  if (!c.style || typeof c.style !== 'object') throw new Error('studio card: style missing')
  num(c.style.sizeMin, 0, 64, 'style.sizeMin'); num(c.style.sizeMax, 0, 64, 'style.sizeMax')
  if (!Array.isArray(c.layers)) throw new Error('studio card: layers must be an array')
  bad(layersIssue(c.layers))
  const ids = new Set<string>()
  c.layers.forEach((l, i) => {
    const w = `layers[${i}]`
    str(l.id, 64, `${w}.id`); if (ids.has(l.id)) throw new Error(`studio card: duplicate layer id ${l.id}`); ids.add(l.id)
    str(l.name, 64, `${w}.name`)
    oneOf(l.kind, ['ir', 'text', 'sites', 'preset-layer', 'spec', 'paint'] as const, `${w}.kind`)
    oneOf(l.tone, [...TONES, 'preset'] as LayerTone[], `${w}.tone`)
    oneOf(l.blend, BLENDS, `${w}.blend`)
    num(l.z, -1e6, 1e6, `${w}.z`)
    if (typeof l.visible !== 'boolean') throw new Error(`studio card: ${w}.visible must be a boolean`)
    if (l.kind === 'ir') { str(l.src, IR_LIMITS.source, `${w}.src`); num(l.lattice, 1, 16, `${w}.lattice`) }
    if (l.kind === 'sites') { str(l.src, IR_LIMITS.source, `${w}.src`); num(l.size, .25, 16, `${w}.size`); oneOf(l.params?.shape, ['ring', 'line', 'disc'] as const, `${w}.params.shape`); bad(sitesIssue(l, w)) }
    if (l.kind === 'text') { str(l.params?.text, 64, `${w}.params.text`); num(l.params.col, -512, 512, `${w}.params.col`); num(l.params.row, -512, 512, `${w}.params.row`); num(l.lattice, 1, 16, `${w}.lattice`); bad(textIssue(l, w))
      const t = folded(l.params.text, dropped, true).slice(0, 64); if (t !== l.params.text) l.params.text = t
    }
    if (l.kind === 'spec') {
      if (!(l.spec && typeof l.spec === 'object' && (LAYER_KINDS as readonly string[]).includes(l.spec.kind))) throw new Error(`studio card: ${w}.spec must be a card spec v1 layer`)
      bad(specLayerIssue(l.spec, `${w}.spec`))
      if (l.spec.kind === 'text' && typeof l.spec.text === 'string') { const t = folded(l.spec.text, dropped); if (t !== l.spec.text) l.spec.text = t }
    }
    if (l.kind === 'paint') {
      num(l.lattice, 1, 16, `${w}.lattice`); num(l.cols, 1, 512, `${w}.cols`); num(l.rows, 1, 512, `${w}.rows`)
      if (typeof l.cells !== 'string' || !BASE64.test(l.cells) || base64Bytes(l.cells) !== l.cols * l.rows) throw new Error(`studio card: ${w}.cells must be base64 of ${w}.cols × ${w}.rows bytes`)
    }
    if (l.kind === 'preset-layer') { str(l.params?.preset, 64, `${w}.params.preset`); num(l.params.index, 0, 256, `${w}.params.index`) }
  })
  dataOf(c.data, 'data')
  bad(controlsIssue(c.controls, c.grid))
  bad(bindingsIssue(c.bindings))
  if (!Array.isArray(c.states) || !c.states.length) throw new Error('studio card: needs at least one state')
  c.states.forEach((s, i) => { str(s.name, 32, `states[${i}].name`); dataOf(s.data, `states[${i}].data`) })
  if (!Array.isArray(c.machine)) throw new Error('studio card: machine must be an array')
  c.machine.forEach((e, i) => { str(e.from, 32, `machine[${i}].from`); str(e.to, 32, `machine[${i}].to`); motionOf(e, `machine[${i}]`) })
  if (!c.transitions) throw new Error('studio card: transitions missing')
  motionOf(c.transitions.enter, 'transitions.enter'); motionOf(c.transitions.change, 'transitions.change'); motionOf(c.transitions.exit, 'transitions.exit')
  num(c.timeline?.length, .5, 60, 'timeline.length'); num(c.timeline.changeAt, 0, 60, 'timeline.changeAt')
  if (c.reference !== undefined) str(c.reference, 64, 'reference')
  return c
}
export const cardToJSON = (c: StudioCard) => JSON.stringify(c, null, 2)
/** Parse and check a card (`validateCard`); characters its text layers lose go into `dropped`. */
export const cardFromJSON = (json: string, dropped?: Set<string>): StudioCard => {
  if (json.length > 4_000_000) throw new Error('studio card: file too large')
  let x: unknown
  try { x = JSON.parse(json) } catch (e) { throw new Error(`studio card: not JSON (${(e as Error).message})`) }
  return validateCard(x, dropped)
}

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

// ── localStorage ───────────────────────────────────────────────────────────
export const STORAGE_KEY = 'dot480.studio.v1'
export const LIBRARY_KEY = 'dot480.studio.library'
type KV = Pick<Storage, 'getItem' | 'setItem'>
const store = (): KV | undefined => { try { return globalThis.localStorage } catch { return undefined } }
/** Autosave; false when storage is missing or full (a card with big baked rasters can exceed the quota). */
export function saveLocal(c: StudioCard, kv = store()): boolean { try { kv?.setItem(STORAGE_KEY, JSON.stringify(c)); return !!kv } catch { return false } }
export function loadLocal(kv = store()): StudioCard | undefined {
  const s = kv?.getItem(STORAGE_KEY)
  if (!s) return undefined
  try { return cardFromJSON(s) } catch { return undefined }
}
/** Named saves (up to 24, newest first). */
export function librarySave(c: StudioCard, kv = store()): StudioCard[] {
  const list = libraryList(kv).filter(x => x.id !== c.id)
  const next = [c, ...list].slice(0, 24)
  try { kv?.setItem(LIBRARY_KEY, JSON.stringify(next)) } catch { throw new Error('browser storage is full: download the card as JSON instead') }
  return next
}
export function libraryList(kv = store()): StudioCard[] {
  try {
    const arr = JSON.parse(kv?.getItem(LIBRARY_KEY) ?? '[]') as unknown[]
    return Array.isArray(arr) ? arr.flatMap(x => { try { return [validateCard(x)] } catch { return [] } }) : []
  } catch { return [] }
}
