import { useLayoutEffect, useRef, useState, type CSSProperties, type FocusEvent, type KeyboardEvent } from 'react'
import { HIT_PAD, controlRange, keyValue, keyYOf, settle, touchIntent } from '../engine/interaction'
import { controlValueText } from '../engine/controlText'
import type { Control, GridConfig } from '../engine'
import type { ControlInput } from '../hooks/useControlInput'
import { TypingField } from './TypingField'

/**
 * Accessibility overlay (P2): one real, visually transparent element per control, placed over its
 * box, so keyboard and assistive tech drive the same `data` as the pointer:
 * `<button>` (button), `role=switch` (toggle), `<input type=range>` (slider, knob, crank, stepper),
 * a group of two ranges (xy) and a `radiogroup` (segmented). Buttons and switches share one roving
 * tab stop per card (arrow keys move between them); each range and each radiogroup is its own stop,
 * because arrows change its value. Pointer input is handled by the card itself (`useControlInput`);
 * these elements ignore the pointer, except the aria-hidden hit pads, which only set `touch-action`: tap pads
 * `manipulation`, drag pads `pan-y` (`none` once the card is engaged; touch.css), so a vertical swipe scrolls the page.
 * A typing surface (`Control.text`, #673) is a text field instead of a button (`./TypingField.tsx`), and its pad's
 * click focuses it.
 */
