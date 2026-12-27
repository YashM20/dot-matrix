/**
 * React's startup on a cold card page (#794). Traced at 4x CPU on a phone (perf-ab load-c, `/widget/mirror-camera/` and
 * `/widget/pond-maple/`), the app's first render and commit is a 42 to 55 ms task, almost all of it React's own first
 * run. The card draws 300 to 500 ms later, and everything on the main thread in between delays it. Two pieces of shell
 * work sat there that nobody sees before the card:
 *
 * - The bars' second render (`useBarsLater`, #866). After the first paint every bar rendered again, whole, in a
 *   transition. On a phone the tab bar holds nothing back, so that render changed nothing: a 2 ms timer and a 5 to 9 ms
 *   render at 4x, in front of the card. Now a bar this screen hides nothing of renders whole at once, and the rest waits
 *   for the page to settle (on a card page: its card and text are up; every other page settles at once).
 * - The card page's footer on a phone. It sits below a full screen until the card is up, yet it was a fifth of the first
 *   commit's nodes. It renders once the page has settled now. The desktop frame shows it from the first paint (#794's
 *   card-frame fix), so there it stays in the first commit.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/shell-startup.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { CARD_FRAME, PHONE_BARS, startsWhole } from '../../src/site/app/barParts'
import { isSettled, onSettled } from '../../src/site/settle'
import { heldBack, rulesIn } from './shell-render'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
/** A function's source, from its `function <name>` line to the first line that closes it at column 0. */
const fnBody = (src: string, name: string) => new RegExp(`function ${name}\\b[\\s\\S]*?\\n}`).exec(src)?.[0] ?? ''

