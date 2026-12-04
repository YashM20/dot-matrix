/**
 * Kinetic board, 08 CROWD (#460, #513), part 3: what frames the stand. Over the back rows, the roof: its underside and a
 * lit fascia, with floodlight banks on masts. Under the near tier (./kinetic-crowd-tier.ts), the front rail and a
 * strip of pitch. All on a 2-cell lattice, so every piece is big enough to read; fixed, so built once.
 */
import type { Field, Layer } from '../../engine/types'

/** Lattice (card cells per dot) and its width. */
const K = 2, N = 72
/** Lattice rows: the floodlight banks, their masts, the roof's underside, the fascia; the rail and the pitch. */
const LAMPS = [6, 7], MAST = 8, TRUSS = 9, FASCIA = 10, RAIL = 61, PITCH = 62
/** Floodlight banks: the left lattice column of each, six lamps wide. */
const BANKS = [5, 24, 42, 61]

const cell = (f: (c: number, r: number) => number): Field => (u, v) => f(Math.round(u * (N - 1)), Math.round(v * (N - 1)))
const inBank = (c: number) => BANKS.some(b => c >= b && c < b + 6)
let built: Layer[] | undefined
export function groundLayers(): Layer[] {
  if (built) return built
  const lat = { lattice: K, origin: [0, 0] as [number, number] }
  // lamps: two rows of six per bank, lit
  const lamps = cell((c, r) => (LAMPS.includes(r) && inBank(c) ? 1 : 0))
  // the roof: masts under the banks, then its underside and the lit fascia
  const masts = cell((c, r) => (r === MAST && BANKS.some(b => c === b + 1 || c === b + 4) ? 1 : 0))
  const roof = cell((_c, r) => (r === TRUSS ? .6 : 0))
  const fascia = cell((_c, r) => (r === FASCIA ? .8 : 0))
  // the front rail, and the pitch's mowing stripes under it
  const rail = cell((_c, r) => (r === RAIL ? 1 : 0))
  const pitch = cell((c, r) => (r === PITCH ? (Math.floor(c / 6) % 2 ? .4 : .6) : 0))
  built = [
    { field: lamps, ...lat, tone: 'idle' },
    { field: masts, ...lat, tone: 'mid' },
    { field: roof, ...lat, tone: 'faint' },
    { field: fascia, ...lat, tone: 'mid' },
    { field: rail, ...lat, tone: 'mid' },
    { field: pitch, ...lat, tone: 'faint' },
  ]
  return built
}
