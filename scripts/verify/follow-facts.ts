/**
 * A time-of-day card's facts on its page (#794, src/components/widget/followFacts.ts): the page samples the card again
 * at the visitor's time, and on main that was one idle task of 62 to 66 ms at 4x CPU after a desktop open of pond-koi.
 * Checks, without a browser:
 * - the worker's facts (`factsFor`, one draw and one sample into a buffer) are `sampleWidget`'s, card for card, for every
 *   card whose facts follow the time of day;
 * - the main thread's slices give the same facts: the draw in a slice of its own, then bands of at most `FACT_ROWS`
 *   rows (`sampleLayersSteps`), one band a slice when idle time is short, and never more than `SLICE_MS` of bands
 *   however long the idle period (filling it was a 45 ms task for pond-koi at 4x CPU);
 * - the page asks for them through `followFacts` (no full sample in one task), which keeps a card that holds its live
 *   state on the main thread off the worker, and the worker answers a `facts` request with a strict draw.
 * On its own: `node_modules/.bin/tsx scripts/verify/follow-facts.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { dot480 } from '../../src/engine/theme/tokens'
import { factsOf, sampleWidget } from '../../src/widgets/meta'
import { cardFact } from '../../src/widgets/facts'
import { factsFor, type DrawnFacts } from '../../src/widgets/drawnFacts'
import { FACT_ROWS, SLICE_MS, slicedFacts } from '../../src/components/widget/followFacts'
import { atPinnedClock } from '../lib/freeze'
import { checker, type Assert } from '../lib/check'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

export function followFactsChecks(assert: Assert) {
  const cards = boards.flatMap(b => b.items).filter((p, i, a) => a.findIndex(q => q.id === p.id) === i && cardFact(p.id)?.follows)
  assert('follow facts: the time-of-day cards are there to check', cards.length >= 20, `${cards.length} cards`)

  const workerDiffers: string[] = [], slicedDiffers: string[] = [], bigSlices: string[] = []
  atPinnedClock(() => {
    for (const p of cards) {
      const want = JSON.stringify(sampleWidget(p, dot480))
      if (JSON.stringify(factsOf(p, factsFor(p, dot480))) !== want) workerDiffers.push(p.id)
      // the slices, run one by one with no idle time left (one band a slice), as a busy page would
      const queue: (() => void)[] = []
      let got: DrawnFacts | undefined, slices = 0
      slicedFacts(p, dot480, d => { got = d }, fn => { queue.push(() => fn()); return () => {} })
      while (queue.length) { slices++; queue.shift()!() }
      if (!got || JSON.stringify(factsOf(p, got)) !== want) slicedDiffers.push(p.id)
      // the draw has a slice of its own: the sample starts in the next one
      if (got && got.layerCount && slices < 2) bigSlices.push(`${p.id} in ${slices} slice`)
    }
  })
  assert('follow facts: the worker\'s one-go facts are sampleWidget\'s for every time-of-day card', !workerDiffers.length, workerDiffers.slice(0, 6).join(', '))
  assert('follow facts: the main thread\'s idle slices give the same facts', !slicedDiffers.length, slicedDiffers.slice(0, 6).join(', '))
  const follow0 = read('src/components/widget/followFacts.ts')
  assert(`follow facts: a slice samples bands of at most ${FACT_ROWS} rows for at most ${SLICE_MS} ms (not the whole idle period), the draw in a slice of its own`,
    FACT_ROWS <= 16 && !bigSlices.length && /do more = step\(FACT_ROWS\)\s*while \(more && \(deadline\?\.timeRemaining\(\) \?\? 0\) > SPARE_MS && performance\.now\(\) < end\)/.test(follow0) && SLICE_MS <= 8, bigSlices.slice(0, 4).join('; '))

  const page = read('src/components/widget/WidgetPage.tsx'), follow = follow0, worker = read('src/workers/sampleWorker.ts')
  const hook = /function useFollowedFacts[\s\S]*?\n\}/.exec(page)?.[0] ?? ''
  assert('follow facts: the page samples them through followFacts, never in one main-thread task',
    /stop = followFacts\(preset, dot480, f => setFresh\(deriveWidgetMeta\(preset, \{[^}]*\}, dot480, f\)\)\)/.test(hook) && !/deriveWidgetMeta\([^()]*dot480\)/.test(page) && !/sampleWidget\(/.test(page + follow))
  assert('follow facts: the worker gets a card only when one already runs and the card may draw there; an error falls back to the slices',
    /workerRunning\(\) && !p\.mainThread \? workerCard\(/.test(follow) && /reply\.kind === 'facts'\) done\(factsOf\(p, reply\.facts\)\)\s*else local\(\)/.test(follow))
  assert('follow facts: the worker answers a facts request with a strict draw (a main-thread card errors, never "0 dots")',
    /req\.kind === 'facts'\) \{ void facts\(req\)/.test(worker) && /factsFor\(p, sameTheme\(req\.theme\), true\)/.test(worker))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  followFactsChecks(assert)
  done('follow facts checks passed')
}
