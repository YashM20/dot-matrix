/** The row batches of a windowed card grid: ALL's (`./Browse.tsx`) and a category page's (`./Category.tsx`). */
import { startTransition, useEffect, useState } from 'react'

/** Slots whose row (CardRow) is built with the first render: more than any screen shows above the fold. */
const FIRST = 24
/** Rows added per batch after that, one transition each, until every slot has its row. */
const STEP = 24
/** How many slots have their row so far: `FIRST`, then `STEP` more after each commit until `total`. A transition
 * yields to the browser while it renders, and the next batch waits for a new task, so no batch blocks input for long.
 * `raise(n)`: the first `n` get their row in the next render (SHOW MORE's page, so focus has a row to land in). */
export function useRowLimit(total: number) {
  const [limit, setLimit] = useState(FIRST)
  useEffect(() => {
    if (limit >= total) return
    const id = window.setTimeout(() => startTransition(() => setLimit(l => l + STEP)), 0)
    return () => window.clearTimeout(id)
  }, [limit, total])
  return [limit, (n: number) => setLimit(l => Math.max(l, n))] as const
}
