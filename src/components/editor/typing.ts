/**
 * Text typed in place on the canvas (docs/EDITOR-PLAN.md E3). One hidden input, always mounted (so a
 * tap can focus it inside its own handler and the phone keyboard opens), feeds the selected text layer;
 * the frame redraws through `textAt` / `T.big` as you type, so the letters on the canvas are always dots.
 * A typing session is one gesture (`begin` / `live` / `end`): DONE, Ctrl/⌘+Enter, a tap elsewhere or a blur commit
 * it as one undo step, Esc cancels it. Enter adds a line to a text layer (#33); a spec text is one line, so there
 * Enter commits. A layer left empty goes; a layer the Text tool made just now and
 * left empty leaves no trace at all.
 */
import { editLayer, frameById, layerOf, pitchOf, removeLayer } from './doc'
import { foldText, undrawnNote } from '../../data/text'
import { editableText, takesLines, textGeo, textOf, typedText, withText } from './direct'
import { isPhone } from './phone'
import { validSel } from './select'
import { getCam, useEditor } from './store'

let input: HTMLTextAreaElement | HTMLInputElement | null = null
let onCaret: (() => void) | undefined
let session: { frame: string; layer: string; created: boolean; lines: boolean } | undefined
const st = () => useEditor.getState()

/** The always-mounted input, and how to tell its view that the caret moved. */
export const bindTypingInput = (el: HTMLTextAreaElement | HTMLInputElement | null, caret?: () => void) => { input = el; onCaret = caret }
export const isTyping = () => !!session
/** Enter adds a line to the text being typed (a text layer), rather than finishing it (a spec text). */
export const typingLines = () => !!session?.lines

/**
 * Start typing into text layer `layer` of `frame`: focuses the input (call it from the tap / click /
 * key handler itself), selects all of the text (or puts the caret at `caret`, or selects `range`: a double-click
 * selects a word). `begun`: the caller already began the gesture (the Text tool adds the layer in it, so adding
 * and typing undo together).
 */
export function startTyping(frame: string, layer: string, o: { begun?: boolean; created?: boolean; caret?: number; range?: [number, number] } = {}): boolean {
  const s = st(), f = frameById(s.h.present, frame), l = layerOf(s.h.present, { frame, layer })
  if (!f || !l || !editableText(l) || f.locked || f.locks?.includes(l.id)) { if (o.begun) s.cancel(); return false }
  if (session) commitTyping()
  if (!o.begun) s.begin()
  session = { frame, layer, created: !!o.created, lines: takesLines(l) }
  if (input) {
    input.value = textOf(l)
    input.focus({ preventScroll: true })
    if (o.range) selectRange(...o.range)
    else if (o.caret === undefined) input.select(); else input.setSelectionRange(o.caret, o.caret)
  }
  s.select({ frame, layer }); s.setTyping({ frame, layer })
  keepInView(frame, layer)
  return true
}
/**
 * The input changed: the layer takes the new text folded to the dot font (`typedText`: upper case, É → E, ß → SS,
 * ≤ 64), and the editor note names what the font can't draw. Outside an IME composition the input takes the folded
 * text too, so its caret indexes the layer's glyphs.
 */
export function typeText(value: string, composing = false) {
  const ses = session
  if (!ses) return
  const text = typedText(value, ses.lines), note = undrawnNote(foldText(value, ses.lines).dropped)
  if (input && !composing && input.value !== text) {
    const at = typedText(value.slice(0, input.selectionStart ?? value.length), ses.lines).length
    input.value = text; input.setSelectionRange(at, at)
  }
  if (note) st().setNote(note)
  const l0 = layerOf(st().h.present, ses), rows = (t: string) => t.split('\n').length
  st().live(d => editLayer(d, ses, l => withText(l, text)))
  if (l0 && rows(textOf(l0)) !== rows(text)) keepInView(ses.frame, ses.layer) // a line added or gone: the caret's line stays in view
}
export function placeCaret(i: number) { selectRange(i, i) }
/** Select [a, b) of the text being typed (a double-click in it selects a word). */
export function selectRange(a: number, b: number) { if (input) { input.focus({ preventScroll: true }); input.setSelectionRange(a, b); onCaret?.() } }
/** Finish typing: one undo step (none if nothing changed). An emptied layer is removed. */
export function commitTyping() {
  const ses = session
  if (!ses) return
  session = undefined
  const s = st(), l = layerOf(s.h.present, ses)
  if (l && editableText(l) && !textOf(l).trim()) {
    if (ses.created) s.cancel()
    else { s.live(d => removeLayer(d, ses)); s.end() }
    s.select(validSel(st().h.present, { frame: ses.frame }))
  } else s.end()
  s.setTyping(undefined)
  if (input && document.activeElement === input) input.blur()
}
/** Esc: the text goes back to what it was (a layer the Text tool just made goes too). */
export function cancelTyping() {
  const ses = session
  if (!ses) return
  session = undefined
  const s = st()
  s.cancel(); s.setTyping(undefined)
  s.select(validSel(st().h.present, ses))
  if (input && document.activeElement === input) input.blur()
}

/** E6: the visible canvas changed (the keyboard opened or closed): the text being typed moves back into view. */
export const keepTypingInView = () => { if (session) keepInView(session.frame, session.layer) }
/** Phone: the keyboard takes the lower half, so the text being typed moves up into the top third. */
function keepInView(frame: string, layer: string) {
  if (!isPhone()) return
  const s = st(), f = frameById(s.h.present, frame), l = layerOf(s.h.present, { frame, layer }), g = l && textGeo(l)
  if (!f || !g) return
  // the line the caret is on (the first while it is not known yet)
  const at = input ? input.selectionEnd ?? 0 : 0, line = g.lines.findLast(x => x.start <= at) ?? g.lines[0]
  const c = getCam(), y = (f.y + line.top * pitchOf(f.card)) * c.z + c.y, want = s.vp.h * .22
  if (y > s.vp.h * .38 || y < 0) s.setCam({ ...c, y: c.y + want - y })
}