/** What's wrong with a `useBarsLater`: a second render that doesn't wait for the page to settle, or one every bar gets. */
export function barsLaterFaults(hook: string): string[] {
  const out: string[] = []
  if (!/useState\(\(\) => startsWhole\(/.test(hook)) out.push('every bar starts held back (no startsWhole), so a bar with nothing hidden renders twice')
  if (!/onSettled\(\(\) => \{[^}]*requestAnimationFrame/.test(hook)) out.push('the second render does not wait for the page to settle')
  if (!/off\(\)/.test(hook)) out.push('the settle wait is not cleaned up')
  return out
}
const OLD_HOOK = `function useBarsLater(): 'phone' | 'desktop' | null {
  const [all, setAll] = useState(whole)
  useEffect(() => {
    if (all) return
    let t = 0
    const f = requestAnimationFrame(() => { t = window.setTimeout(() => startTransition(() => { whole = true; setAll(true) })) })
    return () => { cancelAnimationFrame(f); clearTimeout(t) }
  }, [all])
}`

/** Whether a stylesheet's rules set `min-height: 100svh` on a selector written exactly as `sel`. */
const fullScreen = (rules: { sel: string[]; body: string }[], sel: string) =>
  rules.some(r => r.sel.includes(sel) && /min-height:\s*100svh/.test(r.body))

export function shellStartupChecks(assert: Assert) {
  // 1. the bars' second render
  const bars = read('src/site/app/bars.tsx'), hook = fnBody(bars, 'useBarsLater'), tab = fnBody(bars, 'TabBar'), top = fnBody(bars, 'TopBar')
  assert('startup: a bar renders whole from its first commit outside a browser, once a bar has, or when this screen hides none of its parts',
    startsWhole(null, 'both', false) && startsWhole('desktop', 'both', true) && startsWhole('phone', 'desktop', false)
    && !startsWhole('phone', 'both', false) && !startsWhole('desktop', 'both', false) && !startsWhole('desktop', 'desktop', false))
  const faults = barsLaterFaults(hook)
  assert('startup: useBarsLater renders a bar twice only when it held parts back, and the second render waits for the page to settle (#794)',
    !!hook && !faults.length, faults.join('; '))
  assert('startup: the scan catches the old hook (every bar rendered twice, right after the first paint)', barsLaterFaults(OLD_HOOK).length === 3, barsLaterFaults(OLD_HOOK).join('; '))
  assert('startup: the tab bar holds parts back on a desktop only, so a phone renders it once', /useBarsLater\('desktop'\) === 'desktop'/.test(tab)
    && !heldBack(tab, 'phone').length && !/=== 'phone'/.test(tab))
  const phoneCss = [read('src/site/mobile/phone.css'), read('src/site/app/hero.css'), read('src/site/mobile/shell.css')].flatMap(css => rulesIn(css, PHONE_BARS))
  assert('startup: no phone rule hides the tab bar (it is all on screen there, nothing to hold back)',
    phoneCss.length > 20 && !phoneCss.some(r => /display:\s*none/.test(r.body) && r.sel.some(s => /\.tabbar$/.test(s))))
  assert('startup: the top bar holds parts back on both screens', /const later = useBarsLater\(\),/.test(top))

  // 2. the card page's footer
  const app = read('src/App.tsx'), footer = fnBody(app, 'CardFooter')
  const views = read('src/site/app/views.css'), frame = read('src/components/widget/WidgetPage-frame.css')
  assert('startup: CARD_FRAME is the query of the card page\'s desktop frame in views.css and WidgetPage-frame.css',
    rulesIn(views, CARD_FRAME).some(r => r.sel.includes('.shell--widget') && /height:\s*100svh/.test(r.body))
    && rulesIn(frame, CARD_FRAME).some(r => r.sel.includes('.shell--widget > main > .wp')), CARD_FRAME)
  assert('startup: outside the frame the footer waits below a full screen: the loading placeholder and the loading card page each hold 100svh',
    fullScreen(rulesIn(read('src/site/app/tap.css'), null), '.view-loading') && fullScreen(rulesIn(frame, null), '.wp[aria-busy="true"]'))
  assert('startup: a card page renders its footer once the page has settled, at once in the frame or on a settled page (#794)',
    /useState\(\(\) => isSettled\(\) \|\| matchMedia\(CARD_FRAME\)\.matches\)/.test(footer) && /onSettled\(\(\) => show\(true\)\)/.test(footer)
    && /return shown \? <SiteFooter onAbout=\{onAbout\} \/> : null/.test(footer))
  const card = /if \(widget\) return <div className="shell shell--widget">[\s\S]*?\n {2}<\/div>/.exec(app)?.[0] ?? '', rest = app.slice(app.indexOf(card) + card.length)
  assert('startup: the card page uses CardFooter; every other page renders the footer in its first commit, as before',
    !!card && /<CardFooter onAbout=/.test(card) && !/<SiteFooter/.test(card) && /<SiteFooter onAbout=\{\(\) => setView\('ABOUT'\)\} \/>/.test(rest))
  // a card's page has the boards' own top bar, in the same place (before main), EXPLORE marked; its own row ends in close
  const page = read('src/components/widget/WidgetPage.tsx'), row = /<PillBar label="Navigation" className="wp-top">[\s\S]*?<\/PillBar>/.exec(page.slice(page.indexOf('function Loaded')))?.[0] ?? ''
  assert('startup: the card page renders the top bar before its main, as a board page does, with EXPLORE as its view',
    /<SkipLink \/>\s*<TopBar view="EXPLORE"[^\n]*\/>\s*<main id="main"/.test(card), card.slice(0, 300))
  assert('startup: the card\'s own row ends in close, a link back to where the card was opened, with the back pill gone',
    /<Pill className="wp-close"><PillButton label="CLOSE" icon=\{<CloseIcon \/>\} iconOnly kbd="Esc" title=\{backTitle\} href=\{backHref\} onClick=\{close\} \/><\/Pill>\s*<\/PillBar>$/.test(row) && !/BackIcon/.test(page), row)
  assert('startup: a phone card page hides the site\'s top bar in first-load CSS (its pinned row stands in for it)',
    rulesIn(views, '(max-width: 760px)').some(r => r.sel.includes('.shell--widget > .topbar') && /display:\s*none/.test(r.body)))
  let ran = false
  onSettled(() => { ran = true })()
  assert('startup: isSettled() says whether onSettled would run at once', isSettled() === ran)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  shellStartupChecks(assert)
  done('shell startup checks passed')
}
