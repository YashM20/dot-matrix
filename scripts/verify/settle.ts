/**
 * The idle gate on a cold card page for `pnpm verify` (#617, src/site/settle.ts): App holds the idle-time chunks (the
 * command layer, the live band, the board sheet) until the card page says it has drawn, so on a phone they stop racing
 * the card's own chunks to its largest paint. Checks the gate's behaviour, and that App's idle hook and the card page are
 * wired to it. A prerendered page (#707, src/site/activation.ts) runs none of that work until it is shown: analytics and
 * TRENDING go through the gate, and the theme and DISPLAY stores read storage again then.
 * On its own: `node_modules/.bin/tsx scripts/verify/settle.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { HOLD_MS, holdSettle, onSettled, settle } from '../../src/site/settle'
import { onActivate, prerendering, whenShown } from '../../src/site/activation'
import { checker, type Assert } from '../lib/check'

export function settleChecks(assert: Assert) {
  let now = 0
  onSettled(() => now++)
  assert('settle: a page that never held runs its idle work at once', now === 1)

  // the hold's own timer, caught instead of waited for
  const timers: { f: () => void; ms: number }[] = [], real = globalThis.setTimeout
  const hold = () => {
    globalThis.setTimeout = ((f: () => void, ms: number) => { timers.push({ f, ms }); return 0 }) as typeof setTimeout
    try { holdSettle() } finally { globalThis.setTimeout = real }
  }
  hold()
  let held = 0, dropped = 0
  const off = onSettled(() => held++)
  onSettled(() => dropped++)()
  assert('settle: a held page waits', held === 0)
  settle()
  assert('settle: settle() runs what waited, once', held === 1)
  settle()
  assert('settle: a second settle() runs nothing again', held === 1)
  assert('settle: a waiter removed by its cleanup never runs', dropped === 0)
  off()

  // a card page whose view never says so (its chunk failed) settles on its own
  hold()
  let late = 0
  onSettled(() => late++)
  assert(`settle: a hold arms a ${HOLD_MS} ms fallback`, timers.length === 2 && timers.every(t => t.ms === HOLD_MS))
  timers[1].f()
  assert('settle: the fallback settles a page that never said so', late === 1)

  // a prerendered page (#707): nothing waits on settle until the visitor opens it, held page or not
  const g = globalThis as { document?: unknown }, had = 'document' in g, realDoc = g.document
  const doc = Object.assign(new EventTarget(), { prerendering: true })
  g.document = doc
  const show = () => { doc.prerendering = false; doc.dispatchEvent(new Event('prerenderingchange')) }
  try {
    let pre = 0, shownNow = 0, gone = 0
    onSettled(() => pre++)
    onSettled(() => gone++)()
    hold(); timers.at(-1)!.f() // a held prerender whose hold times out while hidden
    assert('settle: a prerender runs no idle work (analytics, TRENDING, the idle chunks) before it is shown, even once settled', pre === 0 && prerendering())
    const later = whenShown(() => shownNow++), dropped2 = whenShown(() => gone++)
    dropped2()
    show()
    assert('settle: opening the prerender runs what waited, once', pre === 1 && shownNow === 1)
    assert('settle: a waiter removed before the page is shown never runs', gone === 0)
    show(); later()
    assert('settle: a second prerenderingchange runs nothing again', pre === 1 && shownNow === 1)
    onSettled(() => pre++)
    assert('settle: once shown, idle work runs at once', pre === 2)
    // the stores' second read: only on a page that was a prerender
    let again = 0
    onActivate(() => again++); doc.prerendering = true; onActivate(() => again++); show()
    assert('settle: onActivate runs on a shown prerender only', again === 1)
  } finally { if (had) g.document = realDoc; else delete g.document }

  const analytics = readFileSync('src/site/analytics.ts', 'utf8'), trending = readFileSync('src/site/trending.ts', 'utf8')
  const init = /export function initAnalytics\(\) \{[\s\S]*?\n\}/.exec(analytics)?.[0] ?? ''
  assert('settle: analytics loads only through onSettled (so a prerender counts no view)', /onSettled\(\(\) => \{[\s\S]*go/.test(init) && (init.match(/load\(\)/g) ?? []).length === 1 && init.indexOf('onSettled(') < init.indexOf('requestIdleCallback'))
  assert('settle: TRENDING reads only through onSettled', /const off = onSettled\(/.test(trending))
  const theme = readFileSync('src/site/theme/theme.ts', 'utf8'), skins = readFileSync('src/components/skins/store.ts', 'utf8')
  assert('settle: the theme and DISPLAY stores read storage again when a prerender is shown', /onActivate\(\(\) => \{[\s\S]{0,120}resolvePrefs\(location\.search, readStored\(\)\)/.test(theme) && /onActivate\(\(\) => \{\s*const next = initialSkin\(\)/.test(skins))

  const app = readFileSync('src/App.tsx', 'utf8'), boot = readFileSync('src/site/boot.ts', 'utf8'), main = readFileSync('src/main.tsx', 'utf8'), page = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8')
  const idle = /const useIdle = \(\) => \{[\s\S]*?\n\}/.exec(app)?.[0] ?? ''
  assert('settle: App\'s idle hook waits for the page to settle', /onSettled\(/.test(idle))
  assert('settle: App holds a cold card page', /prefetchBoard\(hint\); holdSettle\(\)/.test(boot) && /\bbootApp\(\)/.test(main))
  const rail = readFileSync('src/components/widget/CardRail.tsx', 'utf8')
  assert('settle: the card page settles once its panel draws (#794), or at once when missing or failed', /useEffect\(\(\) => \{ if \(ended\) settle\(\) \}, \[ended\]\)/.test(page) && /useEffect\(\(\) => \{ settle\(\) \}, \[\]\)/.test(rail))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  settleChecks(assert)
  done('settle checks passed')
}
