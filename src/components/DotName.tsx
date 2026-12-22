/**
 * A board or widget name in the engine's own dot type (docs/LAYOUT-THEME-PLAN.md Â§1c #3, T6; Nothing's rule: dot type
 * only for names). The name is a `Layer[]` of `textAt` fields on a cell grid, sampled and drawn by `DotCanvas` like any
 * card (Field â†’ Grid Sampler â†’ Renderer), so every glyph pixel is one dot. It wraps at word boundaries to the width of
 * its box (a ResizeObserver on the parent), so a long name on a phone takes two lines instead of overflowing. The
 * canvas is decoration (`aria-hidden`): the heading around it carries the name as text. A built page carries its own
 * name already drawn by the same pipeline at every wrap (./dotNameTable.ts, #794): the first commit puts that SVG in
 * place, so it samples and renders nothing.
 */
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { DotCanvas } from './DotCanvas'
import type { Layer } from '../engine/types'
import { toneColor } from '../engine/sampler/tone'
import { nameGrid, nameLayers, nameLines, nameStyle } from './dotNameLines'
import { builtName, namePrefix } from './dotNameTable'
import { boxWidth, mediaWidth, type NameBox } from './dotNameBox'
import { useDisplaySkinLater } from './skins/store'
import { useThemeTokens } from '../site/theme/useTheme'
import { svgHtml } from '../lib/trusted'
import { drawn as drawnStat } from '../site/stats'

/** A board title is `NAME: what it is`: the name goes in dot type, the rest stays text beside it. */
const splitTitle = (title: string): [string, string] => { const i = title.indexOf(': '); return i < 0 ? [title, ''] : [title.slice(0, i), title.slice(i + 2)] }

/** The board heading: the name in dot type (its text for screen readers), the subtitle as a mono label. */
export function BoardTitle({ title, id }: { title: string; id?: string }) {
  const [name, sub] = splitTitle(title)
  return <h2 className="board-title" id={id}>
    <span className="sr-only">{name}{sub && ', '}</span><DotName text={name} />{sub && <span className="board-title-sub">{sub}</span>}
  </h2>
}

/** `box`: where the name sits, so its first wrap is at the width the page's CSS gives that box (./dotNameBox.ts). */
export function DotName({ text, pitch = 3, className = '', box: at = 'title' }: { text: string; pitch?: number; className?: string; box?: NameBox }) {
  const box = useRef<HTMLSpanElement>(null)
  // first guess: the box's width as the CSS gives it at the window's width, both known without a layout (media queries,
  // not innerWidth), so the first commit already has the lines the box takes. The window's own width wrapped six card
  // names on one line in a phone's first paint and on two after it (#794). The box's own width follows from its observer
  const [width, setWidth] = useState(() => typeof matchMedia === 'undefined' ? 0 : boxWidth(at, mediaWidth()))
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
  const theme = useThemeTokens(), skin = useDisplaySkinLater()
  const lines = useMemo(() => wrapped.split('\n'), [wrapped])
  const grid = useMemo(() => nameGrid(lines, pitch), [lines, pitch])
  // made on the first call: a page that has its name built (./dotNameTable.ts) never needs them
  const layers = useMemo(() => { let l: Layer[] | undefined; return () => (l ??= nameLayers(grid, lines)) }, [grid, lines])
  const style = useMemo(() => nameStyle(pitch), [pitch])
  // the build's frame of this name (#794), while the page has only shown OLED: another skin's overlay redraws the dots,
  // so DotCanvas draws them, and keeps them (as DisplaySurface keeps its overlay) so going back to OLED wipes it off
  const [skinned, setSkinned] = useState(skin !== 'oled')
  if (skin !== 'oled' && !skinned) setSkinned(true)
  const [prefix] = useState(namePrefix)
  const color = toneColor('value', 1, theme)
  const built = useMemo(() => skinned ? undefined : builtName(pitch, wrapped, color, prefix), [skinned, pitch, wrapped, color, prefix])
  const w = grid.cols * pitch, h = grid.rows * pitch
  return <span ref={box} className={`dot-name ${className}`} aria-hidden="true" style={{ width: w, height: h }}>
    {built ? <BuiltName svg={built.svg} dots={built.dots} width={w} height={h} /> : <DotCanvas layers={layers} grid={grid} style={style} theme={theme} change={false} />}
  </span>
}

/** The build's frame in the DOM DotCanvas gives an SVG frame on OLED (DisplaySurface's wrapper, then the SVG's box). */
function BuiltName({ svg, dots, width, height }: { svg: string; dots: number; width: number; height: number }) {
  const html = useMemo(() => svgHtml(svg), [svg])
  // DotCanvas counts the dots of each SVG frame it draws (src/site/stats.ts); so does this one
  useEffect(() => { drawnStat.dots += dots }, [html, dots])
  return <div className="skin-surface" data-skin="oled">
    <div className="dot-svg " style={{ aspectRatio: `${width} / ${height}`, width: '100%', height: 'auto' }} dangerouslySetInnerHTML={{ __html: html }} aria-hidden="true" />
  </div>
}
