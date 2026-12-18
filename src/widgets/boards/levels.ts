/**
 * Board — Levels: the P3 flagship. Nine dot-native worlds from one arcade game, HIVE, descended
 * from `level-03` (audio board): title, the levels (corridor, vault, surface, warren, void, queen),
 * game over and the high-score table. One fiction, one score running through it (01250 → 08420).
 * Depth is tone and size falling with distance (fog), light is a few point / window lights with
 * Lambert on flat planes, parallax layers step in whole cells at their own pitch. Every card has at
 * most one red element, the thing the moment is about (eyes, gem, runner, player, hive, eye,
 * countdown, cursor, your entry). Everything is a pure function of `t`.
 * The ray-plane hall caster lives in the engine (`src/engine/scene`, shared with the playable game in
 * `src/game/`); the isometric box tracer is local.
 * One module per world: `./levels-corridor.ts`, `./levels-vault.ts`, `./levels-surface.ts`, `./levels-warren.ts`,
 * `./levels-space.ts` (void and queen) and `./levels-screens.ts` (title, game over, high scores); their cell helpers
 * are in `./levels-shared.ts`. The playable game reads the sky, the runner and the queen through this file.
 */
import { lvCrest } from './levels-crest'
import { lvLock } from './levels-hud'
import { lift } from './levels-kit'
import { lvLander } from './levels-lander'
import { lvStack } from './levels-stack'
import { lvCorridor } from './levels-corridor'
import { lvVault } from './levels-vault'
import { lvSurface } from './levels-surface'
import { lvWarren } from './levels-warren'
import { lvQueen, lvVoid } from './levels-space'
import { lvOver, lvScores, lvTitle } from './levels-screens'

export { lift }
export { lvCorridor, lvOver, lvQueen, lvScores, lvSurface, lvTitle, lvVault, lvVoid, lvWarren }
export { MOON, RUN_A, RUN_B, SKY_STARS, ridge, surfaceSky } from './levels-surface'
export { EYE, QK, QUEEN, QW } from './levels-space'
export { CURSOR, ROW_TONE, TABLE } from './levels-screens'

// CREST (#311), LOCK-ON (#462), STACK and LANDER (#653) are games of their own, playable on their cards: after HIVE's screens
export const levelsBoard = [lvTitle, lvCorridor, lvVault, lvSurface, lvWarren, lvVoid, lvQueen, lvOver, lvScores, lvCrest, lvLock, lvStack, lvLander]
