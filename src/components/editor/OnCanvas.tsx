/**
 * Chrome that sits on the canvas over the selected layer (docs/EDITOR-PLAN.md E3): the quick bar (tone,
 * lattice or site size, EDIT for text, INK and PICK for paint) and the input for text typed in place,
 * with its caret drawn between glyphs. Neither draws the layer: every edit goes back into the card and
 * the frame redraws through the engine. Grey chrome; the accent only for the caret and an active PICK.
 * E6: the phone's long-press menu (duplicate, order, delete), with the quick bar inside it for one layer.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent as RMouseEvent, type ReactNode } from 'react'
import type { PaintLayer, SitesLayer, StudioLayer } from '../studio/doc'
import { editLayer, pitchOf, type EditorFrame } from './doc'
import { caretSpot, editableText, inkStep, latticeOf, nextRung, stepLattice, stepSize, stepTone, takesLines, textGeo, tonesFor, type FBox } from './direct'
import { LATTICES, SITE_SIZES } from '../studio/doc'
import { getEditor, useEditor } from './store'
import { camLen, camX, camY } from './view'
import { menuItems, runMenu, selTitle } from './actions'
import { bindTypingInput, cancelTyping, commitTyping, startTyping, typeText, typingLines } from './typing'
import { MinusIcon, PlusIcon } from '../icons'

const KIND: Record<StudioLayer['kind'], string> = { ir: 'CODE', text: 'TEXT', sites: 'SITES', 'preset-layer': 'REF', spec: 'SPEC', paint: 'PAINT' }
const num = (k: number) => `${+k.toFixed(2)}×`

/** A button of the quick bar: it never takes focus from the text being typed. */
function Q({ q, label, disabled, pressed, onClick, children }: { q: string; label: string; disabled?: boolean; pressed?: boolean; onClick: (e: RMouseEvent) => void; children: ReactNode }) {
  return <button type="button" data-q={q} aria-label={label} title={label} disabled={disabled} aria-pressed={pressed} onPointerDown={e => e.preventDefault()} onClick={onClick}>{children}</button>
}

/**
 * The quick bar above the selected layer (below it when there is no room). Each toggle is one edit, so
 * one undo step. `box` is the layer's box in screen px.
 */
