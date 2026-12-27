/**
 * A card with state of its own gets no still back by its key (#892, src/hooks/useDotField.ts). Under reduced motion LIFT
 * is a still; a digit key on its page goes down (data k9 = 1, the card makes your call) and back up (k9 = 0), so the
 * data ends as it was before the press while the card's state has changed. The host kept stills by a key of their
 * inputs, so when the key went up before the press's frame was drawn it showed the first still again, and the car
 * never moved (the lift probe, 14 of 20 runs on a busy runner). Now each new input of such a card is a new generation
 * (`nextStillGen`), and so is coming back from live frames; any other card keeps its keys.
 * On its own: `pnpm exec tsx scripts/verify/stateful-still.ts`.
 */
import { createHash } from 'node:crypto'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import { withChrome, type WidgetContext } from '../../src/widgets/types'
import { lift, resetLift } from '../../src/widgets/boards/departures-lift'
import { nextStillGen, stillGenKey, type StillGen } from '../../src/components/staticFrame'
import { staticFrameKey } from '../../src/hooks/useDotField'
import { checker, type Assert } from '../lib/check'

const p = lift, g = { cols: p.grid.cols, rows: p.grid.rows, pitch: p.grid.pitch }, ixKey = JSON.stringify({ reducedMotion: true })
/** The reduced-motion still DotCanvas samples for `data`, hashed. */
const still = (data: Record<string, number>) => {
  const ctx: WidgetContext = { t: 0, grid: p.grid, reducedMotion: true, data: { ...p.defaults, ...data } }
  const d = sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480)
  return createHash('sha1').update(d.map(x => `${x.x},${x.y},${x.r},${x.opacity},${x.color}`).join(';')).digest('hex')
}
/** The keys useDotField gives a card's stills over a run of inputs (sample on, data), as it walks its generations. */
function keys(steps: [boolean, Record<string, number>][], stateful: boolean): string[] {
  let gen: StillGen | undefined
  return steps.map(([on, data]) => {
    const dataKey = JSON.stringify({ ...p.defaults, ...data }), k = stillGenKey(on, dataKey, ixKey)
    gen = gen ? nextStillGen(gen, k, stateful) : { key: k, n: 0 }
    return on ? staticFrameKey(withChrome(p), dot480, g, p.style, 0, dataKey, ixKey, gen.n) : ''
  })
}

export function statefulStillChecks(assert: Assert): void {
  resetLift()
  const before = still({}), down = still({ k9: 1 }), after = still({ k9: 0 })
  resetLift()
  assert('#892 a digit key changes LIFT\'s still, and its data is back where it was once the key is up', before !== down && after !== before && after === down)
  // the first still, the key down, the key up; then the run (live frames, no sample) and the still after it
  const tap: [boolean, Record<string, number>][] = [[true, {}], [true, { k9: 1 }], [true, { k9: 0 }], [false, { k9: 0 }], [true, { k9: 0 }]]
  const [k0, , kUp, , kRun] = keys(tap, true)
  assert('#892 the still after the key is up is kept apart from the still before the press', kUp !== k0)
  assert('#892 the still after a run of live frames is kept apart from the still before the run', kRun !== kUp && kRun !== k0)
  const [c0, , cUp, , cRun] = keys(tap, false)
  assert('a card with no state of its own keeps its keys (its first still comes back by key)', c0 === cUp && cUp === cRun && !c0.includes('|g'))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/stateful-still.ts')) {
  const { assert, done } = checker('stateful still')
  statefulStillChecks(assert)
  done('stateful still checks passed')
}
