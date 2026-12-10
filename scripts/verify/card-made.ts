/**
 * Card "How it’s made" line checks for `pnpm verify` (#540, round two): every line in `src/widgets/made.ts` names a
 * card that exists, is plain text of 20 to 50 words and is its own, and the card page's static block
 * (`scripts/site/seo-html.ts`) carries it in its facts right after the Try line, as the page (`CardFacts`) shows it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-made.ts`.
 */
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { cardMade, MADE, madeLine } from '../../src/widgets/made'
import { tryLine } from '../../src/widgets/try'
import { esc, widgetBody } from '../site/seo-html'
import { widgetIndex } from '../widgets/meta'
import { words } from './board-intros'
import { checker, type Assert } from '../lib/check'

export const MIN_WORDS = 20, MAX_WORDS = 50

export function cardMadeChecks(assert: Assert) {
  const cards = new Set(boards.flatMap(b => b.items).map(p => p.id))
  const keys = Object.keys(cardMade), stray = keys.filter(k => !cards.has(k))
  assert(`made: every How it’s made line names a card that exists (${keys.length} lines)`, !stray.length, stray.join(', '))

  const counts = keys.map(k => [k, words(cardMade[k])] as const), ns = counts.map(([, n]) => n)
  const out = counts.filter(([, n]) => n < MIN_WORDS || n > MAX_WORDS)
  assert(`made: each line is ${MIN_WORDS} to ${MAX_WORDS} words`, !out.length, out.length ? out.map(([k, n]) => `${k} ${n}`).join(', ') : `${Math.min(...ns)} to ${Math.max(...ns)}`)
  const rough = keys.filter(k => /[<>\n`'—]|https?:|\s{2}|^\s|\s$|[^.]$/.test(cardMade[k]))
  assert('made: plain text, one paragraph, curly apostrophes, no em dash, ending with a full stop', !rough.length, rough.join(', '))
  const texts = keys.map(k => cardMade[k]), twice = keys.filter((_, i) => texts.indexOf(texts[i]) !== i)
  const tries = keys.filter(k => tryLine(k) === cardMade[k])
  assert('made: no two cards share a line, and no line repeats the card’s Try line', !twice.length && !tries.length, [...twice, ...tries].join(', '))

  // the static block's facts carry the same line the card page shows, right after the Try line when there is one
  const index = widgetIndex(), row = (k: string, v: string) => `<dt>${k}</dt><dd>${esc(v)}</dd>`
  const gaps = index.filter(w => {
    const m = madeLine(w.slug), t = tryLine(w.slug), body = widgetBody(w, index)
    return !!m && !body.includes(t ? row('Try', t) + row(MADE, m) : `<dl>${row(MADE, m)}`)
  }).map(w => w.slug)
  const extra = index.filter(w => !madeLine(w.slug) && widgetBody(w, index).includes(`<dt>${MADE}</dt>`)).map(w => w.slug)
  assert('made: the static block of every card with a line carries it after the Try line, and no other card gets one', !gaps.length && !extra.length, [...gaps, ...extra].slice(0, 6).join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardMadeChecks(assert)
  done('card How it’s made line checks passed')
}
