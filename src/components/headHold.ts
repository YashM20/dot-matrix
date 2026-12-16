/**
 * When a page takes over from its static head (scripts/site/board-head-html.ts, #780). The copy's sans words stay
 * invisible until their font is in, and a page whose chunk is preloaded can draw before that: the copy then goes away
 * unpainted and the page's own words set LCP after all its scripts, as a card page's did (#764). So a cold page waits
 * until the copy is on screen (its blurb or lede carries the mark `copyShown` reads), `HOLD_MS` (300 ms) at most. Nothing waits when no copy shows: wider than a phone, or a
 * later move inside the app. Lazy views only; first-load code uses `../site/static-head`.
 */
import { useEffect, useLayoutEffect, useState } from 'react'
import { dropHead } from '../site/static-head'
import { railPainted } from './widget/railHold'

const HEAD = '.dot-board'

const showing = () => {
  if (typeof document === 'undefined') return false // the Node checks render the board intro
  const el = document.querySelector(HEAD)
  return !!el && getComputedStyle(el).display !== 'none'
}

/** The copy's first paint (its face is the card rail's, so `railPainted` waits for it), or undefined when none shows. */
export const headPainted = (): Promise<void> | undefined => (showing() ? railPainted(undefined, HEAD) : undefined)

/** True while the view should keep its placeholder; the copy goes in the commit that draws the view. */
export function useHeadHold(): boolean {
  const [held, setHeld] = useState(showing)
  useEffect(() => {
    if (!held) return
    let live = true
    void railPainted(undefined, HEAD).then(() => { if (live) setHeld(false) })
    return () => { live = false }
  }, [held])
  useLayoutEffect(() => { if (!held) dropHead() }, [held])
  return held
}
