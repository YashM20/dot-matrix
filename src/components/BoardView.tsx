/**
 * The board view as App renders it (#785): its chunk (./Board.tsx) loads lazily. Home and a card's page don't need it,
 * so it stays out of first load. A board's built page preloads the file and App starts it at load; in the app a board's
 * link fetches it with the board's own chunk, on intent (src/site/prefetch.ts) and again under the exit dissolve.
 * The board's title holds its place over a screen of room from the first render, until the view and its parts
 * (./boardParts.ts) are all in, so a cold page suspends once. A second fallback inside would restart React's 300 ms
 * hold on a reveal, and the cards came that much later. Not `React.lazy`: it suspends even for a chunk that has landed.
 * After the first board a switch is the view's own business. A view chunk that fails throws to App's `LoadBoundary`.
 */
import { createElement, Suspense, use, useState } from 'react'
import type { BoardPage } from './Board'
import { boardChunk, startBoard } from './boardChunk'
import { BoardTitle } from './DotName'
import { boardMeta } from '../widgets/manifest'

type Props = Parameters<typeof BoardPage>[0]

function Opened(props: Props) {
  // reads module state (`boardChunk`), which a resolving import flips
  'use no memo'
  const { id } = props, [first] = useState(id)
  if (!boardChunk() || (id === first && !boardChunk()!.boardIn(id))) use(startBoard(id))
  return createElement(boardChunk()!.BoardPage, props)
}

export function BoardView(props: Props) {
  'use no memo'
  return <Suspense fallback={<section className="board-view" aria-busy="true"><BoardTitle title={boardMeta(props.id)?.title ?? ''} /></section>}>
    <Opened {...props} />
  </Suspense>
}
