import { useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { BACK, ENTER, keyStream } from '../data/keystrokes'

/**
 * A typing surface's element (#673, `Control.text`): a transparent text field over the control's box. The card's own
 * tap focuses it (`useControlInput` focuses `[data-dot-focus]`, and the hit pad's click does it again inside the tap,
 * which is what opens the on-screen keyboard on a phone), and Tab reaches it like a button.
 *
 * What the visitor types is read from the field's value, so a phone keyboard that composes words works as well as a
 * desktop one: letters added are struck, letters taken away are a Backspace each, and Backspace on an empty field
 * still counts. Enter is a key of its own and empties the field. Every key goes to `data[text]` (src/data/keystrokes.ts).
 */
export function TypingField({ ckey, label, style, tabIndex, onKeys, onFocus, onBlur, onRove }: {
  ckey: string; label: string; style: CSSProperties; tabIndex: number
  onKeys: (value: number) => void
  onFocus: (e: FocusEvent<HTMLElement>) => void
  onBlur: () => void
  /** Arrow keys (and Home / End): move the card's roving tab stop, as on its buttons. */
  onRove: (e: KeyboardEvent<HTMLElement>) => void
}) {
  const [stream] = useState(keyStream)
  const last = useRef('')
  const send = (keys: string) => { const v = stream.send(keys); if (v !== null) onKeys(v) }
  /** The field's new value against the last one: a Backspace per letter gone, then the letters added. */
  const changed = (value: string) => {
    const old = last.current
    let p = 0
    while (p < old.length && p < value.length && old[p] === value[p]) p++
    last.current = value
    send(BACK.repeat(old.length - p) + value.slice(p))
  }
  return <input type="text" className="dot-a11y-ctl" style={style} aria-label={label} data-dot-focus={ckey} tabIndex={tabIndex}
    autoComplete="off" autoCorrect="off" autoCapitalize="characters" spellCheck={false} enterKeyHint="enter"
    onInput={e => changed(e.currentTarget.value)}
    onKeyDown={e => {
      // a key a phone keyboard or an input method is still composing is read from the value once it lands
      if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return
      if (e.key === 'Enter') { e.preventDefault(); send(ENTER); e.currentTarget.value = ''; last.current = ''; return }
      // nothing left to take away: the key itself is the Backspace
      if (e.key === 'Backspace' && !e.currentTarget.value) { e.preventDefault(); send(BACK); return }
      if (/^(Arrow|Home$|End$)/.test(e.key)) { e.preventDefault(); onRove(e) }
    }}
    onFocus={onFocus} onBlur={e => { e.currentTarget.value = ''; last.current = ''; onBlur() }} />
}
