/**
 * Board · POND — living scenes in glyph tiles (docs/living-matter/L-pond.md, docs/LIFE.md). L1: 01 KOI. L2: 02 JELLY,
 * 03 SLIME, 04 FIREFLIES, 05 MURMUR, 06 TERRARIUM. Every card is a `src/engine/life` scene on a physics world: a
 * pure function of t until touched, then live, healing back. L3: the koi read the light hub (tilt sloshes the water,
 * `lightSrc` 1 lights them by tilt), so the board lists `pondSources` in the manifest and the eager registry. Cards are main-thread only; the sampling worker's
 * build resolves this module to `./worker-stub.ts` (vite.config.ts `mainThreadOnly`), so `engine/life` never ships
 * in `sampleWorker-*.js`. X1: 07 MARBLE (suminagashi) and the day source (`day.ts`: `?day=`, the opt-in ageing pond).
 * X-advanced #4: 08 PLANKTON (Particle Lenia creatures as dot sites); #15: 09 TURING (a fish whose spots split as it grows).
 * #634: 10 WATERFALL, a pixel-art loop of 8 frames with no world and no input (after the worlds, so they keep their slots).
 * #715: 11 MAPLE and 12 MAPLE in grey, "Koi Beneath the Maple" copied pixel for pixel, full colour and one accent.
 * #669: 13 FLOW (Flow-Lenia: creatures that fuse and split and keep their mass), last so no card's number moves.
 */
import type { World } from '../../../engine/physics/world'
import { lightSource } from '../../../site/light'
import { sampleLayers } from '../../../engine/sampler/gridSampler'
import { simAtStep } from '../../../engine/sim'
import { dot480 } from '../../../engine/theme/tokens'
import type { WidgetPreset } from '../../types'
import { numberBoard } from '../../numbered'
import { getFireflies, pondFireflies } from './fireflies'
import { getJelly, pondJelly } from './jelly'
import { currentKoi, koiProbe, pondKoi, stateHash } from './koi'
import { currentMarble, marbleProbe, pondMarble } from './marble'
import { pondDaySource } from './day'
import { getPlankton, pondPlankton } from './plankton'
import { getFlow, pondFlow } from './flow'
import { getMurmur, pondMurmur } from './murmur'
import { getSlime, pondSlime } from './slime'
import { getTerrarium, pondTerrarium } from './terrarium'
import { getTuring, pondTuring } from './turing'
import { pondWaterfall } from './waterfall'
import { pondMaple, pondMapleMono } from './maple'

export const pondBoard: WidgetPreset[] = numberBoard([pondKoi, pondJelly, pondSlime, pondFireflies, pondMurmur, pondTerrarium, pondMarble, pondPlankton, pondTuring, pondWaterfall, pondMaple, pondMapleMono, pondFlow])
/** The board's live data: the light hub (L3.6; `pond-koi` declares its keys) and the day (X1 #5: `day`, `age`). */
export const pondSources = [lightSource, pondDaySource]
/** The board's worlds (tests reset them), in card order (the waterfall and the maples have none, so the flow tank's is tenth). Lazily instantiated on read so importing the board costs nothing. */
const worldGetters: (() => World)[] = [
  () => currentKoi().world,
  () => getJelly().world,
  () => getSlime().world,
  () => getFireflies().world,
  () => getMurmur().world,
  () => getTerrarium().world,
  () => currentMarble().world,
  () => getPlankton().world,
  () => getTuring().world,
  () => getFlow().world,
]
export const pondWorlds: World[] = new Array<World>(worldGetters.length)
worldGetters.forEach((get, i) => Object.defineProperty(pondWorlds, i, { get, enumerable: true }))
/** Read-outs for tests and the browser probe (each world builds lazily on first access). */
export const pondProbe = {
  koi: koiProbe,
  get jelly() { return getJelly() },
  get slime() { return getSlime() },
  get fireflies() { return getFireflies() },
  get murmur() { return getMurmur() },
  get terrarium() { return getTerrarium() },
  marble: marbleProbe,
  get plankton() { return getPlankton() },
  get turing() { return getTuring() },
  get flow() { return getFlow() },
}

// the browser probe (scripts/life-browser.ts) sets __POND_PROBE__ before the page loads (see koi.ts)
const probing = (globalThis as { __POND_PROBE__?: boolean }).__POND_PROBE__ || (typeof location !== 'undefined' && /[?&]probe=1(&|$)/.test(location.search))
if (probing) {
  const byId = new Map(pondBoard.map((p, i) => [p.id, { preset: p, get world() { return p === pondFlow ? getFlow().world : pondWorlds[i] } }]))
  // count each card's draws (the probe reads its frame rate: the phone tier, reduced motion)
  const draws = new Map<string, number>()
  for (const p of pondBoard) { const f = p.layers; p.layers = ctx => { draws.set(p.id, (draws.get(p.id) ?? 0) + 1); return f(ctx) } }
  ;(globalThis as { __pondBoard?: unknown }).__pondBoard = {
    ids: () => pondBoard.map(p => p.id),
    mode: (id: string) => byId.get(id)?.world?.mode,
    draws: (id: string) => draws.get(id) ?? 0,
    fps: (id: string) => byId.get(id)?.preset.fps,
    /** The day source's data (X1: `day`, `age`). */
    day: () => pondDaySource.snapshot().data,
    /** The plankton's pristine state hash at step `n` (Node's: scripts/life-plankton.ts `planktonSnapshot`). */
    planktonHash: (n: number) => stateHash(simAtStep(getPlankton().world.sim, n)),
    /** The Turing skin's pristine state hash at step `n` (Node's: scripts/life-turing.ts `turingSnapshot`). */
    turingHash: (n: number) => stateHash(simAtStep(getTuring().world.sim, n)),
    /** The Flow-Lenia tank's pristine state hash at step `n` (Node's: scripts/life-flow.ts `flowSnapshot`). */
    flowHash: (n: number) => stateHash(simAtStep(getFlow().world.sim, n)),
    /** Median ms of `layers` + sample for `frames` pristine frames of card `id` (a fresh t range: each frame steps the world). */
    bench: (id: string, frames = 24) => {
      const c = byId.get(id)
      if (!c) return Infinity
      const ms: number[] = [], t0 = 200 + Math.random() * 10
      for (let i = 0; i < frames; i++) { const a = performance.now(); sampleLayers(c.preset.layers({ t: t0 + i / 30, data: {} }), c.preset.grid, c.preset.style, dot480); ms.push(performance.now() - a) }
      return ms.sort((a, b) => a - b)[frames >> 1]
    },
  }
}
