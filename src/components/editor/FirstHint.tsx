/**
 * The first-visit tip (#628): one line above the canvas on how to move a frame, add or edit text and add code. It
 * sits in the stage's flow, so the canvas below it is shorter and it never covers a frame. It goes for good (in this
 * browser) when its × is pressed or after the visitor's first edit (the first undo step). Keeping or opening a link
 * from its prompt makes an undo step too, but it is not the visitor's edit: the tip stays (`isLinkStep`). When it goes, the camera
 * moves by its height, so the frames stay where they are on screen.
 *
 * Every verb is the editor's own input: a frame's name label drags the frame (gestures.ts, on touch too, where a drag
 * on the frame itself pans); T or C then a click on a frame adds a text layer to type into or a code layer; a
 * double-click on text types into it (a mouse), a tap on the selected text does (touch).
 */
import { useEffect, useRef, useState } from 'react'
import { CloseIcon } from '../icons'
import { getCam, getEditor, isLinkStep, useEditor } from './store'
import './hint.css'

/** localStorage: `off` once the tip has gone. */
export const HINT_KEY = 'dot480:make-hint'
const seen = () => { try { return localStorage.getItem(HINT_KEY) === 'off' } catch { return false } }

export function FirstHint({ phone }: { phone: boolean }) {
  const [shown, setShown] = useState(() => !seen())
  const ref = useRef<HTMLParagraphElement>(null)
  const past = useEditor(s => s.h.past), first = useRef(past)
  const hide = (refocus = false) => {
    const el = ref.current, dy = el?.getBoundingClientRect().height ?? 0, s = getEditor()
    if (refocus) el?.closest('.ed-root')?.querySelector<HTMLElement>('.ed-top button:not(:disabled)')?.focus()
    if (dy) { const c = getCam(); s.setCam({ ...c, y: c.y + dy }) }
    setShown(false)
    try { localStorage.setItem(HINT_KEY, 'off') } catch { /* private mode: it goes for this visit */ }
  }
  // the first edit: a new undo step (a drag commits on release, so the canvas never moves under the pointer)
  // a link the visitor kept from its prompt is not their edit: the edits count from there
  useEffect(() => { if (isLinkStep(past)) first.current = past; if (shown && past !== first.current) hide() }) // eslint-disable-line react-hooks/exhaustive-deps
  if (!shown) return null
  return <p ref={ref} className="ed-tip">
    {phone
      ? <span>Drag a frame by its name to move it. Pick text or code below, then tap a frame to add it. Tap text twice to edit it.</span>
      : <span>Drag a frame by its name to move it. Press T or C, then click a frame to add text or code. Double-click text to edit it.</span>}
    <button type="button" aria-label="Hide this tip" onClick={() => hide(true)}><span className="glyph-mark"><CloseIcon /></span></button>
  </p>
}
