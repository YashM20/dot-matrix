/**
 * The card page's second sample of a card's facts (#651, ./WidgetPage.tsx `useFollowedFacts`): its default frame at the
 * visitor's time. In one idle task it was 62 to 66 ms at 4x CPU after a desktop open of pond-koi (#794). Now:
 * - the sampling worker draws and samples it when the page already runs one and the card may draw there;
 * - else the main thread does it in idle slices: the draw in one, then the sample in bands of `FACT_ROWS` rows
 *   (`sampleLayersSteps`, the same dots as one go), as many bands a slice as the idle time left allows, at most
 *   `SLICE_MS` of them;
 * - except a card whose live frames draw on the main thread (`mainThread`): its layers read buffers every draw of it
 *   repaints (a pond's tile raster, the aurora's sky), and the live card draws between two slices, so a later band
 *   would sample a later frame. Its draw and sample share one slice, as before.
 * Its own chunk with the page: the first load never pulls it in.
 */
import type { ThemeTokens } from '../../engine/types'
import { createDotBuffer } from '../../engine/buffer/dotBuffer'
import { sampleLayersSteps } from '../../engine/sampler/gridSampler'
import { defaultFrame, drawnFacts, factsFor, factsGrid, litIn, type DrawnFacts } from '../../widgets/drawnFacts'
import { factsOf, type SampledFacts } from '../../widgets/meta'
import type { WidgetPreset } from '../../widgets/types'
import { forgetCard, workerCard, workerRunning } from '../../workers/client'
import type { FactsReply, FactsRequest, SampleReply } from '../../workers/protocol'

/** Rows a band samples: a few hundred cells, well under a millisecond at 4x on the largest card grid. */
export const FACT_ROWS = 8
/** Idle ms a slice leaves unused before it starts another band. */
const SPARE_MS = 3
/**
 * Most ms of bands in one slice. An idle period runs up to 50 ms, and filling it made pond-koi's slice a 45 ms task at
 * 4x CPU (perf-ab, #794): a tap landing then waited for it.
 */
export const SLICE_MS = 4

type Idle = (fn: (deadline?: IdleDeadline) => void) => () => void
/** Run `fn` when the main thread is idle, at most 2 s on (a short timer where requestIdleCallback is missing: Safari). */
export const whenIdle: Idle = fn => {
  if (typeof requestIdleCallback === 'function') { const id = requestIdleCallback(fn, { timeout: 2000 }); return () => cancelIdleCallback(id) }
  const id = window.setTimeout(fn, 50); return () => clearTimeout(id)
}

/**
 * Sample `p`'s facts at the visitor's time and hand them to `done`, off the main thread when it can. Returns a cancel.
 * A card that keeps its live state on the main thread (`mainThread`) never goes to the worker; a worker error falls
 * back to the slices.
 */
export function followFacts(p: WidgetPreset, theme: ThemeTokens, done: (facts: SampledFacts) => void): () => void {
  let stop = () => {}, live = true
  const local = () => { if (live) stop = slicedFacts(p, theme, d => done(factsOf(p, d))) }
  const at = workerRunning() && !p.mainThread ? workerCard(r => {
    forgetCard(at!.card)
    const reply = r as SampleReply | FactsReply
    if (!live) return
    if (reply.kind === 'facts') done(factsOf(p, reply.facts))
    else local()
  }) : null
  if (at) at.w.postMessage({ kind: 'facts', card: at.card, preset: p.id, theme } satisfies FactsRequest)
  else local()
  return () => { live = false; if (at) forgetCard(at.card); stop() }
}

/**
 * `factsFor` on the main thread in idle slices: the draw, then bands of `FACT_ROWS` rows (a `mainThread` card: both in
 * one slice). `idle` schedules a slice.
 */
export function slicedFacts(p: WidgetPreset, theme: ThemeTokens, done: (facts: DrawnFacts) => void, idle: Idle = whenIdle): () => void {
  // a main-thread card's frame is only whole until its next live draw: sample it in the slice that draws it
  if (p.mainThread) { const stop = idle(() => done(factsFor(p, theme))); return () => stop() }
  let stop = idle(draw)
  const grid = factsGrid(p, theme)
  function draw() {
    const layers = defaultFrame(p, grid), buf = createDotBuffer(grid.cols * grid.rows)
    let step: (rows: number) => boolean
    try { step = sampleLayersSteps(layers, grid, p.style, theme, buf) } catch { done(drawnFacts(layers, 0)); return }
    const band = (deadline?: IdleDeadline) => {
      let more: boolean
      const end = performance.now() + SLICE_MS
      try {
        do more = step(FACT_ROWS)
        while (more && (deadline?.timeRemaining() ?? 0) > SPARE_MS && performance.now() < end)
      } catch { done(drawnFacts(layers, 0)); return }
      if (more) stop = idle(band)
      else done(drawnFacts(layers, litIn(buf)))
    }
    stop = idle(band)
  }
  return () => stop()
}
