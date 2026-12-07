/**
 * An external store read in a transition (#578). `useSyncExternalStore` re-renders every reader at once, in the task
 * that changed the store: a theme or DISPLAY pick re-sampled every card on the board (and built every card's display
 * stage) before the picked option, the header or the theme wipe could show anything. A reader through this hook
 * follows a change after the next paint, in one `startTransition` for all readers, which React splits across frames.
 * So the pick paints first and the cards follow over the next frames; a reader may show the old value until then.
 * `afterReaders(cb)` calls back a frame after the readers have committed the latest change (the busy dots end there).
 */
import { startTransition, useEffect, useRef, useState } from 'react'

const queue = new Set<() => void>()
const waiters = new Set<() => void>()
/** A change is queued for the next paint, or rendering in a transition that hasn't committed yet. */
let armed = false, rendering = false
const frame = (f: () => void) => { if (document.visibilityState === 'hidden') queueMicrotask(f); else requestAnimationFrame(() => f()) }
function flush() {
  armed = false
  const updates = [...queue]
  queue.clear()
  if (!updates.length) return committed()
  rendering = true
  startTransition(() => { for (const u of updates) u() })
}
/** A reader committed (its effect ran): the waiters go a frame later, once it has painted. */
function committed() {
  rendering = false
  // a newer change is queued: its own commit releases the waiters
  if (armed || !waiters.size) return
  const ws = [...waiters]
  waiters.clear()
  frame(() => { for (const w of ws) w() })
}
/** After the next paint (at once in a hidden tab, which paints nothing), with every reader's update in one transition. */
function afterPaint(update: () => void) {
  queue.add(update)
  if (armed) return
  armed = true
  if (document.visibilityState === 'hidden') queueMicrotask(flush)
  else requestAnimationFrame(() => setTimeout(flush, 0))
}

/** `cb` a frame after the readers have committed what is queued now; a frame from now when nothing is queued. */
export function afterReaders(cb: () => void): void {
  if (typeof document === 'undefined') return cb()
  if (!armed && !rendering) return frame(cb)
  waiters.add(cb)
}

export function useTransitionStore<T>(subscribe: (cb: () => void) => () => void, get: () => T): T {
  const [value, setValue] = useState(get), first = useRef(value)
  useEffect(() => {
    const follow = () => afterPaint(() => setValue(get()))
    // only a real change between the first render and the subscription: a reader mounting in a pick's own commit (a
    // skin overlay) must not queue an empty update, which would hold the busy dots to their cap
    if (!Object.is(get(), first.current)) follow()
    return subscribe(follow)
  }, [subscribe, get])
  useEffect(committed, [value])
  return value
}
