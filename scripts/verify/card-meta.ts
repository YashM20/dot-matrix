/**
 * Card page facts from the build for `pnpm verify` (#651): postbuild writes each card's sampled facts (dots lit, layers,
 * renderer, the words drawn on it) into its prebuilt page, and the card page reads them back instead of drawing and
 * sampling the card a second time on the main thread. Checks that the page's metadata comes out the same either way for
 * every card, that every card whose facts follow the time of day is marked so (its page samples again once the facts
 * table is on screen), that the head tag round-trips through HTML escaping, that a damaged value is refused, and that
 * the card page is wired to it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-meta.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { dot480 } from '../../src/engine/theme/tokens'
import { deriveWidgetMeta, parseSampledFacts, sampleWidget } from '../../src/widgets/meta'
import { cardFact } from '../../src/widgets/facts'
import { widgetPageMeta } from '../../src/site/widget-meta'
import { atClock, OTHER_CLOCK, pageFacts, sampledOf, widgetIndex } from '../widgets/meta'
import { FACTS_FILE, factsSource } from '../widgets/facts'
import { widgetHead } from '../site/postbuild'
import { atPinnedClock } from '../lib/freeze'
import { checker, type Assert } from '../lib/check'
import { cssSource } from './css-source'

/** One more time for the check, unlike postbuild's: another year, before dawn. */
const CHECK_CLOCK = [2027, 2, 3, 4, 5] as const