export function QuickBar({ f, l, box, phone, landscape = false, vp, inline = false }: { f: EditorFrame; l: StudioLayer; box: FBox; phone: boolean; landscape?: boolean; vp: { w: number; h: number }; inline?: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' })
  const typing = useEditor(s => s.typing?.layer === l.id), brush = useEditor(s => s.brush), picking = useEditor(s => s.picking)
  const { edit } = getEditor(), at = { frame: f.id, layer: l.id }
  const set = (fn: (x: StudioLayer) => StudioLayer) => edit(d => editLayer(d, at, fn))
  const k = latticeOf(l)
  // place it: centred over the box, above it (below if it would leave the canvas), inside the viewport
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || inline) return
    // clear of the phone's dock and selection bar: stacked upright, side by side on a phone on its side
    const w = el.offsetWidth, h = el.offsetHeight, gap = 10, low = landscape ? 80 : phone ? 150 : 8
    let y = box[1] - h - gap
    if (y < 8) y = box[3] + gap
    y = Math.max(8, Math.min(vp.h - h - low, y))
    const x = Math.max(8, Math.min(vp.w - w - 8, (box[0] + box[2]) / 2 - w / 2))
    setPos({ left: x, top: y })
  }, [box[0], box[1], box[2], box[3], vp.w, vp.h, phone, landscape, inline, l, typing, brush, picking]) // eslint-disable-line react-hooks/exhaustive-deps
  const tone = l.tone === 'preset' ? 'OWN' : l.tone.toUpperCase()
  return <div ref={ref} className={`ed-qbar${inline ? ' ed-qbar--inline' : ''}`} role="toolbar" aria-label={`Quick edits: ${l.name}`} style={inline ? undefined : pos}>
    <span className="ed-qbar-kind" aria-hidden="true">{KIND[l.kind]}</span>
    <Q q="tone" label={`Tone: ${tone.toLowerCase()} (tap for the next one of ${tonesFor(l).length}, Shift for the one before)`} onClick={e => set(x => stepTone(x, e.shiftKey ? -1 : 1))}>TONE <b>{tone}</b></Q>
    {k !== undefined && <span className="ed-qbar-step" role="group" aria-label={`Lattice ${num(k)}`}>
      <Q q="lattice-" label="Finer lattice (smaller dots)" disabled={nextRung(LATTICES, k, -1) === undefined} onClick={() => set(x => stepLattice(x, -1))}><span className="glyph-mark"><MinusIcon /></span></Q>
      <b>{num(k)}</b>
      <Q q="lattice+" label="Coarser lattice (bigger dots)" disabled={nextRung(LATTICES, k, 1) === undefined} onClick={() => set(x => stepLattice(x, 1))}><span className="glyph-mark"><PlusIcon /></span></Q>
    </span>}
    {l.kind === 'sites' && <span className="ed-qbar-step" role="group" aria-label={`Dot size ${num(l.size)}`}>
      <Q q="size-" label="Smaller site dots" disabled={nextRung(SITE_SIZES, l.size, -1) === undefined} onClick={() => set(x => stepSize(x as SitesLayer, -1))}><span className="glyph-mark"><MinusIcon /></span></Q>
      <b>{num(l.size)}</b>
      <Q q="size+" label="Bigger site dots" disabled={nextRung(SITE_SIZES, l.size, 1) === undefined} onClick={() => set(x => stepSize(x as SitesLayer, 1))}><span className="glyph-mark"><PlusIcon /></span></Q>
    </span>}
    {editableText(l) && (typing
      ? <Q q="done" label="Done typing (Enter)" onClick={() => commitTyping()}>DONE</Q>
      : <Q q="edit" label="Type on the canvas (Enter, double-click)" onClick={() => startTyping(f.id, l.id)}>EDIT</Q>)}
    {l.kind === 'paint' && <PaintQ l={l} />}
  </div>
}
function PaintQ({ l }: { l: PaintLayer }) {
  const brush = useEditor(s => s.brush), picking = useEditor(s => s.picking), { setBrush, setPicking, setNote } = getEditor()
  return <>
    <span className="ed-qbar-step" role="group" aria-label={`Ink ${brush.value.toFixed(1)}`}>
      <Q q="ink-" label="Lighter ink" disabled={brush.value <= .2} onClick={() => setBrush({ value: inkStep(brush.value - .2), erase: false })}><span className="glyph-mark"><MinusIcon /></span></Q>
      <b>INK {brush.value.toFixed(1)}</b>
      <Q q="ink+" label="Stronger ink" disabled={brush.value >= 1} onClick={() => setBrush({ value: inkStep(brush.value + .2), erase: false })}><span className="glyph-mark"><PlusIcon /></span></Q>
    </span>
    <Q q="pick" label={`Eyedropper (I): pick the ink from a dot of ${l.name}`} pressed={picking} onClick={() => { setPicking(!picking); if (!picking) setNote('PICK: tap a painted dot to take its ink') }}>PICK</Q>
  </>
}

/**
 * The input behind text typed in place. Always mounted and focusable (a tap focuses it in its own
 * handler, so phones open the keyboard); invisible, with the caret and the selected range drawn over
 * the frame between glyph cells. The letters themselves are the frame's own dots. A textarea, so Enter
 * adds a line to a text layer (#33); Ctrl/⌘+Enter finishes, and Enter finishes a spec text (one line).
 */
