import { Suspense, useEffect, useRef, useState, useSyncExternalStore, type ComponentType, type ReactNode } from 'react'

/** Mounted figure ids, for the headless check (`scripts/essay-browser.ts`). */
declare global { interface Window { essayMounted?: string[] } }

/**
 * Keyboard reach (#405): a figure's controls exist only once it mounts, so Tab would skip every figure that has not
 * scrolled near yet. The first Tab on the page mounts them all; off-screen animated cards still pause themselves.
 */
let tabbed = false
const heard = new Set<() => void>()
function onFirstTab(e: KeyboardEvent) {
  if (e.key !== 'Tab') return
  tabbed = true
  document.removeEventListener('keydown', onFirstTab, true)
  for (const l of [...heard]) l()
}
function onTabbed(l: () => void) {
  if (!tabbed && !heard.size) document.addEventListener('keydown', onFirstTab, true)
  heard.add(l)
  return () => { heard.delete(l) }
}
const isTabbed = () => tabbed

/**
 * A figure that loads its own chunk and mounts only when it scrolls near the viewport, or on the first Tab (above),
 * so the first view ships prose and the title and nothing else. The placeholder keeps the figure's box (no layout
 * shift). Once mounted it stays mounted; off-screen animated cards pause themselves.
 */
export function Figure({ id, body: Body, caption, wide, minHeight = 320, label = id, wait }: {
  id: string
  /** The name in the caption's "FIG 01 · NAME" (default: the id; a page with many figures of one kind keeps ids unique). */
  label?: string
  /** A `React.lazy` component made at module level (its chunk is fetched on first render). */
  body: ComponentType
  caption?: ReactNode
  wide?: boolean
  minHeight?: number
  /** What the box shows until the figure draws, when the figure knows its own size (it replaces `minHeight`). */
  wait?: ReactNode
}) {
  const ref = useRef<HTMLElement>(null)
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined')
  const near = useSyncExternalStore(onTabbed, isTabbed, () => false) || seen
  useEffect(() => {
    const el = ref.current
    if (!el || near) return
    const io = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) setSeen(true) }, { rootMargin: '240px 0px' })
    io.observe(el)
    return () => io.disconnect()
  }, [near])
  useEffect(() => { if (near) (window.essayMounted = window.essayMounted ?? []).push(id) }, [near, id])
  return (
    <figure ref={ref} id={`fig-${id}`} className={`fig${wide ? ' fig--wide' : ''}`} data-fig={id} data-mounted={near ? '1' : '0'}>
      <div className="fig-body" style={near || wait ? undefined : { minHeight }}>
        {near ? <Suspense fallback={wait ?? <div className="fig-wait" style={{ minHeight }} aria-hidden="true" />}><Body /></Suspense> : wait ?? <div className="fig-wait" aria-hidden="true" />}
      </div>
      {caption && <figcaption data-fig={label}>{caption}</figcaption>}
    </figure>
  )
}