/** An attribute value as the browser hands it to `dataset` (the entities postbuild's `esc` writes). */
const unescape = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export function cardMetaChecks(assert: Assert) {
  const index = widgetIndex(), facts = pageFacts(index), presets = new Map(boards.flatMap(b => b.items).map(p => [p.id, p]))

  // the page's metadata from the build's facts is the metadata it would have sampled itself (at the same clock)
  const differ = index.filter(w => {
    const p = presets.get(w.slug)!, f = { uid: w.uid, board: w.board, boards: w.boards, version: w.version, aliases: w.aliases }
    return JSON.stringify(atPinnedClock(() => deriveWidgetMeta(p, f, dot480, sampledOf(w)))) !== JSON.stringify(w)
  }).map(w => w.slug)
  assert('card meta: given the sampled facts, every card derives the same metadata without drawing', !differ.length, differ.slice(0, 6).join(', '))

  // the second clock is really another time: a clock card's words differ there
  const later = atClock(OTHER_CLOCK, () => [new Date().getUTCHours(), new Date().getHours(), Date.now()])
  assert('card meta: the second clock is the evening, with local time kept as UTC', later[0] === OTHER_CLOCK[3] && later[1] === OTHER_CLOCK[3] && later[2] === Date.UTC(...OTHER_CLOCK), later.join(' '))

  // every card carries its facts; those that follow the time are marked, and the rest draw the same at one more time
  const all = index.every(w => JSON.stringify(facts.get(w.slug)?.facts) === JSON.stringify(sampledOf(w)))
  assert('card meta: every card page carries its card\'s facts, as in the index', all)
  const steady = [...facts].filter(([, f]) => !f.follows), unmarked = index.filter(w => w.clock && !facts.get(w.slug)?.follows).map(w => w.slug)
  const drift = steady.filter(([slug, f]) => JSON.stringify(atClock(CHECK_CLOCK, () => sampleWidget(presets.get(slug)!, dot480))) !== JSON.stringify(f.facts)).map(([slug]) => slug)
  assert('card meta: every card whose facts follow the time is marked so, and every unmarked card draws the same facts at one more time', !unmarked.length && !drift.length,
    unmarked.length || drift.length ? [...unmarked, ...drift].slice(0, 6).join(', ') : `${index.length - steady.length} of ${index.length} cards follow the time`)
  assert('card meta: pond-koi\'s facts follow the time (its hour), timer\'s and gpu-starfield\'s don\'t (the pages #651 measures)',
    !!facts.get('pond-koi')?.follows && facts.get('timer')?.follows === false && facts.get('gpu-starfield')?.follows === false)

  // the caption under the card names the renderer from the first paint: a card whose facts follow the time keeps it
  const flips = [...facts].filter(([slug, f]) => f.follows && atClock(CHECK_CLOCK, () => sampleWidget(presets.get(slug)!, dot480)).renderer !== f.facts.renderer).map(([slug]) => slug)
  assert('card meta: a card whose facts follow the time keeps its renderer, so the caption under the card never changes', !flips.length, flips.join(', '))

  // the head tag: escaped into the attribute, read back as the page reads it
  const lost = index.filter(w => {
    const f = facts.get(w.slug)!, tag = widgetHead(w, widgetPageMeta(w), f)[0], attr = /data-facts="([^"]*)"/.exec(tag)?.[1]
    return JSON.stringify(parseSampledFacts(attr && unescape(attr))) !== JSON.stringify(f.facts) || / data-facts-follow[ />]/.test(tag) !== f.follows
      || /data-facts/.test(widgetHead(w, widgetPageMeta(w))[0])
  }).map(w => w.slug)
  assert('card meta: each page\'s data-facts reads back as its facts, data-facts-follow marks the ones that follow the time, and no facts means no attribute', !lost.length, lost.slice(0, 6).join(', '))

  const good = sampledOf(index[0]), bad = [undefined, '', '{', 'null', '[]', '1', JSON.stringify({ ...good, dots: -1 }), JSON.stringify({ ...good, dots: 1.5 }),
    JSON.stringify({ ...good, renderer: 'dom' }), JSON.stringify({ ...good, layers: [1] }), JSON.stringify({ ...good, ir: 'no' }), JSON.stringify({ ...good, keywords: undefined })]
  const taken = bad.filter(s => parseSampledFacts(s) !== undefined)
  assert('card meta: a missing, broken or wrongly shaped value is refused (the page samples instead)', !taken.length, taken.join(' | '))
  assert('card meta: a good value is taken as it is', JSON.stringify(parseSampledFacts(JSON.stringify(good))) === JSON.stringify(good))

  // #765: build-time facts table for in-app opens stays in step with pageFacts() for every card
  const staleFacts = readFileSync(FACTS_FILE, 'utf8') !== factsSource(facts)
  const badFact = index.filter(w => {
    const f = facts.get(w.slug)!, g = cardFact(w.slug)
    return !g || g.follows !== f.follows || g.facts.dots !== f.facts.dots || g.facts.layerCount !== f.facts.layerCount
      || g.facts.ir !== f.facts.ir || g.facts.renderer !== f.facts.renderer || JSON.stringify(g.facts.layers) !== JSON.stringify(f.facts.layers)
  }).map(w => w.slug)
  assert('card meta: src/widgets/facts.ts is up to date and matches every card\'s sampled facts (#765)', !staleFacts && !badFact.length,
    badFact.length ? badFact.slice(0, 6).join(', ') : staleFacts ? `run tsx scripts/widgets/facts.ts --write, or the goldens workflow` : `${index.length} cards`)

  // the page and its panel (the facts table, #794)
  const page = ['WidgetPage', 'CardRail'].map(f => readFileSync(`src/components/widget/${f}.tsx`, 'utf8')).join('\n')
  assert('card meta: the card page derives its metadata with the build\'s facts (or the generated table on in-app opens), and samples none before painting',
    /built = builtFacts\(w\.slug\) \?\? cardFact\(w\.slug\)\n\s*const meta = deriveWidgetMeta\(preset, \{[^}]*\}, dot480, built\?\.facts \?\? UNSAMPLED\)/.test(page) && /dataset\.slug === slug \? parseSampledFacts\(/.test(page))
  const again = /function useFollowedFacts[\s\S]*?\n\}/.exec(page)?.[0] ?? ''
  const idle = /export const whenIdle[\s\S]*?\n\}/.exec(readFileSync('src/components/widget/followFacts.ts', 'utf8'))?.[0] ?? ''
  // the sample itself goes to the worker or to idle slices (./follow-facts.ts, #794)
  assert('card meta: facts that follow the time, or an in-app open\'s, are sampled again once the facts table is on screen, after a frame, off the paint',
    /new IntersectionObserver\(/.test(again) && /requestAnimationFrame\(\(\) => \{ stop = followFacts\(/.test(again) && /deriveWidgetMeta\(preset, \{[^}]*\}, dot480, f\)\)/.test(again)
    && /requestIdleCallback\(fn, \{ timeout: \d+ \}\)/.test(idle) && /<dl className="wp-facts" ref=\{factsRef\}>/.test(page))
  // the caption keeps a renderer slot as wide as the longest name from the first paint, so filling it in moves nothing
  assert('card meta: the caption holds its renderer slot before the card is sampled (no rewrap when it fills in)',
    /<span className="wp-renderer">\{sampled\(meta\) \? meta\.renderer\.toUpperCase\(\) : '…'\}<\/span>/.test(page)
    && /\.wp-renderer \{\s*display: inline-block;\s*min-width: calc\(6ch \+ 6 \* var\(--track-snug\)\)\s*\}/.test(cssSource('src/components/widget/WidgetPage.css'))
    && Math.max(...['svg', 'canvas', 'webgl'].map(r => r.length)) === 6)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardMetaChecks(assert)
  done('card meta checks passed')
}
