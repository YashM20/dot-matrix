/**
 * Groups in one process (#857): `pnpm verify` runs several groups in each worker, so a group that leaves card state
 * behind changes what the next one sees. These did:
 *  - `glyphs` drew every card with each control pressed as live frames: LOCK-ON started a game and kept it, so
 *    `card-meta` sampled a game in play and `game-worker` saw the main thread draw something the worker did not;
 *  - with REPLAY held, a pure frame wrote the MOTION cards' replay start (`loopAge`), so the voice card's loop moved;
 *  - `arcade` played HOPLINE to its end, and the best it kept in memory (Node has no localStorage) held the card on
 *    the main thread in `game-worker`;
 *  - `editor-e5`'s scorecard samples ripple under the page's user-program guard (50 ms a frame): one frame over budget
 *    on a loaded machine left ripple paused, and `editor-imports` never released a ripple link. Here a clock that
 *    jumps 100 ms a read makes every frame go over, then the link checks run;
 *  - earlier groups draw mat-kintsugi under many lights (`dirty-region` turns `lightAz`), and `workshop-first-draw`
 *    then found it cold after its warm-up: the card's caches are LRUs, a warm-up counted an entry there as done
 *    without making it recent, and its own bakes pushed that entry out. Here each round lights the plate under one
 *    more light, then warms the card.
 * This runs `glyphs` and `arcade`, then the groups that saw them, then the last two as small replays. The triggers'
 * own checks are not counted (their groups count them) and neither are the wall-clock ones (no `timing` mark here).
 *   tsx scripts/verify/group-order.ts
 */
import { isTiming, type Assert } from '../lib/check'

export async function groupOrderChecks(assert: Assert) {
  const quiet: Assert = () => {}
  ;(await import('./glyphs')).glyphChecks(quiet)
  ;(await import('../arcade')).arcadeChecks(quiet)
  const after = (group: string): Assert => (name, cond, detail) => { if (!isTiming(name)) assert(`after glyphs and arcade (#857), ${group}: ${name}`, cond, detail) }
  ;(await import('./card-meta')).cardMetaChecks(after('card-meta'))
  await (await import('./game-worker')).gameWorkerChecks(after('game-worker'))
  ;(await import('../transport')).transportChecks(after('transport'))
  await scoreThenLink(assert)
  await kintsugiAfterLights(assert)
}

/** `editor-e5`'s scorecard over budget, then `editor-imports`' link hold (#857). */
async function scoreThenLink(assert: Assert) {
  const { userPrograms } = await import('../../src/components/dwitter/program')
  const quiet: Assert = () => {}, now = performance.now
  let paused = 0, skew = 0
  const stop = userPrograms.watch((_, s) => { if (s === 'paused') paused++ })
  performance.now = () => now.call(performance) + (skew += 100)
  try { (await import('../editor/e5')).editorScoreChecks(quiet) } finally { performance.now = now }
  await new Promise(r => setTimeout(r, 0))
  stop()
  assert('after a scorecard over the frame budget (#857): the scoring paused ripple, so this run tests the leak', paused > 0, `${paused} pauses`)
  await (await import('../editor-imports')).linkHoldChecks((name, cond, detail) => assert(`after a scorecard over the frame budget (#857), ${name}`, cond, detail))
}

/** mat-kintsugi warmed after its lit plates were pushed back one light at a time (#857): every round ends warm. */
async function kintsugiAfterLights(assert: Assert) {
  const { freezeWallClock } = await import('../lib/freeze')
  const Real = Date
  freezeWallClock() // the sun follows the wall clock: one light for the whole run
  try {
    // a copy of its own: its caches start empty wherever this group runs
    const mod = await import('../../src/widgets/boards/workshop-kintsugi.ts?order=1' as string) as typeof import('../../src/widgets/boards/workshop-kintsugi')
    const p = mod.matKintsugi, K = mod.kintsugiHooks, { b } = K.pristineAt(0), unstruck = K.beatAt(b, -1)
    const warm = () => {
      const run = p.prepare?.({ ...p.defaults }, false) as { step: () => boolean } | undefined
      for (let n = 0; run?.step() && n < 2000; n++);
      return p.prepare?.({ ...p.defaults }, false) === undefined
    }
    const rounds: string[] = []
    for (let j = 0; j < 14; j++) {
      rounds.push(warm() ? '.' : 'x')
      K.shadeBreak(b, unstruck, 0, [Math.cos(j), Math.sin(j), .7]) // the plate before this break, under one more light
    }
    assert('after mat-kintsugi is lit under 14 more lights (#857): its warm-up leaves it warm every round', !rounds.includes('x'), rounds.join(''))
  } finally { globalThis.Date = Real }
}

if (/verify[\\/]group-order\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('group order')
  await groupOrderChecks(assert)
  done('group order checks passed')
}
