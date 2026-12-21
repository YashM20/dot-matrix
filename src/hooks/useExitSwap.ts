import { useEffect, useRef, useState } from 'react'

/**
 * Lags a view key behind the requested one by an exit window (`exitMs(shown)`, so views with
 * nothing to animate can leave at once), so the old view can animate out before it unmounts. Returns `[shown, leaving]`. Requests made during the window don't restart
 * it: the view swaps to the latest request when the window ends. Asking for the shown view again
 * cancels the exit.
 * `hidden`: the view is off screen (a card's page covers it). While it is, and on the render that shows it again, the
 * key follows the request at once: an old view that was never on screen has nothing to animate out. Without that, Back
 * from a card to its board rendered ALL (the card's URL reads as ALL) inside the card's view transition, and the card
 * found no board to land on (#794).
 */
export function useExitSwap<T>(requested: T, exitMs: (shown: T) => number, hidden = false): [T, boolean] {
  const [shown, setShown] = useState(requested)
  const [wasHidden, setWasHidden] = useState(hidden)
  // state set while rendering: React renders again at once, before it commits anything
  if ((hidden || wasHidden) && shown !== requested) setShown(requested)
  if (wasHidden !== hidden) setWasHidden(hidden)
  const latest = useRef(requested)
  const leaving = requested !== shown
  const ms = exitMs(shown)
  useEffect(() => { latest.current = requested })
  useEffect(() => {
    if (!leaving) return
    const id = window.setTimeout(() => setShown(latest.current), ms)
    return () => window.clearTimeout(id)
  }, [leaving, ms])
  return [shown, leaving]
}
