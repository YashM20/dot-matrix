/**
 * The page shell's first render, round 2 (#794). After round 1 (./shell-layout.ts) the shell's first commit was still
 * the longest task on a cold home, board or category page: 100 to 145 ms traced at 4x on a phone, most of it React
 * making DOM nodes. Traced with React's profiling build, the top bar was 16 to 30 ms of it and the tab bar 4 to 17 ms.
 * And three reads in the views' commits forced the page's layout. This pins each fix:
 *
 * - The bars' 5×5 glyphs are two paths each (lit and dim), not 25 circles: same dots, about 125 fewer first nodes.
 * - The bar parts this screen hides (`display: none`) stay out of the first commit and come in after the next paint,
 *   in a transition. The check reads which parts bars.tsx holds back on a phone and on a desktop, and that the CSS hides
 *   each one there, so a part that shows is never held back.
 * - ALL's grid reads its columns in its ResizeObserver's callback only (it forced a 31 ms layout in its commit).
 * - The first column guess of ALL and of a category page is a media query: `innerWidth` forced a 37 ms layout in a
 *   category page's commit.
 * - The canvas backing scale reads the canvas's width in its ResizeObserver's callback only (a 14 ms forced layout).
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/shell-render.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { glyphOf, PHONE_BARS } from '../../src/site/app/barParts'
import { backingScale } from '../../src/components/canvasHooks'
import { LAYOUT_READ, layoutEffectFaults, readers, withoutObservers } from './shell-layout'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

/** A glyph path's dots: each `M x y a r r 0 1 0 2r 0 a ...` is one dot, centred at x + r. */
export function dotsOf(d: string): { x: number; y: number; r: number }[] {
  return [...d.matchAll(/M(-?[\d.]+) (-?[\d.]+)a([\d.]+) [\d.]+ 0 1 0 ([\d.]+) 0a[\d.]+ [\d.]+ 0 1 0 -([\d.]+) 0/g)]
    .map(m => ({ x: +m[1] + +m[3], y: +m[2], r: +m[3], ok: +m[4] === 2 * +m[3] && +m[5] === 2 * +m[3] }))
    .map(({ x, y, r, ok }) => ok ? { x, y, r } : { x: NaN, y, r })
}

/** The circles the bars drew before (#794): one per cell, r .36 lit and .14 dim. */
const oldCircles = (rows: string) => [...rows.replace(/\s/g, '')].map((c, i) => ({ x: i % 5 + .5, y: Math.floor(i / 5) + .5, r: c === '1' ? .36 : .14 }))

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9
const sameDots = (a: { x: number; y: number; r: number }[], b: { x: number; y: number; r: number }[]) => {
  const key = (d: { x: number; y: number; r: number }) => `${d.x.toFixed(6)},${d.y.toFixed(6)},${d.r.toFixed(6)}`
  const k = (l: typeof a) => l.map(key).sort().join(' ')
  return a.length === b.length && k(a) === k(b) && a.every(d => b.some(e => close(d.x, e.x) && close(d.y, e.y) && close(d.r, e.r)))
}

/** The rules of a stylesheet (or of one `@media <query>` block in it), selectors and body, top-level rules only when
 * `query` is null. Comments are dropped. */
export function rulesIn(css: string, query: string | null): { sel: string[]; body: string }[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let scope = src
  if (query !== null) {
    const at = src.indexOf(`@media ${query} {`)
    if (at < 0) return []
    let depth = 0, end = at
    for (let i = src.indexOf('{', at); i < src.length; i++) {
      if (src[i] === '{') depth++
      else if (src[i] === '}' && --depth === 0) { end = i; break }
    }
    scope = src.slice(src.indexOf('{', at) + 1, end)
  } else {
    // top level: blank every @-block out
    let out = '', depth = 0, inAt = false
    for (let i = 0; i < src.length; i++) {
      if (!inAt && depth === 0 && src.startsWith('@', i)) inAt = true
      if (inAt) {
        if (src[i] === '{') depth++
        else if (src[i] === '}' && --depth === 0) inAt = false
        continue
      }
      out += src[i]
    }
    scope = out
  }
  return [...scope.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].split(',').map(s => s.trim()), body: m[2] }))
}
/** Whether one of `rules` sets `display: none` on an element of class `cls` (as the last compound of a selector). */
const hides = (rules: { sel: string[]; body: string }[], cls: string) =>
  rules.some(r => /display:\s*none/.test(r.body) && r.sel.some(s => new RegExp(`\\.${cls}$`).test(s)))

/** The root class of the components bars.tsx holds back, read from each one's JSX. */
const ROOTS: Record<string, string> = {
  SkinSwitcher: 'src/components/skins/SkinSwitcher.tsx',
  ThemeButton: 'src/components/theme/ThemeButton.tsx',
}

