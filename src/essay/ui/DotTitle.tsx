import { useEffect, useMemo, useRef, useState } from 'react'
import type { DotStyle, GridConfig, Layer } from '../../engine/types'
import { textAt, textSize } from '../../engine/layout'
import { DotCanvas } from '../../components/DotCanvas'
import { useThemeTokens } from '../../site/theme/useTheme'

const STYLE: DotStyle = { shape: 'squircle', sizeMin: .3, sizeMax: 1.55, cornerRoundness: .25, opacityMode: 'fromValue', quantizeSteps: 5 }

/** Greedy word wrap to `max` glyphs per line. */
function wrap(text: string, max: number): string[] {
  const out: string[] = []
  let line = ''
  for (const w of text.split(' ')) {
    if (line && (line + ' ' + w).length > max) { out.push(line); line = w } else line = line ? `${line} ${w}` : w
  }
  if (line) out.push(line)
  return out
}

/**
 * A heading set in the engine's own 5×7 dot font, through Field → Grid Sampler → Renderer
 * (static and sparse, so it lands on the SVG renderer). The section number is the one red element.
 * The real text sits in the heading for screen readers and search; the dots are presentational.
 * Section headings (`level === 2`) reserve their exact aspect box and only sample/mount their SVG once near
 * the viewport, keeping off-screen headings out of initial page-load TBT while preserving zero CLS.
 */
export function DotTitle({ text, num, level = 2, max = 22, smooth = false, id }: { text: string; num?: string; level?: 1 | 2; max?: number; smooth?: boolean; id?: string }) {
  const lines = useMemo(() => wrap(text.toUpperCase(), max), [text, max])
  const { grid, h, gap, lead } = useMemo(() => {
    const opts = { smooth }, [, lh] = textSize('A', opts), l = num ? textSize(`${num} `, opts)[0] + 1 : 0
    const w = Math.max(...lines.map(line => textSize(line, opts)[0])) + l
    const g = smooth ? 4 : 3
    return { grid: { cols: w + 2, rows: lines.length * (lh + g) - g + 2, pitch: smooth ? 3 : 4 } as GridConfig, h: lh, gap: g, lead: l }
  }, [lines, num, smooth])
  const ref = useRef<HTMLHeadingElement>(null)
  const [shown, setShown] = useState(() => level === 1 || typeof IntersectionObserver === 'undefined')
  useEffect(() => {
    if (shown) return
    const el = ref.current
    if (!el) return
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { setShown(true); io.disconnect() } }, { rootMargin: '400px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [shown])
  const layers = useMemo(() => {
    if (!shown) return null
    const opts = { smooth }
    const out: Layer[] = lines.map((l, i) => ({ field: textAt(grid, l, 1 + lead, 1 + i * (h + gap), opts), tone: 'value' }))
    if (num) out.push({ field: textAt(grid, num, 1, 1, opts), tone: 'active' })
    return out
  }, [shown, lines, num, smooth, grid, lead, h, gap])
  const source = useMemo(() => () => layers ?? [], [layers])
  // the headings sit on the page, not in a card: the site theme's tones (ink on paper in light)
  const theme = useThemeTokens()
  const Tag = level === 1 ? 'h1' : 'h2'
  return (
    <Tag ref={ref} className={`dot-title dot-title--${level}`} id={id}>
      <span className="sr-only">{num ? `${num}. ` : ''}{text}</span>
      <span className="dot-title-art" style={{ maxWidth: grid.cols * grid.pitch!, aspectRatio: `${grid.cols} / ${grid.rows}` }} aria-hidden="true">
        {shown && <DotCanvas layers={source} grid={grid} style={STYLE} theme={theme} renderer={level === 1 ? undefined : 'svg'} change={false} enter={level === 1 ? { delay: 150, mask: 'bayer', duration: 1100 } : undefined} />}
      </span>
    </Tag>
  )
}
