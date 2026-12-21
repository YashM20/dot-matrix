/**
 * The card page's first render on a cold load (#794, src/components/widget/CardRail.tsx): the commit that draws the
 * card leaves the side panel out, and the panel follows in a transition. That render was one task of 33 to 50 ms on
 * CI's runners (about 190 ms at 4x CPU) with the panel in it. Checks, without a browser:
 *
 * - the page draws its panel in the first commit only on a desktop's cold load (the built page's own card, the first
 *   time it draws, no static copy), whose largest paint is the panel's own text, and on a step from another card's page
 *   (its panel is on screen); else it mounts it with `startTransition` from an effect: a phone's cold load (the copy
 *   shows the words) and an open from a board, ALL or a category, where the whole page in the tap's commit held the
 *   tap's paint 100 to 140 ms at 4x CPU, and that panel fades in;
 * - the facts table and the like count group digits without `toLocaleString`, whose first call loads the number-format
 *   data in the panel's render (about 40 ms at 4x CPU);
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
import { grouped } from '../../src/lib/grouped'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

export function cardFirstRenderChecks(assert: Assert) {
  const page = read('src/components/widget/WidgetPage.tsx'), rail = read('src/components/widget/CardRail.tsx')
  const loaded = /function Loaded\([\s\S]*?\n\}/.exec(page)?.[0] ?? ''

  const start = /function railStart\([\s\S]*?\n\}/.exec(page)?.[0] ?? ''
  assert('first render: a cold load (the built page\'s own card, the first time it draws) starts with the panel only when no static copy shows',
    /const coldLoad = \(slug: string\) => firstDraw && document\.querySelector<HTMLMetaElement>\('meta\[name="dot480:widget"\]'\)\?\.dataset\.slug === slug/.test(page)
    && /if \(coldLoad\(slug\)\) return \{ atOnce: !copied, late: false \}/.test(start)
    && /const \[copied\] = useState\(railShowing\)\s*const \[held, setHeld\] = useState\(copied\)/.test(page) && /<Loaded key=\{state\.w\.slug\} \{\.\.\.state\} copied=\{copied\}/.test(page))
  assert('first render: an in-app open draws its panel after the card and fades it in, a step from another card\'s page keeps it in one commit (#794)',
    /const atOnce = !!document\.querySelector\('\.wp-rail'\)\s*return \{ atOnce, late: !atOnce \}/.test(start)
    && /const \[\{ atOnce, late \}\] = useState\(\(\) => railStart\(w\.slug, copied\)\)\s*const \[railIn, setRailIn\] = useState\(atOnce\)/.test(loaded)
    && /late=\{late\}/.test(loaded) && /className=\{late \? 'wp-rail wp-rail--late' : 'wp-rail'\}/.test(rail)
    && /\.wp-rail--late \{\s*animation: wp-rail-in /.test(read('src/components/widget/WidgetPage-frame.css')))
  const cases = [0, 7, 999, 1000, 12345, 1234567, 100000000]
  assert('panel: digits group without toLocaleString (its first call loads the number-format data in the panel\'s render, #794)',
    !/toLocaleString/.test(rail) && !/toLocaleString/.test(read('src/components/likes/LikeButton.tsx')) && /grouped\(meta\.dots\)/.test(rail)
    && cases.every(n => grouped(n) === n.toLocaleString('en')), cases.map(grouped).join(' '))
  assert('first render: a panel that waits mounts in a transition from an effect',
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
    && /<aside className=\{late \? 'wp-rail wp-rail--late' : 'wp-rail'\}/.test(rail))
  assert('first render: a time-of-day card samples its facts again only once the panel (its table) is in',
    /useFollowedFacts\(railIn \? follows : undefined, factsRef,/.test(loaded))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardFirstRenderChecks(assert)
  done('card first render checks passed')
}
