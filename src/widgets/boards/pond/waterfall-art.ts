/**
 * 10 WATERFALL (#634): one frame of the scene, after step 6 of solutionb's 8-frame tutorial sheet, drawn again in
 * dots at one card cell a pixel (144 × 132, about 2.5 cells to the sheet's pixel). The sheet's steps are the layers:
 * 1. Block in: the pool, two rock ledges with grass tufts (`./waterfall-rocks.ts`), the river and the fall.
 * 2. Shade the fall in tall strips over a back sheet (`./waterfall-water.ts`).
 * 3. Light the lip and the foam; ripples and a reflection on the pool.
 * 4. Slide streaks down at three speeds.
 * 5. Roll the foam through four splash drawings, two frames each.
 * 6. Curl the lip, ring the pool, and play the 8 frames as a loop.
 *
 * The inks are the board's greys (`./waterfall-ink.ts`). There is no red: the pond's red is the koi's, and a red
 * lip or red foam would read as lava. Integer pixel math, a square root for the rings and `dsin` for the mist, so
 * every engine paints the same frame.
 */
import { FRAMES, newFrame, putter, type Frame, type Put } from './waterfall-ink'
import { paintGrass, paintRocks } from './waterfall-rocks'
import { paintFall, paintFoam, paintPool } from './waterfall-water'

export { FRAMES, H, TONES, W, type Frame } from './waterfall-ink'

/** A painter that yields between slices of its work (`paintSteps`). */
type Steps<R = void> = Generator<void, R, void>

/**
 * A still layer, painted once: its lit pixels are copied over a frame. Its one run is shared, so a frame painted at
 * once (`frame`) finishes a run a warm-up left half done instead of painting it again.
 */
function still(paintIt: (put: Put) => Steps) {
  let fr: Frame | undefined, run: Steps | undefined
  function* warm(): Steps { const own = newFrame(); yield* paintIt(putter(own)); fr = own }
  return function* over(to: Frame): Steps {
    while (!fr) { run ??= warm(); yield* run; if (!fr) run = undefined }
    const v = fr.v, tone = fr.tone
    for (let i = 0; i < tone.length; i++) if (tone[i]) { to.v[i] = v[i]; to.tone[i] = tone[i] }
  }
}
const rocks = still(paintRocks), grass = still(paintGrass)

/** Paint frame f (0..7) of the loop, back to front, yielding between slices (each well under a millisecond at 1x). */
export function* paintSteps(f: number): Steps<Frame> {
  const fr = newFrame(), put = putter(fr)
  yield* paintPool(put, f)
  yield* rocks(fr)
  yield* paintFall(put, f)
  yield* paintFoam(put, f)
  yield* grass(fr)
  return fr
}

/** Paint frame f (0..7) of the loop at once. */
export function paint(f: number): Frame {
  const it = paintSteps(f)
  for (;;) { const r = it.next(); if (r.done) return r.value }
}

/** The 8 frames, painted on first use, and the ones a warm-up (`warmFrame`) has started. */
const cache: (Frame | undefined)[] = [], started: (Steps<Frame> | undefined)[] = []
const wrap = (f: number) => ((f % FRAMES) + FRAMES) % FRAMES
/** Paint one slice of frame f: true while slices remain (the card's `prepare` runs it, #794). */
export function warmFrame(f: number): boolean {
  f = wrap(f)
  if (cache[f]) return false
  const r = (started[f] ??= paintSteps(f)).next()
  if (!r.done) return true
  cache[f] = r.value; started[f] = undefined
  return false
}
/** Frame f is painted. */
export const frameReady = (f: number): boolean => !!cache[wrap(f)]
/** Frame f, painted now if no warm-up got to it (one a warm-up left half done is finished, not started again). */
export const frame = (f: number): Frame => { while (warmFrame(f)); return cache[wrap(f)]! }
