/**
 * Kinetic board, 08 CROWD (#460, #513), part 3: what frames the stand. Over the back rows, the roof: its underside and a
 * lit fascia, with floodlight banks on masts. Under the near tier (./kinetic-crowd-tier.ts), the front rail and a
 * strip of pitch. All on a 2-cell lattice, so every piece is big enough to read; fixed, so built once.
 */
import type { Field, Layer } from '../../engine/types'

/** Lattice (card cells per dot) and its width; the roof's first card row and the rail's. */
const K = 2, N = 72, ROOF_TOP = 12, RAIL_TOP = 122
/** Lattice rows from the roof's top: the floodlight banks, their masts, the roof's underside, the fascia. */
const LAMPS = [0, 1], MAST = 2, TRUSS = 3, FASCIA = 4
/** Lattice rows from the rail's top: the rail and the pitch. */
const RAIL = 0, PITCH = 1
/** Floodlight banks: the left lattice column of each, six lamps wide. */
const BANKS = [5, 24, 42, 61]

/**
 * A field over a strip of lattice rows that starts at card row `top`: `f` gets the lattice column and the row within
 * the strip. Each strip is its own lattice group with `bounds`, so the sampler visits only its rows.
 */
export function strip(top: number, rows: number, f: (c: number, r: number) => number): Pick<Layer, 'field' | 'lattice' | 'origin'> {
  const last = Math.floor((144 - top) / K) - 1
  const field: Field = (u, v) => f(Math.round(u * (N - 1)), Math.round(v * last))
  field.bounds = [0, 0, N - 1, rows - 1]
  return { field, lattice: K, origin: [0, top] }
}
const inBank = (c: number) => BANKS.some(b => c >= b && c < b + 6)
let built: Layer[] | undefined
export function groundLayers(): Layer[] {
  if (built) return built
  const roof = (f: (c: number, r: number) => number) => strip(ROOF_TOP, FASCIA + 1, f), front = (f: (c: number, r: number) => number) => strip(RAIL_TOP, PITCH + 1, f)
  built = [
    // lamps: two rows of six per bank, lit
    { ...roof((c, r) => (LAMPS.includes(r) && inBank(c) ? 1 : 0)), tone: 'idle' },
    // the roof: masts under the banks, then its underside and the lit fascia
    { ...roof((c, r) => (r === MAST && BANKS.some(b => c === b + 1 || c === b + 4) ? 1 : 0)), tone: 'mid' },
    { ...roof((_c, r) => (r === TRUSS ? .6 : 0)), tone: 'faint' },
    { ...roof((_c, r) => (r === FASCIA ? .8 : 0)), tone: 'mid' },
    // the front rail, and the pitch's mowing stripes under it
    { ...front((_c, r) => (r === RAIL ? 1 : 0)), tone: 'mid' },
    { ...front((c, r) => (r === PITCH ? (Math.floor(c / 6) % 2 ? .4 : .6) : 0)), tone: 'faint' },
  ]
  return built
}
