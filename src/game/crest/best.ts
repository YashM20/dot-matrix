/** CREST's best distance on this device (localStorage, no backend). Bad or missing data reads as 0. */
const KEY = 'dot480.crest.best.v1'
const MAX = 99999

export function loadBest(): number {
  try {
    const n = Number(globalThis.localStorage?.getItem(KEY))
    return Number.isFinite(n) ? Math.max(0, Math.min(MAX, Math.floor(n))) : 0
  } catch { return 0 } // private mode, storage disabled
}
/** Keeps the larger of the stored best and `metres`; returns the best. */
export function saveBest(metres: number): number {
  const best = Math.max(loadBest(), Math.max(0, Math.min(MAX, Math.floor(metres))))
  try { globalThis.localStorage?.setItem(KEY, String(best)) } catch { /* storage full / disabled */ }
  return best
}
