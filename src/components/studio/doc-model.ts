/** The Dot Studio card's shape (doc.ts): its version, layer kinds and their fields, blends, tones, the lattice ladder, bindings, states and the machine. */
import type { Control } from '../../engine/context'
import type { DotStyle, GridConfig, Tone } from '../../engine/types'
import type { EaseName, MaskName } from '../../engine/motion'
import { type LayerSpec } from '../../spec'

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

export interface LayerBase { id: string; name: string; tone: LayerTone; z: number; blend: Blend; visible: boolean }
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
