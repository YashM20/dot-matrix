/**
 * Board · PHYSICS — dots you can touch (docs/WEB-PLAN.md C2). Every card is a `src/engine/physics` world:
 * a pure function of t (seeded, fixed dt, looped) until a pointer moves on it, then a live simulation that
 * takes the pointer, the keyboard (Enter on the card = a kick) and tilt (`data.gx` / `data.gy`, in g, from the
 * light hub `src/site/light.ts`: exactly (0, 1) while the phone is held normally, so the worlds stay pristine).
 * Fluid / cloth / jelly heal back onto the loop after 3 s idle.
 * - 01 SPLASH: the departures word; a swipe knocks its dots loose as particles, they settle, then migrate
 *   (Hilbert-ranked, `src/engine/migrate`) back into the word, or into the next word after a full splash.
 *   The board's one red: dots in flight right now (live), cooling to grey as they slow.
 * - 02 INK: stable fluids; ink drops sink and bloom into vortex mushrooms, the pointer stirs (press = ink).
 * - 03 FLAG: a PBD banner hung from six rings, waving in a gusting wind, folds shaded by their normals; grab it.
 * - 04 JELLY: a shape-matched soft body with eyes; poke it, grab and stretch it.
 * - 05 PIT: dot sprites with a spatial hash; grab one and throw it. Pours in, plays, drains out each loop.
 * - 06 WIND TUNNEL (#530, `./physics-tunnel.ts`): smoke lines past a wing that stalls; drag to tilt it, tap to puff.
 * Interactive cards must keep their state where the input is: they refuse the sampling worker (one
 * console warning per card), so the app samples them on the main thread.
 * One module per card (`./physics-splash.ts`, `-ink`, `-flag`, `-jelly`, `-pit`, `-tunnel`); the wiring they share
 * (touch, tilt, input, site layers, the hint) is in `./physics-kit.ts`.
 */
import type { World } from '../../engine/physics'
import type { WidgetPreset } from '../types'
import { numberBoard } from '../numbered'
import { lightSource } from '../../site/light'
import { physicsTunnel } from './physics-tunnel'
import { FLYING, FREE, G_WORD, HOME, PTR, S_MODE, physicsSplash, sp, splashWorld } from './physics-splash'
import { fluid, inkWorld, physicsInk } from './physics-ink'
import { C_GRAB, cloth, flagWorld, physicsFlag } from './physics-flag'
import { J_GRAB, jellyWorld, physicsJelly, soft } from './physics-jelly'
import { P_DT, P_GRAB, physicsPit, pit, pitWorld } from './physics-pit'

/** The board's live data: the light hub (listed in the manifest and the eager registry). */
export const physicsSources = [lightSource]
export { physicsFlag, physicsInk, physicsJelly, physicsPit, physicsSplash }

/** The board's worlds (tests reset them; see scripts/physics.ts). */
export const physicsWorlds: World[] = [splashWorld, inkWorld, flagWorld, jellyWorld, pitWorld]
export const physicsBoard: WidgetPreset[] = numberBoard([physicsSplash, physicsInk, physicsFlag, physicsJelly, physicsPit, physicsTunnel])
/** Read-outs for tests (scripts/physics.ts): splash dot modes, a pit ball, the grabs, total ink. */
export const physicsProbe = {
  splash(s: Float32Array) {
    let home = 0, free = 0, flying = 0
    for (let i = 0; i < PTR; i++) { const m = s[S_MODE + i]; if (m === HOME) home++; else if (m === FREE) free++; else if (m === FLYING) flying++ }
    return { home, free, flying, word: s[G_WORD] }
  },
  ball: (s: Float32Array, i: number) => ({ x: s[pit.X + i], y: s[pit.Y + i], vx: (s[pit.X + i] - s[pit.PX + i]) / P_DT, vy: (s[pit.Y + i] - s[pit.PY + i]) / P_DT, grab: s[P_GRAB] }),
  flagGrab: (s: Float32Array) => s[C_GRAB],
  jellyGrab: (s: Float32Array) => s[J_GRAB],
  fluid, cloth, soft, pit, sp,
}
