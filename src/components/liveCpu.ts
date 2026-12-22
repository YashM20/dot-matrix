/**
 * A live card's frames sampled on the main thread, for ./useLiveFrames.ts: the last whole frame is kept, so the next one
 * samples only the cells its layers mark dirty (`Layer.dirty`), or nothing when it is the same stable frame.
 *
 * While the card enters, what is drawn is a masked copy (`revealInto`) and the kept frame stays whole, so each reveal
 * frame is a dirty sample and a re-mask. Before, each one sampled the whole card again: on /desk/ the printer's 420 ms
 * entrance re-ran the sampler five times on the main thread (#794).
 */
import { acquireDotBuffer, releaseDotBuffer, type DotBuffer } from '../engine/buffer/dotBuffer'
import { sampleLayersInto } from '../engine/sampler/gridSampler'
import { isStable } from '../engine/sampler/repeat'
import { revealInto } from '../engine/motion/reveal'
import type { Mask } from '../engine/motion/masks'
import type { DotStyle, GridConfig, Layer, ThemeTokens } from '../engine/types'

/** The entrance's mask on the card grid (`revealBuffer`'s options without `p`). */
export interface RevealArea { cols: number; rows: number; pitch: number; mask: Mask; edge: number }
/** What to draw: `buf`, as a diff against `from` (what the canvas shows) when there is one. */
export interface CpuDraw { buf: DotBuffer; from?: DotBuffer }

export function liveCpu(cells: number) {
  let local = acquireDotBuffer(cells), prev = acquireDotBuffer(cells), shown: DotBuffer | null = null
  // `prev` holds the last sampled frame, whole; `onCanvas`: the canvas shows `prev` as it is (no mask over it)
  let hasPrev = false, onCanvas = false, lastStable: Layer[] | null = null
  return {
    /** Something else was drawn (the worker, WebGL2, a transient): the next frame samples the whole card. */
    drop() { hasPrev = false; lastStable = null },
    /** An empty frame (an entrance at p = 0). */
    blank(): DotBuffer { hasPrev = false; lastStable = null; local.n = 0; return local },
    /**
     * The frame of `all` with the entrance at `p` (-1: none; 1: its last frame), or null when the canvas already shows
     * it (`sameSize`: the canvas kept its backing size).
     */
    frame(all: Layer[], grid: GridConfig, style: DotStyle, theme: ThemeTokens, p: number, area: RevealArea, sameSize: boolean): CpuDraw | null {
      const from = hasPrev ? prev : undefined, same = !!from && lastStable === all && isStable(all)
      if (same && p < 0 && onCanvas && sameSize) return null
      let next = from!
      if (!same) {
        next = sampleLayersInto(all, grid, style, theme, local, from)
        local = prev; prev = next
      }
      hasPrev = true; lastStable = isStable(all) ? all : null
      if (p > 0 && p < 1) {
        onCanvas = false
        shown ??= acquireDotBuffer(next.n)
        return { buf: revealInto(next, shown, { ...area, p }) }
      }
      const diff = onCanvas ? from : undefined
      onCanvas = true
      return { buf: next, from: diff }
    },
    dispose() { releaseDotBuffer(local); releaseDotBuffer(prev); releaseDotBuffer(shown) },
  }
}