export function InText({ f, l }: { f?: EditorFrame; l?: StudioLayer }) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const [range, setRange] = useState<[number, number]>([0, 0])
  const sync = () => { const el = ref.current; if (el) setRange([el.selectionStart ?? 0, el.selectionEnd ?? 0]) }
  useEffect(() => { bindTypingInput(ref.current, sync); return () => bindTypingInput(null) }, [])
  const g = f && l ? textGeo(l) : undefined, lines = takesLines(l)
  useEffect(() => { if (g) sync() }, [!!g, l]) // eslint-disable-line react-hooks/exhaustive-deps
  const p = f ? pitchOf(f.card) : 1
  // in world space through CSS (view.ts): the caret and the text box follow a pan or zoom without a render (#745)
  const fx = f?.x ?? 0, fy = f?.y ?? 0, sx = (c: number) => camX(fx + c * p), sy = (r: number) => camY(fy + r * p)
  const h = g ? camLen(g.h * p, 6) : 0
  const box: CSSProperties | undefined = g ? { left: sx(g.left), top: sy(g.top), width: camLen((g.right - g.left) * p, 8), height: camLen((g.bottom - g.top) * p, 8) } : undefined
  const [a, b] = [Math.min(range[0], range[1]), Math.max(range[0], range[1])]
  return <>
    <textarea ref={ref} className={`ed-intext${g ? ' on' : ''}`} style={box} aria-label={`Text on the canvas: type${lines ? ', Enter for a new line, Ctrl+Enter or DONE' : ', Enter'} to finish, Esc to cancel`} aria-hidden={!g} tabIndex={g ? 0 : -1}
      rows={1} autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} maxLength={64} enterKeyHint={lines ? 'enter' : 'done'}
      onChange={e => { typeText(e.currentTarget.value, (e.nativeEvent as InputEvent).isComposing); sync() }} onSelect={sync} onKeyUp={sync}
      onKeyDown={e => {
        if (e.key === 'Enter' && (!typingLines() || e.ctrlKey || e.metaKey)) { e.preventDefault(); commitTyping() }
        else if (e.key === 'Escape') { e.preventDefault(); cancelTyping() }
      }}
      onBlur={() => commitTyping()} />
    {g && (a === b
      ? (({ line, x }) => <i className="ed-caret" aria-hidden="true" style={{ left: sx(x), top: sy(line.top), height: h }} />)(caretSpot(g, a))
      // a range over several lines: one box per line, from where it starts on that line to where it ends
      : g.lines.map((line, i) => {
        const end = line.start + line.carets.length - 1
        if (b <= line.start || a > end) return null
        const x0 = line.carets[Math.max(0, a - line.start)], x1 = line.carets[Math.min(line.carets.length - 1, b - line.start)]
        return <i key={i} className="ed-textsel" aria-hidden="true" style={{ left: sx(x0), top: sy(line.top), width: camLen((x1 - x0) * p, 2), height: h }} />
      }))}
  </>
}

/**
 * The long-press menu (E6, touch): DUPLICATE, the stack order (FORWARD, BACKWARD, TO FRONT, TO BACK) and
 * DELETE for the selected frames or layers, each the command the keys and the selection bar run (one undo
 * step). One layer brings its quick bar along (tone, lattice or size, EDIT, ink). It opens above the finger
 * (below when there is no room), never under it, and takes taps only once that finger has lifted.
 */
export function LongPressMenu({ at, vp, f, l, phone }: { at: { x: number; y: number; armed: boolean }; vp: { w: number; h: number }; f?: EditorFrame; l?: StudioLayer; phone: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  const doc = useEditor(s => s.h.present), sel = useEditor(s => s.sel), withBar = !!l
  const [pos, setPos] = useState<CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const w = el.offsetWidth, h = el.offsetHeight, finger = 28, pad = 8
    let y = at.y - finger - h
    if (y < pad) y = at.y + finger + 8 <= vp.h - h - pad ? at.y + finger + 8 : Math.max(pad, Math.min(vp.h - h - pad, y))
    setPos({ left: Math.max(pad, Math.min(vp.w - w - pad, at.x - w / 2)), top: y })
  }, [at.x, at.y, vp.w, vp.h, withBar])
  const items = menuItems(doc, sel), close = () => getEditor().setMenu(undefined)
  return <div ref={ref} className={`ed-cmenu${at.armed ? '' : ' is-arming'}`} role="menu" aria-label={`Selection: ${selTitle(doc, sel)}`} style={pos}
    onKeyDown={e => { if (e.key === 'Escape') { e.preventDefault(); close() } }}>
    <b className="ed-cmenu-head">{selTitle(doc, sel)}</b>
    {f && l && <QuickBar f={f} l={l} box={[0, 0, 0, 0]} phone={phone} vp={vp} inline />}
    <div className="ed-cmenu-items">
      {items.map(it => <button key={it.id} type="button" role="menuitem" data-menu={it.id} className={it.danger ? 'ed-danger' : undefined} disabled={it.disabled}
        onPointerDown={e => e.preventDefault()} onClick={() => { if (!getEditor().menu?.armed) return; close(); runMenu(it.id) }}>{it.label}</button>)}
    </div>
  </div>
}
