/**
 * The board view as App renders it (#785): its chunk (./Board.tsx) loads lazily, without `React.lazy`, as ALL's does
 * (./browse/BrowseView.tsx, #650). Home and a card's page don't need it, so it stays out of first load. A board's built
 * page preloads the file and App starts it at load; in the app a board's link fetches it with the board's own chunk,
 * on intent (src/site/prefetch.ts) and again under the exit dissolve. Until the view and its parts (./boardParts.ts) are
 * in, the board's title holds its place over a screen of room, then the board mounts whole: mounted sooner it would
 * suspend, and React holds a suspended board back for 300 ms. From then on a switch of board is the view's own business.
 * A chunk that fails reloads a stale tab once (src/site/stale-deploy.ts) and throws to the view's `LoadBoundary`.
 */
import { createElement, startTransition, useEffect, useState } from 'react'
import type { BoardPage } from './Board'
import { boardChunk, startBoard } from './boardChunk'
import { BoardTitle } from './DotName'
import { boardMeta } from '../widgets/manifest'
import { reloadForStaleChunk } from '../site/stale-deploy'

export function BoardView(props: Parameters<typeof BoardPage>[0]) {
  // reads module state (`boardChunk`), which a resolving import flips
  'use no memo'
  const id = props.id, view = boardChunk()
  const [open, setOpen] = useState(() => !!view?.boardIn(id))
  const [failed, setFailed] = useState<{ error: unknown } | null>(null)
  useEffect(() => {
    if (open) return
    let live = true
    startBoard(id).then(() => { if (live) startTransition(() => setOpen(true)) }, (error: unknown) => { if (!live) return; reloadForStaleChunk(); setFailed({ error }) })
    return () => { live = false }
  }, [open, id])
  if (failed) throw failed.error
  return open && view ? createElement(view.BoardPage, props)
    : <section className="board-view" aria-busy="true"><BoardTitle title={boardMeta(id)?.title ?? ''} /></section>
}
