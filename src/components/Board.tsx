import { startTransition, Suspense, use, useCallback, useEffect, useId, useLayoutEffect, useState, type CSSProperties } from 'react'
import { DotWidget } from './DotWidget'
import { CardRow } from './CardRow'
import { widgetPath } from '../site/routes'
import { dropHead } from '../site/static-head'
import { BoardTitle } from './DotName'
import { useThemeTokens } from '../site/theme/useTheme'
import { boardMeta, loadBoard, type BoardDef, type BoardId } from '../widgets/manifest'
import type { ControlPatch } from '../engine'
import type { WidgetPreset } from '../widgets/types'
import { duration } from '../engine/motion'
import type { DotCanvasProps } from './DotCanvas'
import { pick, useLiveData } from '../data/useLiveData'
import { useBlurbs } from './useBlurbs'
import { useMinuteTick } from '../hooks/useMinuteTick'
import { VIEW_EXIT_MS } from './boardChunk'
import { AUDIO_BOARDS, audio, boardReady, hive, intro } from './boardParts'
import { NextBoard } from './NextBoard'
import { LoadBoundary, LoadFailed } from './LoadBoundary'
import { fillLater, later as heldSlots, watchBoard } from './boardReturn'
import { entryY } from '../site/history'
// the board grid's rules load with this chunk (#794): no other view draws .board-grid
import './Board.css'

export { boardIn, boardReady } from './boardParts' // what BoardView waits for

const CARD_EXIT_MS = 220

/**
 * Card choreography for a grid of `count` cards in `columns`: enter on a diagonal stagger
 * (row + column) with a Bayer reveal; exit on the same diagonal, quicker, so the whole view
 * clears inside `VIEW_EXIT_MS`.
 */
export function cardMotion(i: number, columns: number, count: number, leaving: boolean): Pick<DotCanvasProps, 'enter' | 'exit'> {
  const diag = Math.floor(i / columns) + (i % columns)
  const lastDiag = Math.max(1, Math.floor((count - 1) / columns) + Math.min(columns, count) - 1)
  return {
    enter: { delay: diag * duration.stagger, mask: 'bayer' },
    exit: leaving ? { delay: diag * (VIEW_EXIT_MS - CARD_EXIT_MS) / lastDiag, mask: 'bayer', duration: CARD_EXIT_MS } : null,
  }
}

/** A card with a taller phone form (#467) tells its slot that form's shape, so a wide board caps the slot by it. */
const narrowShape = (preset: WidgetPreset) => (preset.narrow ? { '--narrow-shape': `${preset.narrow.grid.cols} / ${preset.narrow.grid.rows}` } : {}) as CSSProperties

/** Initial board store: each shared key takes the first card default that defines it. */
function seedShared(board: BoardDef): ControlPatch {
  const out: ControlPatch = {}
  for (const key of board.shared ?? []) {
    const owner = board.items.find(p => typeof p.defaults?.[key] === 'number')
    if (owner) out[key] = owner.defaults![key]
  }
  return out
}

/**
 * A board's page as the app shows it: the board on screen (`id`, which trails `board` during the exit swap), then the
 * way to the next one. The root of the board view's own chunk (#785), loaded by ./boardChunk.ts through ./BoardView.tsx.
 */
export function BoardPage({ id, board, leaving, onPick }: { id: string; board: string; leaving: boolean; onPick: (id: string) => void }) {
  return <><Board key={id} id={id} leaving={leaving} onPick={onPick} /><NextBoard board={board} onPick={onPick} /></>
}

/**
 * A board by id: its chunk loads on first open (`widgets/manifest`); the title holds the place meanwhile. `onPick` opens
 * another board in place (the intro's related board link).
 */
function Board({ id, leaving = false, onPick }: { id: string; leaving?: boolean; onPick?: (id: string) => void }) {
  void boardReady(id) // the parts are fetched alongside the board's chunk, not after it
  const title = <BoardTitle title={boardMeta(id)?.title ?? ''} />
  return <LoadBoundary fallback={<section className="board-view">{title}<LoadFailed what="This board" /></section>}>
    <Suspense fallback={<section className="board-view" aria-busy="true">{title}</section>}>
      <LoadedBoard id={id} leaving={leaving} onPick={onPick} />
    </Suspense>
  </LoadBoundary>
}

