/**
 * What a board's page draws its first frame with, beside the view itself (#785): the board's cards, its intro, and the
 * sound or HIVE's button on the boards that have one. Each part is its own chunk, so no other view loads it.
 * `boardReady` starts them together and `boardIn` says when all are in, and a part that is in renders at once. That
 * matters on a cold page: `React.lazy` and `use()` suspend once even for a chunk that has landed, and React then holds
 * the reveal until 300 ms after the fallback showed. Part of the board view's chunk (./Board.tsx).
 */
import { lazy, type ComponentType } from 'react'
import { cachedBoard, loadBoard } from '../widgets/manifest'

function part<P extends object>(load: () => Promise<ComponentType<P>>) {
  let landed: ComponentType<P> | undefined, loading: Promise<ComponentType<P>> | undefined
  const start = () => (loading ??= load().then(c => (landed = c), (e: unknown) => { loading = undefined; throw e }))
  const Lazy = lazy(() => start().then(c => ({ default: c })))
  return {
    start, landed: () => !!landed,
    /** The component itself once it is in, else a lazy one. Pick it once per mount (`useState`): the two are different types. */
    pick: (): ComponentType<P> => landed ?? (Lazy as unknown as ComponentType<P>),
  }
}

/** The board's intro under the grid (#540) and its words. It has no Suspense of its own, so nothing under the grid jumps
 * down when it lands; on a cold phone page it also waits for the static head's first paint (./BoardIntro.tsx, #780). */
export const intro = part(() => import('./BoardIntro').then(m => m.introReady.then(() => m.BoardIntro)))
/** The levels board's PRESS START button: no Suspense of its own either, so the grid never shifts down when it arrives. */
export const hive = part(() => import('./game/HiveStart').then(m => m.HiveStart))
/** Sound (C5): only the instrument and scope boards fetch the audio engine. */
export const audio = part(() => import('../audio/AudioCards').then(m => m.AudioCards))
export const AUDIO_BOARDS: ReadonlySet<string> = new Set(['instrument', 'scope'])

const partsOf = (id: string) => [intro, ...(AUDIO_BOARDS.has(id) ? [audio] : []), ...(id === 'levels' ? [hive] : [])]

/** True when board `id` can draw whole in one commit. */
export const boardIn = (id: string): boolean => !!cachedBoard(id) && partsOf(id).every(p => p.landed())
/** Starts everything board `id` needs, side by side. Settles, never rejects: the board shows its own error state. */
export const boardReady = (id: string): Promise<unknown> => Promise.allSettled([loadBoard(id), ...partsOf(id).map(p => p.start())])
