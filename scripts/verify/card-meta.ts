/**
 * Card page facts from the build for `pnpm verify` (#617): postbuild writes each card's sampled facts (dots lit, layers,
 * renderer, the words drawn on it) into its prebuilt page, and the card page reads them back instead of drawing and
 * sampling the card a second time before its rail can paint. Checks that the page's metadata comes out the same either
 * way for every card, that every card whose facts follow the clock is marked so (its page samples again after the first
 * paint), that the head tag round-trips through HTML escaping, that a damaged value is refused, and that the card page
 * is wired to it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-meta.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { dot480 } from '../../src/engine/theme/tokens'
import { deriveWidgetMeta, parseSampledFacts, sampleWidget } from '../../src/widgets/meta'
import { widgetPageMeta } from '../../src/site/meta'
import { pageFacts, sampledOf, widgetIndex } from '../widgets/meta'
import { widgetHead } from '../site/postbuild'
import { atPinnedClock } from '../lib/freeze'
import { checker, type Assert } from '../lib/check'

/** One more time for the clock check, unlike postbuild's: another year, before dawn. */
const CHECK_CLOCK = [2027, 2, 3, 4, 5] as const

/** An attribute value as the browser hands it to `dataset` (the entities postbuild's `esc` writes). */
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function cardMetaChecks(assert: Assert) {
  const index = widgetIndex(), facts = pageFacts(index), presets = new Map(boards.flatMap(b => b.items).map(p => [p.id, p]))

  // the page's metadata from the build's facts is the metadata it would have sampled itself (at the same clock)
  const differ = index.filter(w => {
    const p = presets.get(w.slug)!, f = { uid: w.uid, board: w.board, boards: w.boards, version: w.version, aliases: w.aliases }
    return JSON.stringify(deriveWidgetMeta(p, f, dot480, sampledOf(w))) !== JSON.stringify(w)
  }).map(w => w.slug)
  assert('card meta: given the sampled facts, every card derives the same metadata without drawing', !differ.length, differ.slice(0, 6).join(', '))

  // every card carries its facts; those that follow the clock are marked, and the rest draw the same at one more time
  const all = index.every(w => facts.get(w.slug)?.facts && JSON.stringify(facts.get(w.slug)!.facts) === JSON.stringify(sampledOf(w)))
  assert('card meta: every card page carries its card\'s facts, as in the index', all)
  const steady = [...facts].filter(([, f]) => !f.follows), unmarked = index.filter(w => w.clock && !facts.get(w.slug)?.follows).map(w => w.slug)
  const drift = steady.filter(([slug, f]) => JSON.stringify(atPinnedClock(() => sampleWidget(presets.get(slug)!, dot480), CHECK_CLOCK)) !== JSON.stringify(f.facts)).map(([slug]) => slug)
  assert('card meta: every card whose facts follow the clock is marked so, and every unmarked card draws the same facts at one more time', !unmarked.length && !drift.length,
    unmarked.length || drift.length ? [...unmarked, ...drift].slice(0, 6).join(', ') : `${index.length - steady.length} of ${index.length} cards follow the clock`)
  assert('card meta: pond-koi\'s facts follow the clock (its hour), timer\'s don\'t (the pages #617 measures)', !!facts.get('pond-koi')?.follows && facts.get('timer')?.follows === false)

  // the head tag: escaped into the attribute, read back as the page reads it
  const lost = index.filter(w => {
    const f = facts.get(w.slug)!, tag = widgetHead(w, widgetPageMeta(w), f)[0], attr = /data-facts="([^"]*)"/.exec(tag)?.[1]
    return JSON.stringify(parseSampledFacts(attr && unescape(attr))) !== JSON.stringify(f.facts) || / data-facts-follow[ />]/.test(tag) !== f.follows
      || /data-facts/.test(widgetHead(w, widgetPageMeta(w))[0])
  }).map(w => w.slug)
  assert('card meta: each page\'s data-facts reads back as its facts, data-facts-follow marks the ones that follow the clock, and no facts means no attribute', !lost.length, lost.slice(0, 6).join(', '))

  const good = sampledOf(index[0]), bad = [undefined, '', '{', 'null', '[]', JSON.stringify({ ...good, dots: -1 }), JSON.stringify({ ...good, dots: 1.5 }),
    JSON.stringify({ ...good, renderer: 'dom' }), JSON.stringify({ ...good, layers: [1] }), JSON.stringify({ ...good, ir: 'no' }), JSON.stringify({ ...good, keywords: undefined })]
  const taken = bad.filter(s => parseSampledFacts(s) !== undefined)
  assert('card meta: a missing, broken or wrongly shaped value is refused (the page samples instead)', !taken.length, taken.join(' | '))
  assert('card meta: a good value is taken as it is', JSON.stringify(parseSampledFacts(JSON.stringify(good))) === JSON.stringify(good))

  const page = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8')
  assert('card meta: the card page derives its metadata with the build\'s facts for its own card only',
    /built = builtFacts\(w\.slug\), meta = deriveWidgetMeta\(preset, \{[^}]*\}, dot480, built\?\.facts\)/.test(page) && /dataset\.slug === slug \? parseSampledFacts\(/.test(page))
  const again = /const follow = [\s\S]*?\n {2}\}, \[follow\]\)/.exec(page)?.[0] ?? ''
  assert('card meta: facts that follow the clock are sampled again after the first paint (a frame, then a task)',
    /requestAnimationFrame\(\(\) => setTimeout\(/.test(again) && /deriveWidgetMeta\(follow\.preset, \{[^}]*\}, dot480\)/.test(again) && /follows: false/.test(again))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardMetaChecks(assert)
  done('card meta checks passed')
}
