/**
 * An external store read in a transition (#578). `useSyncExternalStore` re-renders every reader at once, in the task
 * that changed the store: a theme or DISPLAY pick re-sampled every card on the board before the picked option, the
 * header or the theme wipe could show anything. A reader through this hook re-renders in a `startTransition`, which
 * React splits across frames and runs after the urgent update, so the pick shows first and the cards follow over the
 * next frames. The reader may show the old value for those frames; that is the point.
 */
import { startTransition, useEffect, useState } from 'react'

export function useTransitionStore<T>(subscribe: (cb: () => void) => () => void, get: () => T): T {
  const [value, setValue] = useState(get)
  useEffect(() => {
    const follow = () => startTransition(() => setValue(get()))
    // a change between the first render and the subscription
    follow()
    return subscribe(follow)
  }, [subscribe, get])
  return value
}
