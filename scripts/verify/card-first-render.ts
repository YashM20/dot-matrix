/**
 * The card page's first render on a cold load (#794, src/components/widget/CardRail.tsx): the commit that draws the
 * card leaves the side panel out, and the panel follows in a transition. That render was one task of 33 to 50 ms on
 * CI's runners (about 190 ms at 4x CPU) with the panel in it. Checks, without a browser:
 *
 * - the page starts without its panel only on a cold load while the static copy shows (the built page's own card, the
 *   first time it draws, on a phone) and mounts it with `startTransition` from an effect, so an in-app open draws both
 *   at once and never blinks, and a desktop, whose largest paint is the panel's own text, keeps it in the first commit;
 * - the column the panel will take is held by a placeholder that is not `.wp-rail` (the static copy hides once
 *   `.wp-rail` is in the root, scripts/site/rail-html.ts) and is busy, so screenshots wait for the panel;
 * - the copy's frame and caption step aside once the page's own stage is in, so a phone sees the card from that commit;
 * - the panel removes the copy and settles the page (#617) when it draws, and a time-of-day card samples its facts again
 *   only once the facts table is there.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-first-render.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { RAIL, RAIL_CSS } from '../site/rail-html'
import { checker, type Assert } from '../lib/check'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

export function cardFirstRenderChecks(assert: Assert) {
  const page = read('src/components/widget/WidgetPage.tsx'), rail = read('src/components/widget/CardRail.tsx')
  const loaded = /function Loaded\([\s\S]*?\n\}/.exec(page)?.[0] ?? ''

  assert('first render: only a cold load with the static copy showing starts without the panel (the built page\'s own card, the first time it draws)',
    /const coldLoad = \(slug: string, copied: boolean\) => firstDraw && copied && document\.querySelector<HTMLMetaElement>\('meta\[name="dot480:widget"\]'\)\?\.dataset\.slug === slug/.test(page)
    && /useState\(\(\) => !coldLoad\(w\.slug, copied\)\)/.test(loaded)
    && /const \[copied\] = useState\(railShowing\)\s*const \[held, setHeld\] = useState\(copied\)/.test(page) && /<Loaded key=\{state\.w\.slug\} \{\.\.\.state\} copied=\{copied\}/.test(page))
  assert('first render: the panel mounts in a transition from an effect, and later opens draw it at once',
    /useEffect\(\(\) => \{\s*firstDraw = false\s*if \(!railIn\) startTransition\(\(\) => setRailIn\(true\)\)\s*\}, \[railIn\]\)/.test(loaded))
  const wait = /: <div className="([\w-]+)" aria-busy="true" \/>\}/.exec(loaded)?.[1]
  assert('first render: the panel\'s column is held by a busy placeholder the copy\'s backstop rule does not match',
    !!wait && wait !== 'wp-rail' && /\{railIn\s*\? <CardRail /.test(loaded), wait ?? 'no placeholder')
  assert('first render: the card (the stage) is in the first commit, outside the panel',
    loaded.indexOf('<DotWidget ') > 0 && loaded.indexOf('<DotWidget ') < loaded.indexOf('{railIn') && !/<DotWidget /.test(rail))
  assert('first render: the copy\'s frame and caption hide once the page\'s own stage is in, its words stay until the panel draws',
    RAIL_CSS.includes(`body:has(#root .wp-stage) .${RAIL}-stage{visibility:hidden}`) && RAIL_CSS.includes(`body:has(#root :is(.wp-rail,`))
  assert('first render: the panel removes the copy in the commit that draws it, and settles the page after',
    /useLayoutEffect\(\(\) => \{ document\.querySelector\('\.dot-rail'\)\?\.remove\(\) \}, \[\]\)/.test(rail) && /useEffect\(\(\) => \{ settle\(\) \}, \[\]\)/.test(rail)
    && /<aside className="wp-rail"/.test(rail))
  assert('first render: a time-of-day card samples its facts again only once the panel (its table) is in',
    /useFollowedFacts\(railIn \? follows : undefined, factsRef,/.test(loaded))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardFirstRenderChecks(assert)
  done('card first render checks passed')
}
