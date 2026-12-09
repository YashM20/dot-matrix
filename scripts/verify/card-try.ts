/**
 * Card "Try" line checks for `pnpm verify` (#540 Phase B item 8): every card a visitor can play with (it has
 * `controls`, held `keys` or a `typing` field) has a hand-written line in `src/widgets/try.ts`, no line names a card
 * that is gone or one with nothing to do, each line is plain text of 12 to 45 words, and the card page's static block
 * (`scripts/site/seo-html.ts`) carries the line in its facts, as the page (`CardFacts`) shows it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-try.ts`.
 */
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { cardTry, tryLine } from '../../src/widgets/try'
import { esc, widgetBody } from '../site/seo-html'
import { widgetIndex } from '../widgets/meta'
import { words } from './board-intros'
import { checker, type Assert } from '../lib/check'

export const MIN_WORDS = 12, MAX_WORDS = 45

export function cardTryChecks(assert: Assert) {
  const cards = new Map(boards.flatMap(b => b.items).map(p => [p.id, p]))
  const playable = [...cards.values()].filter(p => p.controls?.length || p.keys || p.typing).map(p => p.id)
  const missing = playable.filter(id => !tryLine(id))
  assert(`try: every card you can play with has a Try line (${playable.length} cards: controls, held keys or a text field)`, !missing.length, missing.join(', '))
  const keys = Object.keys(cardTry), stray = keys.filter(k => !playable.includes(k))
  assert('try: no Try line for a card that is gone or has nothing to do', !stray.length, stray.join(', '))

  const counts = keys.map(k => [k, words(cardTry[k])] as const), ns = counts.map(([, n]) => n)
  const out = counts.filter(([, n]) => n < MIN_WORDS || n > MAX_WORDS)
  assert(`try: each line is ${MIN_WORDS} to ${MAX_WORDS} words`, !out.length, out.length ? out.map(([k, n]) => `${k} ${n}`).join(', ') : `${Math.min(...ns)} to ${Math.max(...ns)}`)
  const rough = keys.filter(k => /[<>\n]|https?:|\s{2}|^\s|\s$|[^.]$/.test(cardTry[k]))
  assert('try: plain text, one paragraph, ending with a full stop', !rough.length, rough.join(', '))
  const texts = keys.map(k => cardTry[k]), twice = keys.filter((_, i) => texts.indexOf(texts[i]) !== i)
  assert('try: no two cards share a line', !twice.length, twice.join(', '))

  // the static block's facts lead with the same line the card page shows
  const index = widgetIndex(), gaps = index.filter(w => { const t = tryLine(w.slug); return !!t && !widgetBody(w, index).includes(`<dt>Try</dt><dd>${esc(t)}</dd>`) }).map(w => w.slug)
  const extra = index.filter(w => !tryLine(w.slug) && widgetBody(w, index).includes('<dt>Try</dt>')).map(w => w.slug)
  assert('try: the static block of every card with a Try line carries it in its facts, and no other card gets one', !gaps.length && !extra.length, [...gaps, ...extra].slice(0, 6).join(', '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardTryChecks(assert)
  done('card Try line checks passed')
}
