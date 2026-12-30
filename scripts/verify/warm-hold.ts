/**
 * Live cards ease off while a board card warms up (#936, src/components/warmHold.ts): with no warm-up every frame draws;
 * while one runs a held card draws about `HOLD_FPS` frames a second, at every rate; the hold ends with the last warm-up,
 * or `HOLD_MS` after the first of a run of them, whichever comes first; an end called twice counts once; a card's first
 * frame since it subscribed always draws, so a card that just warmed up isn't held. Node only.
 *
 *   tsx scripts/verify/warm-hold.ts
 */
import { HOLD_FPS, HOLD_MS, holdTest, holding, skipFrame, warmBegin } from '../../src/components/warmHold'
import { checker, type Assert } from '../lib/check'

export function warmHoldChecks(assert: Assert) {
  let now = 0
  holdTest(() => now)
  /** Frames drawn in one second at `fps`. */
  const drawn = (fps: number) => { let n = 0; for (let f = 0; f < fps; f++) if (!skipFrame(f, fps)) n++; return n }
  const free = [12, 18, 24, 30].every(fps => drawn(fps) === fps)
  const end = warmBegin()
  const held = [12, 18, 24, 30].map(fps => drawn(fps))
  assert(`warm hold: every frame draws with no warm-up; during one a card draws about ${HOLD_FPS} a second`, free && held.every(n => n >= HOLD_FPS - 1 && n <= HOLD_FPS + 1), held.join(', '))
  // a card's first frame since it subscribed draws on any tick, held or not
  const firsts = [12, 18, 24, 30].every(fps => Array.from({ length: fps }, (_, f) => f).every(f => !skipFrame(f, fps, true)))
  assert('warm hold: a card that has drawn nothing since it subscribed draws its first frame on the next tick', firsts && skipFrame(1, 30))
  const end2 = warmBegin()
  end(); end()
  const stillHeld = holding()
  end2()
  const over = !holding()
  const a = warmBegin()
  now += HOLD_MS
  const capped = !holding()
  a()
  now += 10
  const b = warmBegin(), fresh = holding()
  b()
  assert(`warm hold: lasts while any warm-up runs (an end counts once), ends with the last, and never past ${HOLD_MS} ms`, stillHeld && over && capped && fresh)
  holdTest(() => performance.now())
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/warm-hold.ts')) {
  const { assert, done } = checker('warm hold')
  warmHoldChecks(assert)
  done('warm hold: all checks passed')
}
