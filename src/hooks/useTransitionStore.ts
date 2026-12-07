/**
 * An external store read in a transition (#578). `useSyncExternalStore` re-renders every reader at once, in the task
 * that changed the store: a theme or DISPLAY pick re-sampled every card on the board (and built every card's display
 * stage) before the picked option, the header or the theme wipe could show anything. A reader through this hook
 * follows a change after the next paint, in one `startTransition` for all readers, which React splits across frames.
 * So the pick paints first and the cards follow over the next frames; a reader may show the old value until then.
 */
import { startTransition, useEffect, useState } from 'react'

const queue = new Set<() => void>()
let armed = false
function flush() {
  armed = false
  const updates = [...queue]
  queue.clear()
  startTransition(() => { for (const u of updates) u() })
}
/** After the next paint (at once in a hidden tab, which paints nothing), with every reader's update in one transition. */
function afterPaint(update: () => void) {
  queue.add(update)
  if (armed) return
  armed = true
  if (document.visibilityState === 'hidden') queueMicrotask(flush)
  else requestAnimationFrame(() => setTimeout(flush, 0))
}

export function useTransitionStore<T>(subscribe: (cb: () => void) => () => void, get: () => T): T {
  const [value, setValue] = useState(get)
  useEffect(() => {
    const follow = () => afterPaint(() => setValue(get()))
    // a change between the first render and the subscription (a no-op when there was none)
    follow()
    return subscribe(follow)
  }, [subscribe, get])
  return value
}
