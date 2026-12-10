/**
 * Ambient mode and today's card (#667) for `pnpm verify`:
 *  - src/widgets/ambient.ts matches the boards, and every card on it is in the catalog and can be left on
 *    (scripts/widgets/ambient.ts has the rules); a camera card, a game, a still card and a live-data card never are;
 *  - the pick: the same local date gives the same card all day and on every run, the next date moves on, every
 *    eligible card comes up once a round, and no card shows two days running;
 *  - the size: a whole-number multiple of the card's pitch that fits, else the largest whole-pixel pitch;
 *  - the address: `?ambient` bare for today's, `?ambient=<slug>` for a card, the other params kept;
 *  - first load: the flag is off by default, App's gate reads the address only (no catalog, no list, no pick), and
 *    the view is a lazy chunk.
 * The browser half (entering and leaving on desktop and phone) is scripts/ambient-browser.ts.
 * Run alone: `npx tsx scripts/verify/ambient.ts`.
 */
import { readFileSync } from 'node:fs'
import { ambientCards } from '../../src/widgets/ambient'
import { catalog } from '../../src/widgets/catalog'
import { boards } from '../../src/widgets'
import { cardOfDay, dailyCard, dayNumber, msToMidnight } from '../../src/site/daily'
import { ambientAddress, ambientPitch } from '../../src/site/ambient-open'
import { FLAGS, flag } from '../../src/site/flags'
import { ambientBlock, ambientFresh, ambientSlugs } from '../widgets/ambient'
import { checker, type Assert } from '../lib/check'