/** What bars.tsx leaves out on a phone (`!phone && ...`) and on a desktop (`!desk && ...`, `desk ? null : ...`): the
 * class of each part, or the component's name. */
export function heldBack(src: string, flag: 'phone' | 'desk'): string[] {
  const out: string[] = []
  for (const m of src.matchAll(new RegExp(`(?:!${flag} && |${flag} \\? null : [^<]*)<(\\w+)([^>]*)>`, 'g'))) {
    const cls = /className="([\w-]+)/.exec(m[2])?.[1]
    out.push(cls ?? m[1])
  }
  return out
}

/** A component's root class: the first `className="..."` in its file's JSX. */
const rootClass = (name: string) => /className="([\w-]+)/.exec(read(ROOTS[name]))?.[1] ?? name

export function shellRenderChecks(assert: Assert) {
  const bars = read('src/site/app/bars.tsx')
  // 1. glyphs: two paths with the same dots
  const glyphs = [...(/const GLYPHS[^{]*\{([^}]*)\}/.exec(bars)?.[1] ?? '').matchAll(/(\w+): '([01 ]+)'/g)].map(m => [m[1], m[2]] as const)
  assert('shell: the bars name their five glyphs', glyphs.length === 5, glyphs.map(g => g[0]).join(' '))
  for (const [name, rows] of glyphs) {
    const [on, off] = glyphOf(rows), was = oldCircles(rows)
    const lit = dotsOf(on), dim = dotsOf(off)
    assert(`shell: glyph ${name} draws the same dots as its 25 circles, lit at r .36 and dim at r .14, in two paths (#794)`,
      sameDots([...lit, ...dim], was) && lit.every(d => d.r === .36) && dim.every(d => d.r === .14) && glyphOf(rows) === glyphOf(rows),
      `lit ${lit.length} dim ${dim.length} of ${was.length}`)
  }
  assert('shell: a glyph is two paths, the lit one classed `on` (no circle per dot)',
    /<svg className="glyph" viewBox="0 0 5 5" aria-hidden="true"><path d=\{off\} \/><path className="on" d=\{on\} \/><\/svg>/.test(bars) && !/<circle/.test(bars))
  const shell = read('src/site/mobile/shell.css'), phone = read('src/site/mobile/phone.css'), hero = read('src/site/app/hero.css')
  const allCss = [shell, phone, hero, read('src/site/mobile/touch.css')].join('\n')
  assert('shell: the glyph styles name paths, as the glyphs draw them: dim at .28, lit at 1, the search glyph\'s dim dots hidden on a phone',
    /\.glyph path \{\s*fill: currentColor;\s*opacity: \.28\s*\}/.test(shell) && /\.glyph path\.on \{\s*opacity: 1\s*\}/.test(shell)
    && /\.topbar-search \.glyph path:not\(\.on\) \{\s*opacity: 0\s*\}/.test(phone) && !/\.glyph[^{]*circle/.test(allCss))

  // 2. parts held back from the first commit are hidden on that screen
  const phoneRules = [...rulesIn(phone, PHONE_BARS), ...rulesIn(hero, PHONE_BARS)], baseRules = rulesIn(shell, null)
  assert('shell: the bars\' phone query is the one phone.css and hero.css hide parts under', phoneRules.length > 20 && rulesIn(hero, PHONE_BARS).length > 0)
  const onPhone = heldBack(bars, 'phone').map(p => ROOTS[p] ? rootClass(p) : p)
  // DockGhost sits in the dock's slot, which the phone hides
  const phoneParts = onPhone.map(p => p === 'DockGhost' ? 'topbar-dock' : p)
  assert('shell: on a phone the top bar holds back its view tabs, DISPLAY, THEME and the dock\'s ghost, and nothing else',
    phoneParts.join(' ') === 'topbar-nav skin-switch theme-switch topbar-dock', phoneParts.join(' '))
  for (const p of phoneParts) assert(`shell: .${p}, held back on a phone, is display: none there (#794)`, hides(phoneRules, p))
  assert('shell: the dock\'s slot itself is always rendered (CommandLayer portals the dock into it when it mounts)',
    /<div className="topbar-dock" \{\.\.\.WAKE\}>\{!phone && <DockGhost \/>\}<\/div>/.test(bars))
  const onDesk = heldBack(bars, 'desk')
  assert('shell: on a desktop the top bar holds back the place\'s name and search, and nothing else',
    onDesk.join(' ') === 'topbar-place topbar-search', onDesk.join(' '))
  assert('shell: on a desktop the tab bar is left out of the first commit', /if \(useBarsLater\('desktop'\) === 'desktop'\) return null/.test(bars))
  for (const p of [...onDesk, 'tabbar']) {
    assert(`shell: .${p}, held back on a desktop, is display: none outside the phone layout (#794)`, hides(baseRules, p))
  }
  // the page settling first, and no second render for a bar with nothing held back: ./shell-startup.ts
  assert('shell: the held-back parts come in after the next paint (a task queued from rAF), in a transition, and every later bar renders whole',
    /f = requestAnimationFrame\(\(\) => \{ t = window\.setTimeout\(\(\) => startTransition\(\(\) => \{ whole = true; setAll\(true\) \}\)\) \}\)/.test(bars)
    && /return \(\) => \{ off\(\); cancelAnimationFrame\(f\); clearTimeout\(t\) \}/.test(bars)
    && /useState\(\(\) => startsWhole\(screenNow\(\), hides, whole\)\)/.test(bars) && /matchMedia\(PHONE_BARS\)\.matches \? 'phone' : 'desktop'/.test(bars)
    && /const later = useBarsLater\(\), phone = later === 'phone', desk = later === 'desktop'/.test(bars))

  // 3. ALL reads its columns in its observer only
  const browse = read('src/components/browse/Browse.tsx')
  const faults = layoutEffectFaults(browse)
  assert('shell: ALL\'s layout effects read no layout and set no state outside a ResizeObserver callback (#794)', !faults.length, faults.join('; '))
  const OLD_COLS = `const colsOf = (el: HTMLElement) => getComputedStyle(el).gridTemplateColumns.split(' ').length
function useCols() {
  useLayoutEffect(() => {
    const el = grid.current
    const read = () => setCols(colsOf(el))
    read()
    const ro = new ResizeObserver(read)
  }, [grid, first])
}`
  assert('shell: the scan catches ALL\'s old column read in its layout effect', layoutEffectFaults(OLD_COLS).length === 2, layoutEffectFaults(OLD_COLS).join('; '))
  assert('shell: a column count that differs renders before the paint (flushSync), with the grid unwatched for that render',
    /if \(n === seen\.current\) return\s*ro\.disconnect\(\)\s*flushSync\(\(\) => setCols\(n\)\)\s*frame = requestAnimationFrame\(watch\)/.test(browse))

  // 4. first column guesses: a media query, never innerWidth
  const cat = read('src/components/browse/categoryCols.ts')
  for (const [f, src] of [['Browse.tsx', browse], ['categoryCols.ts', cat]] as const) {
    assert(`shell: ${f} guesses its first columns from a media query, not innerWidth (#794)`, !/innerWidth/.test(src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')) && /matchMedia\(('\(max-width: 519\.98px\)'|NARROW)\)/.test(src)
      && (!src.includes('matchMedia(NARROW)') || src.includes("const NARROW = '(max-width: 519.98px)'")))
  }
  const ref = /export function categoryCols[\s\S]*?\n}/.exec(cat)?.[0] ?? ''
  const named = readers(cat).filter(n => new RegExp(`(?<![.\\w])${n}\\(`).test(withoutObservers(ref)))
  assert('shell: a category page\'s ref reads no layout outside its ResizeObserver callback, itself or through a helper',
    !!ref && !LAYOUT_READ.test(withoutObservers(ref)) && !named.length, named.join(', '))
  assert('shell: innerWidth counts as a layout read', LAYOUT_READ.test('const w = window.innerWidth'))

  // 5. the canvas backing scale
  const hooks = read('src/components/canvasHooks.ts'), scale = /export function useBackingScale[\s\S]*?\n}/.exec(hooks)?.[0] ?? ''
  assert('shell: useBackingScale reads the canvas only in its ResizeObserver callback (#794)',
    !!scale && !LAYOUT_READ.test(withoutObservers(scale)) && /new ResizeObserver\(\(\) => \{ cssWidth = canvas\.clientWidth; measure\(\) \}\)/.test(scale))
  const OLD_SCALE = `export function useBackingScale() {
  useEffect(() => {
    function measure() { const css = canvas!.clientWidth / width || 1 }
    const ro = new ResizeObserver(measure)
    watchDpr(); measure()
  }, [ref, enabled, width])
}`
  assert('shell: the scan catches the old read in the effect', LAYOUT_READ.test(withoutObservers(OLD_SCALE)))
  assert('shell: the backing scale is the CSS upscale times the DPR in quarter steps, 1 to 3, as before',
    backingScale(300, 100, 1) === 3 && backingScale(150, 100, 2) === 3 && backingScale(130, 100, 1) === 1.25 && backingScale(50, 100, 1) === 1
      && backingScale(0, 100, 2) === 2 && backingScale(1000, 100, 1) === 3 && backingScale(144, 144, 2.625) === 2.75)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  shellRenderChecks(assert)
  done('shell render checks passed')
}
