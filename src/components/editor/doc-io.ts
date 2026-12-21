/** What enters and leaves the MAKE editor document (doc.ts): a code layer's share link, migration, validation, JSON and the autosave. */
import { SHARE_GRIDS, SHARE_LATTICES, SHARE_TONES, programHash, type ShareGrid, type SharedProgram, type ShareTone } from '../../lib/share'
import { machineIssue, normMachine } from './machine'
import { normBindings } from './bindings'
import { validateCard, type StudioLayer } from '../studio/doc'
import { EDITOR_VERSION, THEMES, type EditorFrame, type EditorDoc, pitchOf, tidyGroups } from './doc-model'

// ── share (CODE): an IR layer as a `?make=code&p=` program, when its frame and settings fit a share link ──
/**
 * The program link of a code layer, or why it has none. Its parent (E5, remix lineage) is the program the
 * frame was made from (`source: 'program:<hash>'`) when the code changed since; unchanged, `known` gives that
 * program's own parent (the gallery's record), so the same program makes the same link.
 */
export function shareable(f: EditorFrame, l: StudioLayer, known?: (hash: string) => string | undefined): SharedProgram | string {
  if (l.kind !== 'ir') return 'only a code (Field IR) layer has a share link'
  const g = (Object.keys(SHARE_GRIDS) as ShareGrid[]).find(k => SHARE_GRIDS[k].cols === f.card.grid.cols && SHARE_GRIDS[k].rows === f.card.grid.rows)
  if (!g) return 'share links need a tile 144×144, wide 216×108 or tall 108×162 frame'
  if (!(SHARE_LATTICES as readonly number[]).includes(l.lattice)) return `share links use lattice ${SHARE_LATTICES.join(', ')}`
  const tone = (SHARE_TONES as readonly string[]).includes(l.tone) ? l.tone as ShareTone : 'auto'
  const p = { src: l.src, grid: g, lattice: l.lattice, tone }, from = f.source?.startsWith('program:') ? f.source.slice(8) : undefined
  const parent = !from ? undefined : from !== programHash(p) ? from : known?.(from)
  return parent ? { ...p, parent } : p
}

// ── validation, JSON, storage ──────────────────────────────────────────────
export const MAX_FRAMES = 48
/**
 * A whole document's size (#143): pixels at 100 % (cols × rows × pitch²) over all frames. Every frame the editor
 * makes stays under it: 48 frames at its own largest (512 × 512 dots at pitch 8) are 805 M; 48 at the per-frame
 * cap (`CARD_LIMITS.framePx`) are 1.6 G. Dots are bounded already: 48 frames of at most 512 × 512.
 */
export const DOC_LIMITS = { px: 2 ** 30 } as const
/**
 * Bring an older document up to `EDITOR_VERSION`. v1 → v2: frames gained the optional `locked`, `locks`
 * and `groups` (a v1 frame has none). v2 → v3: each card's machine edges get a trigger (`normMachine`). v3 → v4: an
 * LFO binding gets its wave (`normBindings`). Both run in `validateDoc` on every frame, so a link or a clip, which carry
 * no version, open the same way. Anything else is returned as is.
 */
export function migrateDoc(x: unknown): unknown {
  const d = x as EditorDoc
  if (d && typeof d === 'object' && d.kind === 'dot480.editor' && (d.v === 1 || d.v === 2 || d.v === 3)) return { ...d, v: EDITOR_VERSION }
  return x
}
const strs = (a: unknown, max: number) => Array.isArray(a) && a.length <= max && a.every(s => typeof s === 'string' && s.length <= 64)
/**
 * A frame's E2 and E4 fields: bad types throw; ids of layers the card no longer has are dropped (`tidyGroups`); machine
 * edges get a trigger and lose a state the card does not have (`normMachine`); bindings as v4 keeps them (`normBindings`).
 */
