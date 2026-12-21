/**
 * Groups in one process (#857): `pnpm verify` runs several groups in each worker, so a group that leaves card state
 * behind changes what the next one sees. Three did:
 *  - `glyphs` drew every card with each control pressed as live frames: LOCK-ON started a game and kept it, so
 *    `card-meta` sampled a game in play and `game-worker` saw the main thread draw something the worker did not;
 *  - with REPLAY held, a pure frame wrote the MOTION cards' replay start (`loopAge`), so the voice card's loop moved;
 *  - `arcade` played HOPLINE to its end, and the best it kept in memory (Node has no localStorage) held the card on
 *    the main thread in `game-worker`.
 * This runs the two triggers, then the groups that saw it, all here. The triggers' own checks are not counted (their
 * groups count them) and neither are the wall-clock ones (this group has no `timing` mark).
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
}

if (/verify[\\/]group-order\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('group order')
  await groupOrderChecks(assert)
  done('group order checks passed')
}
