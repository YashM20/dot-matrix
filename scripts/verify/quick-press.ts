/**
 * A quick press is never lost on a slow device (#892). Under reduced motion a card with a game (`playing`) is a still
 * until a press re-samples it; the still that lands then may start the game (DotCanvas). That used to need the still to
 * land within 250 ms of the press (`INPUT_CUT_MS`), so on a slow device the press did nothing. Now each press starts at
 * most one run, however late its still lands (`playFromPress`), and DotCanvas marks the press seen on every still and
 * every start or end of a run, so a game the visitor left never restarts by itself.
 * The browser side (a busy main thread on LIFT, quick keys and same-frame clicks on the calculator) is in
 * scripts/lift-browser.ts and scripts/input-browser.ts.
 * On its own: `pnpm exec tsx scripts/verify/quick-press.ts`.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { INPUT_CUT_MS, playFromPress } from '../../src/components/transients'
import { checker, type Assert } from '../lib/check'

const root = join(import.meta.dirname, '../..')
const src = (f: string) => readFileSync(join(root, f), 'utf8')

/** DotCanvas's bookkeeping over a run of stills: [time the still lands, last press, game under way?, on screen, hidden]. */
function run(mountPress: number, stills: [number, number, boolean, boolean?, boolean?][]): boolean[] {
  let seen = mountPress, running = false
  return stills.map(([, press, game, onScreen = true, hidden = false]) => {
    const start = playFromPress({ press, seen, playable: true, running, onScreen, hidden, playing: () => game })
    seen = press
    if (start) running = true
    return start
  })
}

export function quickPressChecks(assert: Assert): void {
  // a press at 2000 ms whose still lands 900 ms later (a slow device): the game starts
  const [mount, late] = run(100, [[1000, 100, true], [2900, 2000, true]])
  assert('#892 a still that lands 900 ms after its press starts the game', late && 2900 - 2000 > INPUT_CUT_MS)
  assert('#892 a held key from an earlier page starts no game left from an earlier visit', !mount)
  // the run stops (the card left the screen) with the game still under way: the press that started it is seen, so the
  // still when the card comes back starts nothing
  const back = playFromPress({ press: 2000, seen: 2000, playable: true, running: false, onScreen: true, hidden: false, playing: () => true })
  assert('#892 the card back on screen does not restart a game the visitor left', !back)
  // a press while the page is hidden: no start then, and none when the page shows again
  const hidden = run(100, [[3000, 2500, true, true, true], [9000, 2500, true]])
  assert('#892 a hidden page starts no game, and showing it again starts none', !hidden[0] && !hidden[1])
  assert('#892 a press off screen starts no game', !run(100, [[3000, 2500, true, false]])[0])
  assert('#892 a press when no game is under way starts none', !run(100, [[3000, 2500, false]])[0])
  assert('#892 one press starts one run: a second still of the same press starts nothing', run(100, [[3000, 2500, true], [3100, 2500, true]]).join() === 'true,false')
  // the wiring: the press is timed at the key, and DotCanvas has no time window left for a game's start
  const canvas = src('src/components/DotCanvas.tsx'), keys = src('src/components/widget/heldKeys.ts')
  assert('#892 DotCanvas starts a game from the press (playFromPress), not from a time window', canvas.includes('playFromPress(') && !canvas.includes('INPUT_CUT_MS'))
  assert('#892 a card page times a held key at the key event (noteHeldKey in its keydown)', /const onDown[\s\S]*?noteHeldKey\(\)[\s\S]*?publish\(\)/.test(keys))
  assert('#892 DotCanvas reads the press a still answers as it commits (a layout effect): a key landing before that still\'s passive effect is left to its own still',
    /useLayoutEffect\(\(\) => \{ pressAtStill\.current = pressTime\(/.test(canvas) && canvas.includes('const press = pressAtStill.current'))
  const input = src('src/hooks/useControlInput.ts')
  assert('#892 a button\'s release commits its press first (commitPress before the release value)', /if \(up\) commitPress\(\)[\s\S]*?set\(cancel \? d\.before : up\)/.test(input))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/quick-press.ts')) {
  const { assert, done } = checker('quick press')
  quickPressChecks(assert)
  done('quick press checks passed')
}