function LoadedBoard({ id, leaving, onPick }: { id: string; leaving: boolean; onPick?: (id: string) => void }) {
  const board = use(loadBoard(id)) // marked once it is in, so it doesn't suspend then (src/site/settled.ts)
  const [Intro] = useState(intro.pick), [HiveStart] = useState(hive.pick), [AudioCards] = useState(audio.pick)
  // the site theme (src/site/theme): each card resolves its own tokens (a photo card pins the dark scheme)
  const theme = useThemeTokens()
  const tick = useMinuteTick()
  const titleId = useId()
  // board-level shared data (`BoardDef.shared`): one store, merged into every card, written by any card's controls
  // (the Board is keyed by id, so the store starts fresh on every board switch)
  const [shared, setShared] = useState(() => seedShared(board))
  const onShared = useCallback((patch: ControlPatch) => setShared(prev => ({ ...prev, ...patch })), [])
  const sharing = !!board.shared?.length
  // live sources (`BoardDef.sources`): fixture → cached → live data, merged over each card's defaults
  const live = useLiveData(board.sources)
  const blurbs = useBlurbs(), blurb = blurbs?.boardBlurbs[board.id as BoardId]
  // the built page's static head (scripts/site/board-head-html.ts, #644) leaves in the commit that draws this blurb
  useLayoutEffect(() => { if (blurb) dropHead() }, [blurb])
  // Back to this board (#794): the slots far off the screen hold their place at their height on the first render, and
  // fill in after the view transition's new snapshot (./boardReturn.ts); each slot's place is kept while it is shown
  const [held, setHeld] = useState(() => heldSlots(board.id, entryY()))
  useEffect(() => held ? fillLater(() => startTransition(() => setHeld(null))) : undefined, [held])
  const [watch] = useState(() => watchBoard(board.id))
  useEffect(() => watch.start(), [watch])
  // each grid cell is a slot: the card, then its quiet row (OPEN → and the card's actions, ./CardRow.tsx)
  const cards = (map: (p: WidgetPreset) => WidgetPreset) => board.items.map((preset, i) => held?.has(preset.id)
    ? <div key={preset.id} ref={watch.slot(preset.id)} className="dot-slot" aria-hidden="true" style={{ ...narrowShape(preset), height: held.get(preset.id) }} />
    : <div key={preset.id} ref={watch.slot(preset.id)} className="dot-slot" style={narrowShape(preset)}>
    <DotWidget type={preset.id} preset={map(preset)} tick={preset.clock ? tick : undefined} boardOrder={i}
      data={board.sources ? pick(live, preset.defaults) : undefined}
      {...(sharing ? { shared, sharedKeys: board.shared, onShared } : {})} {...cardMotion(i, board.columns, board.items.length, leaving)} />
    <CardRow id={preset.id} name={preset.name} href={widgetPath(preset.id)} />
  </div>)
  return (
    <section className="board-view" aria-labelledby={titleId} ref={watch.view}>
      <BoardTitle title={board.title} id={titleId} />
      <p className="board-blurb">{blurb}</p>
      {/* C4: the levels board opens HIVE in play mode (the cards stay as attract-mode previews) */}
      {board.id === 'levels' && <HiveStart theme={theme} />}
      {/* one card size on every board, a wide board aside: ./Board.css fits the columns (DESIGN.md › Board grid) */}
      <div className="board-grid" data-density={board.density ?? 'standard'}>
        {/* cards enter (and exit) on a diagonal stagger, each revealing its dots in Bayer order */}
        {/* sound (C5): on the instrument / scope boards the shared store drives src/audio and the cards get live analysis */}
        {AUDIO_BOARDS.has(board.id)
          ? <Suspense fallback={null}><AudioCards boardId={board.id} shared={shared} onShared={onShared} titleId={titleId}>{cards}</AudioCards></Suspense>
          : cards(p => p)}
      </div>
      <LoadBoundary fallback={null}><Intro id={board.id} onPick={onPick} /></LoadBoundary>
    </section>
  )
}