export function ambientChecks(assert: Assert) {
  // the list
  const fresh = ambientFresh()
  assert('ambient: src/widgets/ambient.ts matches the boards', fresh, fresh ? undefined : 'run npx tsx scripts/widgets/ambient.ts --write')
  const slugs = new Set(catalog.map(r => r[0])), ghosts = ambientCards.filter(s => !slugs.has(s))
  assert('ambient: every listed card is in the catalog', ambientCards.length > 50 && !ghosts.length, `${ambientCards.length} cards; ${ghosts.join(', ')}`)
  assert('ambient: no card is listed twice', new Set(ambientCards).size === ambientCards.length)
  const listed = new Set(ambientCards), every = boards.flatMap(b => b.items.map(p => ({ b, p })))
  // a card on several boards is judged on its first, as the generator does
  const first = new Map<string, typeof every[number]>()
  for (const e of every) if (!first.has(e.p.id)) first.set(e.p.id, e)
  const wrong = ambientCards.filter(s => { const e = first.get(s); return !e || !!ambientBlock(e.p, e.b.id, e.b.sources) })
  assert('ambient: every listed card can be left on (animated or a clock, no input, camera or network data)', !wrong.length, wrong.join(', '))
  const kinds = (test: (b: typeof boards[number], p: typeof every[number]['p']) => boolean) => every.filter(({ b, p }) => test(b, p)).map(({ p }) => p.id)
  const leaked = [
    ...kinds((_, p) => p.media === 'camera'), ...kinds((_, p) => !!p.keys || !!p.playing),
    ...kinds((_, p) => !p.animated && !p.clock), ...kinds((b, p) => !!p.liveData || b.id === 'live' || b.id === 'world'),
  ].filter(id => listed.has(id))
  assert('ambient: no camera card, game, still card or live-data card is listed', !leaked.length, leaked.join(', '))
  assert('ambient: the generator and the file agree on the count', ambientSlugs().length === ambientCards.length)

  // the pick
  const n = ambientCards.length
  const morning = new Date(2026, 11, 10, 0, 0, 1), night = new Date(2026, 11, 10, 23, 59, 59), next = new Date(2026, 11, 11, 0, 0, 1)
  assert('ambient: the same local date gives the same card all day', dailyCard(ambientCards, morning) === dailyCard(ambientCards, night) && dayNumber(morning) === dayNumber(night))
  assert('ambient: the next date is the next day', dayNumber(next) === dayNumber(morning) + 1)
  assert('ambient: 2026-12-10 is day 20797 (a local date, not a UTC instant)', dayNumber(morning) === 20797 && dayNumber(new Date(1970, 0, 1, 12)) === 0)
  // pinned, so a change to the shuffle (which moves everyone's card) is a decision, not an accident
  const pinned = [20797, 20798, 30000].map(d => cardOfDay(['a', 'b', 'c', 'd', 'e', 'f', 'g'], d)).join('')
  assert('ambient: the pick is pinned (days 20797, 20798, 30000 of a 7-card list)', pinned === 'abb', pinned)
  const r = Math.floor(20797 / n) + 1, round = Array.from({ length: n }, (_, i) => cardOfDay(ambientCards, r * n + i))
  assert('ambient: every eligible card comes up once a round', new Set(round).size === n, `${new Set(round).size} of ${n}`)
  let repeats = 0, missing = 0
  const seen = new Set<string>()
  for (let d = 20000; d < 20000 + 3650; d++) {
    const c = cardOfDay(ambientCards, d)!
    if (c === cardOfDay(ambientCards, d + 1)) repeats++
    seen.add(c)
  }
  missing = n - seen.size
  assert('ambient: no card shows two days running (ten years of days)', !repeats, `${repeats} repeats`)
  assert('ambient: every eligible card comes up within ten years', !missing, `${missing} never came up`)
  assert('ambient: an empty list picks nothing, one card always itself', cardOfDay([], 5) === undefined && cardOfDay(['x'], 12345) === 'x')
  const ms = msToMidnight(new Date(2026, 11, 10, 23, 59, 30))
  assert('ambient: the card moves on at local midnight', ms > 0 && ms <= 31_000 && msToMidnight(new Date(2026, 11, 10, 12)) <= 12 * 3_600_000 + 3_600_000)

  // the size
  assert('ambient: the pitch is a whole multiple of the card\'s that fits', ambientPitch(8, 40, 20, 1920, 1080) === 48 && ambientPitch(4, 50, 50, 1000, 1000) === 20)
  assert('ambient: a card too big for the screen takes the largest whole-pixel pitch', ambientPitch(8, 60, 60, 390, 844) === 6 && ambientPitch(10, 900, 10, 300, 300) === 1)
  assert('ambient: a fractional card pitch still gives a whole one (4.5 × 2 on a big screen, else the largest whole pitch)', ambientPitch(4.5, 144, 144, 2560, 1440) === 9 && ambientPitch(4.5, 144, 144, 1280, 657) === 4 && ambientPitch(4.5, 72, 72, 390, 844) === 5)
  const fits = [[8, 33, 21, 1366, 768], [6, 64, 36, 2560, 1440], [12, 25, 25, 375, 667], [8, 50, 90, 412, 915]].every(([p, c, rw, w, h]) => {
    const q = ambientPitch(p, c, rw, w, h)
    return Number.isInteger(q) && c * q <= w && rw * q <= h && (q % p === 0 || q < p)
  })
  assert('ambient: every pitch is whole, fits the screen, and is a multiple of the card\'s when one fits', fits)

  // the address
  assert('ambient: today\'s card is a bare ?ambient, the other params stay', ambientAddress('', '?skin=vfd', '/light/') === '/light/?skin=vfd&ambient')
  assert('ambient: a card is ?ambient=<slug>; leaving drops the param', ambientAddress('koi', '?ambient', '/') === '/?ambient=koi' && ambientAddress(null, '?ambient=koi&skin=crt', '/') === '/?skin=crt' && ambientAddress(null, '?ambient', '/') === '/')

  // first load
  const def = FLAGS.find(f => f.id === 'ambient')
  assert('ambient: the flag is off by default, and off here', def?.default === false && !flag('ambient'))
  const imports = (f: string) => [...readFileSync(f, 'utf8').matchAll(/^import .* from '([^']+)'/gm)].map(m => m[1])
  const gate = [...imports('src/site/ambient.tsx'), ...imports('src/site/ambient-url.ts')]
  assert('ambient: the first-load gate imports only React, the load boundary, the flags and the address', gate.every(i => ['react', '../components/LoadBoundary', './ambient-url', './flags'].includes(i)), gate.join(', '))
  assert('ambient: the view is a lazy chunk', /lazy\(\(\) => import\('\.\.\/components\/ambient\/Ambient'\)/.test(readFileSync('src/site/ambient.tsx', 'utf8')))
  const app = readFileSync('src/App.tsx', 'utf8')
  assert('ambient: App imports the gate alone', /import \{ AmbientGate \} from '\.\/site\/ambient'/.test(app) && !/ambient-open|site\/daily|widgets\/ambient/.test(app))
}

if (/verify[\\/]ambient\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('ambient')
  ambientChecks(assert)
  done('ambient checks passed')
}
