/**
 * The palette's moving keys, as a pure step: the open list (`PaletteBody`) runs them, and a key pressed before that
 * list has mounted is replayed through the same step when it does (#726). Pure, so `scripts/verify/interaction-perf.ts`
 * checks it in Node.
 */

/** Where the active row goes from `sel` in a list of `n` rows on `key`, or null when the key doesn't move it. */
export function navStep(key: string, ctrl: boolean, sel: number, n: number): number | null {
  const len = Math.max(1, n)
  if (key === 'ArrowDown') return (sel + 1) % len
  if (key === 'ArrowUp') return (sel - 1 + len) % len
  if (key === 'Home' && ctrl) return 0
  if (key === 'End' && ctrl) return Math.max(0, n - 1)
  if (key === 'PageDown') return Math.max(0, Math.min(n - 1, sel + 8))
  if (key === 'PageUp') return Math.max(0, sel - 8)
  return null
}

/** The row a freshly mounted list starts on: 0, moved by any keys that arrived before it mounted. */
export const navStart = (keys: readonly string[], n: number) => keys.reduce((i, k) => navStep(k, false, i, n) ?? i, 0)
