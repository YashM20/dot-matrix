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

/** A still layer, painted once: its lit pixels are copied over a frame. */
function still(paintIt: (put: Put) => void) {
  let fr: Frame | undefined
  return (to: Frame) => {
    if (!fr) { fr = newFrame(); paintIt(putter(fr)) }
    for (let i = 0; i < fr.tone.length; i++) if (fr.tone[i]) { to.v[i] = fr.v[i]; to.tone[i] = fr.tone[i] }
  }
}
const rocks = still(paintRocks), grass = still(paintGrass)

/** Paint frame f (0..7) of the loop, back to front. */
export function paint(f: number): Frame {
  const fr = newFrame(), put = putter(fr)
  paintPool(put, f)
  rocks(fr)
  paintFall(put, f)
  paintFoam(put, f)
  grass(fr)
  return fr
}

/** The 8 frames, painted on first use. */
const cache: (Frame | undefined)[] = []
export const frame = (f: number): Frame => (cache[((f % FRAMES) + FRAMES) % FRAMES] ??= paint(((f % FRAMES) + FRAMES) % FRAMES))
