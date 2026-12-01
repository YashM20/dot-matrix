/**
 * The site bar's section indicator on a post (#40): `03 / 14 · QUANTIZATION`, the section in view, and a button that
 * opens the contents. The contents are a native popover (light dismiss, Escape, focus back to the button, the top
 * layer: no script for any of that), a panel under the bar on wide screens and a bottom sheet on phones
 * (`./site-bar.css`). It is site navigation, so its links stay plain links in the Tab order: no menu roles.
 * Without the Popover API the button hides and the hero's contents list is the way in.
 */
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react'
import { ChevronDownIcon, CloseIcon } from '../../components/icons'
import { scrollBehavior } from '../motion'
import { pushUrl } from '../safe-url'
import type { BarSection } from './sections'

const pad = (n: number) => String(n).padStart(2, '0')

/** The section in view: the last one whose top has passed the upper third of the screen; the last one at the very bottom. -1 above the first. */
function useCurrent(sections: readonly BarSection[]): number {
  const [cur, setCur] = useState(-1)
  useEffect(() => {
    let raf = 0
    const measure = () => {
      raf = 0
      const se = document.scrollingElement ?? document.documentElement
      if (sections.length && se.scrollTop + innerHeight >= se.scrollHeight - 2) { setCur(sections.length - 1); return }
      const line = innerHeight / 3
      let i = -1
      for (let k = 0; k < sections.length; k++) {
        const el = document.getElementById(sections[k].id)
        if (el && el.getBoundingClientRect().top <= line) i = k
      }
      setCur(i)
    }
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(measure) }
    measure()
    addEventListener('scroll', onScroll, { passive: true })
    addEventListener('resize', onScroll, { passive: true })
    return () => { removeEventListener('scroll', onScroll); removeEventListener('resize', onScroll); cancelAnimationFrame(raf) }
  }, [sections])
  return cur
}

const ID = 'bar-contents'

/**
 * Scrolls a section to the top (under the bar: the page's scroll padding). Figures above it mount as the page passes
 * them and change height mid-scroll, so a smooth scroll can end off target: once it ends (or after a second where
 * `scrollend` is missing) it lines up again, instantly. After that the browser's scroll anchoring holds it. A reader
 * who scrolls, taps or presses a key first, or a second pick, cancels the correction.
 */
let cancelLanding = () => {}
const INTERRUPT = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const
function land(el: HTMLElement) {
  cancelLanding()
  const behavior = scrollBehavior()
  el.scrollIntoView({ behavior, block: 'start' })
  if (behavior !== 'smooth') return
  const stop = () => {
    clearTimeout(timer)
    removeEventListener('scrollend', again)
    for (const t of INTERRUPT) removeEventListener(t, stop, true)
    cancelLanding = () => {}
  }
  function again() { stop(); el.scrollIntoView({ behavior: 'instant', block: 'start' }) }
  const timer = setTimeout(again, 1000)
  addEventListener('scrollend', again)
  for (const t of INTERRUPT) addEventListener(t, stop, { capture: true, passive: true })
  cancelLanding = stop
}

/** `site`: the bar's nav links, repeated at the foot of the phone sheet (the bar hides them there to make room). */
export function SectionMenu({ sections, site }: { sections: readonly BarSection[]; site: ReactNode }) {
  const cur = useCurrent(sections), pop = useRef<HTMLDivElement>(null)
  const label = cur < 0 ? `CONTENTS · ${pad(sections.length)}` : `${pad(cur + 1)} / ${pad(sections.length)} · ${sections[cur].title.toUpperCase()}`

  // a pick closes the contents, then lands on the section: the address gets its hash, focus moves into it (so Tab
  // carries on from there, not from the bar), and the scroll honours reduced motion
  const pick = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const el = document.getElementById(id)
    if (!el || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    pop.current?.hidePopover()
    pushUrl(`#${id}`)
    // focus lands on the section's heading (its dot title), so a keyboard ring marks a heading, not the whole section
    const to = document.getElementById(`${id}-h`) ?? el
    if (!to.hasAttribute('tabindex')) to.setAttribute('tabindex', '-1')
    to.focus({ preventScroll: true })
    land(el)
  }

  return (
    <>
      <button type="button" className="site-bar-sec" popoverTarget={ID} aria-controls={ID}>
        <span className="sr-only">Contents, section </span>
        <span className="site-bar-sec-text">{label}</span>
        <ChevronDownIcon />
      </button>
      <div id={ID} className="bar-contents" popover="auto" ref={pop}>
        <div className="bar-contents-head">
          <span>CONTENTS</span>
          <button type="button" className="bar-contents-close" popoverTarget={ID} popoverTargetAction="hide" aria-label="Close contents"><CloseIcon /></button>
        </div>
        <nav aria-label="Contents">
          <ol>
            {sections.map((s, k) => (
              <li key={s.id}>
                <a href={`#${s.id}`} aria-current={k === cur ? 'true' : undefined} onClick={e => pick(e, s.id)}><span>{pad(k + 1)}</span>{s.title}</a>
              </li>
            ))}
          </ol>
        </nav>
        <div className="bar-contents-site">{site}</div>
      </div>
    </>
  )
}