function validateExtras(f: EditorFrame, w: string): EditorFrame {
  const card = normBindings(normMachine(f.card)), issue = machineIssue(card)
  if (issue) throw new Error(`editor document: ${w}: ${issue}`)
  if (card !== f.card) f = { ...f, card }
  if (f.locked !== undefined && typeof f.locked !== 'boolean') throw new Error(`editor document: ${w}.locked must be a boolean`)
  if (f.locks !== undefined && !strs(f.locks, 64)) throw new Error(`editor document: ${w}.locks must be an array of layer ids`)
  if (f.groups !== undefined) {
    if (!Array.isArray(f.groups) || f.groups.length > 64) throw new Error(`editor document: ${w}.groups must be an array of ≤ 64`)
    const ids = new Set<string>()
    f.groups.forEach((g, i) => {
      if (!g || typeof g.id !== 'string' || ids.has(g.id) || typeof g.name !== 'string' || g.name.length > 64 || !strs(g.layers, 64)) throw new Error(`editor document: ${w}.groups[${i}] needs a unique id, a name and layer ids`)
      ids.add(g.id)
    })
  }
  return tidyGroups(f)
}
/** Check (and migrate) a parsed document; throws an `Error` naming the first bad field. Text folds as in `validateCard`. */
export function validateDoc(x: unknown, dropped?: Set<string>): EditorDoc {
  const d = migrateDoc(x) as EditorDoc
  if (!d || typeof d !== 'object' || d.kind !== 'dot480.editor') throw new Error('editor document: not a dot480.editor document')
  if (typeof d.v !== 'number' || d.v < 1 || d.v > EDITOR_VERSION) throw new Error('editor document: unknown version')
  if (typeof d.name !== 'string' || d.name.length > 64) throw new Error('editor document: name must be a string of ≤ 64 chars')
  if (!Array.isArray(d.frames) || d.frames.length > MAX_FRAMES) throw new Error(`editor document: frames must be an array of ≤ ${MAX_FRAMES}`)
  const ids = new Set<string>()
  d.frames.forEach((f, i) => {
    if (!f || typeof f.id !== 'string' || ids.has(f.id)) throw new Error(`editor document: frames[${i}].id missing or duplicate`)
    ids.add(f.id)
    if (![f.x, f.y].every(n => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e7)) throw new Error(`editor document: frames[${i}] position`)
    if (!THEMES.includes(f.theme)) throw new Error(`editor document: frames[${i}].theme must be one of ${THEMES.join(', ')}`)
    try { validateCard(f.card, dropped) } catch (e) { throw new Error(`editor document: frames[${i}]: ${(e as Error).message}`) }
  })
  const px = d.frames.reduce((n, f) => n + f.card.grid.cols * f.card.grid.rows * pitchOf(f.card) ** 2, 0)
  if (px > DOC_LIMITS.px) throw new Error(`editor document: its frames cover ${px.toLocaleString('en-US')} px in all, more than ${DOC_LIMITS.px.toLocaleString('en-US')} (cols × rows × pitch²)`)
  const frames = d.frames.map((f, i) => validateExtras(f, `frames[${i}]`))
  return frames.every((f, i) => f === d.frames[i]) ? d : { ...d, frames }
}
export const docToJSON = (d: EditorDoc) => JSON.stringify(d)
export function docFromJSON(json: string, dropped?: Set<string>): EditorDoc {
  if (json.length > 8_000_000) throw new Error('editor document: file too large')
  let x: unknown
  try { x = JSON.parse(json) } catch (e) { throw new Error(`editor document: not JSON (${(e as Error).message})`) }
  return validateDoc(x, dropped)
}
/** The autosave slot. Its name predates v2 and stays: a v1 document saved there loads through `migrateDoc`. */
export const EDITOR_KEY = 'dot480.editor.v1'
type KV = Pick<Storage, 'getItem' | 'setItem'>
const kvOf = (): KV | undefined => { try { return globalThis.localStorage } catch { return undefined } }
export function saveDoc(d: EditorDoc, kv = kvOf()): boolean { try { kv?.setItem(EDITOR_KEY, docToJSON(d)); return !!kv } catch { return false } }
/**
 * The autosave: writes the document only if it opens again (#143), so an edit the checks would refuse on the next
 * visit can't replace a saved document that works. Returns true when saved, false when storage refused it, or why
 * the document would not open.
 */
export function saveChecked(d: EditorDoc, kv = kvOf()): boolean | string {
  const json = docToJSON(d)
  try { docFromJSON(json) } catch (e) { return String((e as Error)?.message ?? e).replace(/^editor document: /, '') }
  try { kv?.setItem(EDITOR_KEY, json); return !!kv } catch { return false }
}
export const loadDoc = (kv = kvOf()): EditorDoc | undefined => loadSaved(kv).doc
/** The autosaved document, or why it could not be opened (then the editor starts a fresh one; nothing throws). */
export function loadSaved(kv = kvOf()): { doc?: EditorDoc; error?: string } {
  let s: string | null | undefined
  try { s = kv?.getItem(EDITOR_KEY) } catch { return {} }
  if (!s) return {}
  try { return { doc: docFromJSON(s) } } catch (e) { return { error: String((e as Error)?.message ?? e) } }
}
