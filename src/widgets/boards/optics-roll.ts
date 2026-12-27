/**
 * OPTICS · the film roll (#917): the frames the visitor shot in the viewfinder, for the darkroom to print. The
 * viewfinder (`./optics.ts`) adds one when its shutter fires on a live frame; the darkroom (`./optics-darkroom.ts`)
 * prints the newest one on its next sheet, as sharp or as soft as the visitor focused it.
 *
 * Main-thread state, like both cards' own: the worker build has no viewfinder, so its roll stays empty and the
 * darkroom's attract loop there prints the scenes as they are.
 */
export interface Exposure {
  /** The scene (`./optics-scenes.ts`) and the focus error it was shot at (focus ring minus the scene's sharp point). */
  scene: number; d: number
  /** The frame counter it was shot on, and the board time it was shot at. */
  frame: number; t: number
}
const shots: Exposure[] = []
/** The viewfinder fired: keep the frame (the last 36, a roll). */
export function expose(e: Exposure): void { shots.push(e); if (shots.length > 36) shots.shift() }
/** The frames on the roll, oldest first. */
export const roll = (): readonly Exposure[] => shots
/** Forget the roll (a fresh board clock, and the checks). */
export function rewind(): void { shots.length = 0 }
/** The newest frame shot before board time t, or null. */
export function lastBefore(t: number): Exposure | null {
  for (let i = shots.length - 1; i >= 0; i--) if (shots[i].t < t) return shots[i]
  return null
}
