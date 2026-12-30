/**
 * Live cards ease off while a board card warms up for its first frame (#936). On POND at 4x CPU most of a warm-up's time
 * went to the cards already drawn: their live frames, and the commits after them, took 1.5 of murmur's 2.5 s. So while
 * a grid card's first warm-up runs, the board's other live cards draw about `HOLD_FPS` frames a second (each still on
 * its own clock, so its time keeps going), for at most `HOLD_MS` after the first warm-up began; then they are back to
 * full rate even if warm-ups go on, so nothing looks stuck. A card with an entrance or a press running, or one the
 * visitor is using, keeps its rate, and input frames always draw. A card's first frame after it subscribes is never held:
 * a card that just finished its own warm-up shows its first dots on the next tick, not up to a quarter second later.
 * Pure frames (goldens, exports) never pass through here.
 * Framework-free; `now` is swappable so `scripts/verify/warm-hold.ts` drives it in Node.
 */

/** Frames a second a held card draws. */
export const HOLD_FPS = 4
/** The longest a hold lasts, from the first warm-up of a run of them (ms). */
export const HOLD_MS = 2500

let warming = 0, since = 0, now = () => performance.now()

/** A grid card's first warm-up started; the returned function ends it (call it once). */
export function warmBegin(): () => void {
  if (warming++ === 0) since = now()
  let on = true
  return () => { if (on) { on = false; warming-- } }
}

/** True while live board cards should ease off. */
export const holding = (): boolean => warming > 0 && now() - since < HOLD_MS

/** Whether a held card at `fps` skips frame `frame` (it draws about `HOLD_FPS` of them a second); `first`: the card has
 *  drawn no frame since it subscribed, so it draws. */
export const skipFrame = (frame: number, fps: number, first = false): boolean =>
  !first && holding() && frame % Math.max(1, Math.round(fps / HOLD_FPS)) !== 0

/** For the check: a fake time source, and the count back to zero. */
export function holdTest(clock: () => number): void { now = clock; warming = 0; since = 0 }
