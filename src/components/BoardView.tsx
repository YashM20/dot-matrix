/**
 * The board view as App renders it (#785): its chunk (./Board.tsx) loads lazily, without `React.lazy`, as ALL's does
 * (./browse/BrowseView.tsx, #650). Home and a card's page don't need it, so it stays out of first load. A board's built
 * page preloads the file and App starts it at load; in the app a board's link fetches it with the board's own chunk,
 * on intent (src/site/prefetch.ts) and again under the exit dissolve. Until it lands a placeholder a screen tall holds its place.
 * A chunk that fails reloads a stale tab once (src/site/stale-deploy.ts) and throws to the view's `LoadBoundary`.
 */
import { createElement, useEffect, useState } from 'react'
import type { BoardPage } from './Board'
import { boardPageLoaded, loadBoardPage } from './boardChunk'
import { prefetchBoard } from '../widgets/manifest'
import { reloadForStaleChunk } from '../site/stale-deploy'

export function BoardView(props: Parameters<typeof BoardPage>[0]) {
  // reads module state (`boardPageLoaded`), which a resolving import flips
  'use no memo'
  const [, landed] = useState(0)
  const [failed, setFailed] = useState<{ error: unknown } | null>(null)
  const View = boardPageLoaded(), id = props.id
  useEffect(() => {
    if (View) return
    let live = true
    void prefetchBoard(id) // the board's own chunk beside the view's, not after it
    loadBoardPage().then(() => { if (live) landed(n => n + 1) }, (error: unknown) => { if (!live) return; reloadForStaleChunk(); setFailed({ error }) })
    return () => { live = false }
  }, [View, id])
  if (failed) throw failed.error
  return View ? createElement(View, props) : <section className="view-loading" aria-busy="true" />
}
