/**
 * A board or widget name in the engine's own dot type (docs/LAYOUT-THEME-PLAN.md Â§1c #3, T6; Nothing's rule: dot type
 * only for names). The name is a `Layer[]` of `textAt` fields on a cell grid, sampled and drawn by `DotCanvas` like any
 * card (Field â†’ Grid Sampler â†’ Renderer), so every glyph pixel is one dot. It wraps at word boundaries to the width of
 * its box (a ResizeObserver on the parent), so a long name on a phone takes two lines instead of overflowing. The
 * canvas is decoration (`aria-hidden`): the heading around it carries the name as text.
 */
import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DotCanvas } from './DotCanvas'
import type { DotStyle, GridConfig } from '../engine/types'
import { textAt, textSize } from '../engine/layout'
import { LINE, nameLines } from './dotNameLines'
import { layer } from '../widgets/chrome'
import { useThemeTokens } from '../site/theme/useTheme'

/** Quantized like every UI dot; radii are px, so they scale with the pitch (a full dot is ~84% of the pitch). */
const STYLE: DotStyle = { shape: 'squircle', sizeMin: .12, sizeMax: .42, cornerRoundness: .25, opacityMode: 'fromValue', quantizeSteps: 5 }

/** A board title is `NAME: what it is`: the name goes in dot type, the rest stays text beside it. */
const splitTitle = (title: string): [string, string] => { const i = title.indexOf(': '); return i < 0 ? [title, ''] : [title.slice(0, i), title.slice(i + 2)] }

/** The board heading: the name in dot type (its text for screen readers), the subtitle as a mono label. */
export function BoardTitle({ title, id }: { title: string; id?: string }) {
  const [name, sub] = splitTitle(title)
  return <h2 className="board-title" id={id}>
    <span className="sr-only">{name}{sub && ', '}</span><DotName text={name} />{sub && <span className="board-title-sub">{sub}</span>}
  </h2>
}

export function DotName({ text, pitch = 3, className = '' }: { text: string; pitch?: number; className?: string }) {
  const box = useRef<HTMLSpanElement>(null)
  // first guess: the window's width, which needs no layout. The box is never wider, so a name that wraps there wraps
  // in the box too, and the first commit already has its lines; the box's own width follows from its observer
  const [width, setWidth] = useState(() => typeof window === 'undefined' ? 0 : window.innerWidth)
  const upper = text.toUpperCase()
  // the wrap as a string, so a width that keeps the same lines keeps the same layers (no new sample)
  const wrapped = nameLines(upper, width, pitch).join('\n')
  const shown = useRef({ upper, pitch, wrapped })
  useLayoutEffect(() => { shown.current = { upper, pitch, wrapped } })
  // The box is read in its ResizeObserver's callback only (#794). That runs after the browser's own layout and before
  // the paint, so the read forces no layout: in a layout effect it forced the page's first layout inside React's commit,
  // and its state update pulled the commit's passive effects into the same task. When the width moves the wrap, the
  // new lines render at once (`flushSync`), so a long name never paints on one line first. The box stops being watched
  // for that render (the name's new height changes it, which would be a ResizeObserver loop) and again from the next frame.
  useLayoutEffect(() => {
    const el = box.current?.parentElement
    if (!el || typeof ResizeObserver === 'undefined') return
    let frame = 0
    const ro = new ResizeObserver(() => {
      const w = el.clientWidth, now = shown.current
      if (nameLines(now.upper, w, now.pitch).join('\n') === now.wrapped) return setWidth(w)
      ro.unobserve(el)
      flushSync(() => setWidth(w))
      frame = requestAnimationFrame(() => ro.observe(el))
    })
    ro.observe(el)
    return () => { ro.disconnect(); cancelAnimationFrame(frame) }
  }, [])
  const theme = useThemeTokens()
  const lines = useMemo(() => wrapped.split('\n'), [wrapped])
  const cols = Math.max(...lines.map(l => Math.ceil(textSize(l)[0]))) + 1
  const grid = useMemo<GridConfig>(() => ({ cols, rows: lines.length * LINE - 1, pitch }), [cols, lines.length, pitch])
  const layers = useMemo(() => { const l = lines.map((s, i) => layer(textAt(grid, s, 0, 1 + i * LINE), 'value')); return () => l }, [grid, lines])
  const style = useMemo(() => ({ ...STYLE, sizeMin: STYLE.sizeMin * pitch, sizeMax: STYLE.sizeMax * pitch }), [pitch])
  return <span ref={box} className={`dot-name ${className}`} aria-hidden="true" style={{ width: cols * pitch, height: grid.rows * pitch }}>
    <DotCanvas layers={layers} grid={grid} style={style} theme={theme} change={false} />
  </span>
}
