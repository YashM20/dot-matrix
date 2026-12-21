/** Checking and keeping Dot Studio cards (doc.ts): layer caps, `validateCard`, JSON, the autosave and the named library. */
import { IR_LIMITS } from '../../engine/ir'
import { foldText } from '../../data/text'
import { ease, masks, type EaseName, type MaskName } from '../../engine/motion'
import { base64Bytes, BASE64 } from '../../spec/codec'
import { LAYER_KINDS } from '../../spec'
import { bindingsIssue, controlsIssue, gridIssue, sitesIssue, specLayerIssue, textIssue } from './checks'
import { STUDIO_VERSION, BLENDS, type LayerTone, TONES, type Motion, type StudioCard } from './doc-model'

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