export function ControlOverlay({ controls: all, grid, data, input }: { controls: Control[]; grid: GridConfig; data: Record<string, number>; input: ControlInput }) {
  // a card from a link or a file is checked before it gets here; these caps keep a bad one from allocating a flood of elements
  const controls = all.length > MAX_CONTROLS ? all.slice(0, MAX_CONTROLS) : all
  const taps = controls.filter(c => c.kind === 'button' || c.kind === 'toggle')
  const [rove, setRove] = useState<string | undefined>(undefined)
  const stop = taps.some(c => c.key === rove) ? rove : taps[0]?.key
  // grouped ranges: one tab stop per group, the last one focused (or the first)
  const [groupRove, setGroupRove] = useState<Record<string, string>>({})
  const members = (g: string) => controls.filter(c => c.group === g && c.kind !== 'button' && c.kind !== 'toggle' && c.kind !== 'segmented' && c.kind !== 'xy')
  const groupStop = (g: string) => { const m = members(g); return m.some(c => c.key === groupRove[g]) ? groupRove[g] : m[0]?.key }
  // a pointer pick in a radiogroup moves the checked option (and the roving tab stop) away from the focused one:
  // focus follows the selection, without turning on the focus ring
  const root = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    const a = document.activeElement as HTMLElement | null
    if (!a || a.getAttribute('role') !== 'radio' || a.tabIndex === 0 || !root.current?.contains(a)) return
    let visible = false
    try { visible = a.matches(':focus-visible') } catch { /* old browsers */ }
    a.closest('[role=radiogroup]')?.querySelector<HTMLElement>('[role=radio][tabindex="0"]')?.focus({ preventScroll: true, focusVisible: visible } as FocusOptions)
  })
  const val = (key: string, c: Control) => { const v = data[key]; if (typeof v === 'number') return v; const { min } = controlRange(c); return Number.isFinite(min) ? min : 0 }

  const onFocus = (key: string) => (e: FocusEvent<HTMLElement>) => {
    let visible = true
    try { visible = e.currentTarget.matches(':focus-visible') } catch { /* old browsers: treat as visible */ }
    if (taps.some(c => c.key === key)) setRove(key)
    // only a grouped range is a group's stop (a button in the same group keeps the taps' roving stop)
    const g = controls.find(c => c.key === key)?.group
    if (g && groupRove[g] !== key && members(g).some(m => m.key === key)) setGroupRove(r => ({ ...r, [g]: key }))
    input.focus(key, visible)
  }
  const onBlur = () => input.focus(undefined, false)
  /**
   * A button's keys (#524): Space or Enter goes down on keydown and stays down until the key comes up (or focus leaves),
   * as a held pointer does, so a card's "hold" works from the keyboard. A click with no key down (a screen reader's)
   * stays a tap. Other keys rove.
   */
  const own = (e: KeyboardEvent<HTMLElement>) => e.key === ' ' || e.key === 'Enter'
  /** Buttons / switches: arrows and Home / End move the roving tab stop (a switch flips on its native Space / Enter click). */
  const roveKeys = (key: string) => (e: KeyboardEvent<HTMLElement>) => {
    const i = taps.findIndex(c => c.key === key), n = taps.length
    const j = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? (i + 1) % n : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? (i - 1 + n) % n
      : e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : -1
    if (j < 0 || n < 2) { input.focus(key, true); return }
    e.preventDefault()
    setRove(taps[j].key)
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-dot-focus="${CSS.escape(taps[j].key)}"]`)?.focus()
  }
  /** Ranges: our own key mapping (quantized, unbounded cranks), so every axis behaves the same. */
  const rangeKeys = (c: Control, key: string) => (e: KeyboardEvent<HTMLInputElement>) => {
    input.focus(c.key, true)
    if (c.group && groupMove(c, e)) return
    const v = keyValue(c, input.value(key), e.key)
    if (v === null) return
    e.preventDefault()
    input.set({ [key]: v })
  }

  /** A grouped range: the arrows across its axis move focus to the next or previous member. True when handled. */
  const groupMove = (c: Control, e: KeyboardEvent<HTMLInputElement>) => {
    const vertical = c.orientation === 'vertical' || c.kind === 'knob'
    const d = vertical ? (e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0) : (e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0)
    const m = members(c.group!), i = m.findIndex(x => x.key === c.key)
    if (!d || i < 0) return false
    // the arrow across the axis belongs to the group, even with one member: it never changes the value
    e.preventDefault()
    if (m.length < 2) return true
    const next = m[(i + d + m.length) % m.length]
    setGroupRove(r => ({ ...r, [c.group!]: next.key }))
    e.currentTarget.parentElement?.querySelector<HTMLElement>(`[data-dot-focus="${CSS.escape(next.key)}"]`)?.focus()
    return true
  }

  const range = (c: Control, key: string, label: string, style?: CSSProperties, focusAttr = true) => {
    const { min, max, step } = controlRange(c), v = val(key, c), bounded = Number.isFinite(min) && Number.isFinite(max)
    const tabIndex = c.group && c.kind !== 'xy' ? (c.key === groupStop(c.group) ? 0 : -1) : undefined
    return <input key={key} type="range" className="dot-a11y-ctl" style={style} aria-label={label} data-dot-focus={focusAttr ? c.key : undefined} tabIndex={tabIndex}
      min={bounded ? min : -1e9} max={bounded ? max : 1e9} step={step > 0 && bounded ? step : 'any'} value={v} aria-valuenow={v}
      aria-valuetext={controlValueText(c, data, key)}
      aria-orientation={c.orientation === 'vertical' || c.kind === 'knob' ? 'vertical' : undefined}
      onChange={e => input.set({ [key]: settle(c, Number(e.currentTarget.value)) })}
      onKeyDown={rangeKeys(c, key)} onFocus={onFocus(c.key)} onBlur={onBlur} />
  }

  const one = (c: Control) => {
    const box = place(c.box, grid), { min, max } = controlRange(c), on = val(c.key, c) >= (min + max) / 2
    switch (c.kind) {
      case 'button':
        // a typing surface (#673): a text field that sends what is typed to `data[text]`; the card reads its presses as before
        if (c.text) {
          const text = c.text
          return <TypingField key={c.key} ckey={c.key} label={c.label} style={box} tabIndex={c.key === stop ? 0 : -1} onFocus={onFocus(c.key)} onBlur={onBlur}
            onRove={roveKeys(c.key)} onKeys={v => { input.focus(c.key, true); input.set({ [text]: v }) }} />
        }
        return <button key={c.key} type="button" className="dot-a11y-ctl" style={box} aria-label={c.label} data-dot-focus={c.key} tabIndex={c.key === stop ? 0 : -1}
          onClick={() => input.press(c)} onFocus={onFocus(c.key)} onBlur={() => { input.press(c, 0); onBlur() }}
          onKeyDown={e => { if (!own(e)) return roveKeys(c.key)(e); e.preventDefault(); if (!e.repeat) input.press(c, 1) }}
          onKeyUp={e => { if (own(e)) { e.preventDefault(); input.press(c, 0) } }} />
      case 'toggle':
        return <button key={c.key} type="button" role="switch" className="dot-a11y-ctl" style={box} aria-label={c.label} aria-checked={on} data-dot-focus={c.key} tabIndex={c.key === stop ? 0 : -1}
          onClick={() => { const v = keyValue(c, val(c.key, c), 'Enter'); if (v !== null) input.set({ [c.key]: v }) }}
          onKeyDown={roveKeys(c.key)} onFocus={onFocus(c.key)} onBlur={onBlur} />
      case 'xy':
        return <div key={c.key} role="group" aria-label={c.label} className="dot-a11y-group" style={box}>
          {range(c, c.key, `${c.label} X`)}
          {range(c, keyYOf(c), `${c.label} Y`, undefined, false)}
        </div>
      case 'segmented': {
        const n = optionCount(c), sel = Math.round(val(c.key, c)), vertical = c.orientation === 'vertical'
        const choose = (i: number, focus?: HTMLElement | null) => { input.set({ [c.key]: i }); focus?.focus() }
        return <div key={c.key} role="radiogroup" aria-label={c.label} className="dot-a11y-group" style={box}
          onKeyDown={e => {
            input.focus(c.key, true)
            const v = keyValue(c, sel, e.key)
            if (v === null) return
            e.preventDefault()
            choose(v, e.currentTarget.querySelector<HTMLElement>(`[data-dot-option="${v}"]`))
          }}>
          {Array.from({ length: n }, (_, i) => (
            <button key={i} type="button" role="radio" className="dot-a11y-ctl" aria-checked={i === sel} tabIndex={i === sel ? 0 : -1}
              aria-label={c.optionLabels?.[i] ?? String(i + 1)} data-dot-option={i} data-dot-focus={i === sel ? c.key : undefined}
              style={vertical ? { left: 0, width: '100%', top: `${i / n * 100}%`, height: `${100 / n}%` } : { top: 0, height: '100%', left: `${i / n * 100}%`, width: `${100 / n}%` }}
              onClick={() => choose(i)} onFocus={onFocus(c.key)} onBlur={onBlur} />
          ))}
        </div>
      }
      default:
        return range(c, c.key, c.label, box)
    }
  }

  return (
    <div className="dot-a11y" ref={root}>
      {controls.map(c => {
        const [col, row, w, h] = c.box
        // a typing surface's pad focuses its field inside the click, so a tap on a phone opens the on-screen keyboard
        const typing = c.text ? () => root.current?.querySelector<HTMLElement>(`input[data-dot-focus="${CSS.escape(c.key)}"]`)?.focus({ preventScroll: true }) : undefined
        return <div key={`hit:${c.key}`} className={`dot-a11y-hit dot-a11y-hit--${touchIntent(c)}`}
          data-dot-hit={c.key} aria-hidden="true" style={place([col - HIT_PAD, row - HIT_PAD, w + 2 * HIT_PAD, h + 2 * HIT_PAD], grid, true)} onClick={typing} />
      })}
      {controls.map(one)}
    </div>
  )
}

/** The card spec's limits (`SPEC_LIMITS.controls`, `options` ≤ 64), kept here so first load does not import the spec. */
const MAX_CONTROLS = 64, MAX_OPTIONS = 64
/** A segmented control's option count, whole and in 1…64 whatever the document says. */
const optionCount = (c: Pick<Control, 'options'>) => Math.min(MAX_OPTIONS, Math.max(1, Math.floor(Number(c.options ?? 2)) || 1))

/** A cell box as percentages of the card, centred, at least the minimum target size. */
function place([col, row, w, h]: Control['box'], grid: GridConfig, hit = false): CSSProperties {
  const min = hit ? 'var(--dot-hit-min)' : 'var(--dot-target-min)'
  return {
    left: `${(col + w / 2 + .5) / grid.cols * 100}%`, top: `${(row + h / 2 + .5) / grid.rows * 100}%`,
    width: `max(${min}, ${w / grid.cols * 100}%)`, height: `max(${min}, ${h / grid.rows * 100}%)`,
  }
}
