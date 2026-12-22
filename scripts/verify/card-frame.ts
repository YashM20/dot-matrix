/**
 * The card page's desktop frame on a cold load (#794): the footer paints where it ends up. On a desktop the card page is
 * an app in the frame (the shell the viewport's height, the footer one slim line at its bottom). Those shell rules were
 * in the card chunk's CSS, so while the chunk loaded the footer sat under the 100svh placeholder, below the fold, and
 * jumped up into view when the chunk landed: `div.shell > footer.bottom`, CLS 0.0063 on most desktop card pages.
 *
 * Checks, without a browser: a small cascade over the first-load stylesheets (the CSS that `main.tsx` and `App.tsx`
 * import) and the card chunk's (`WidgetPage.css`) resolves the shell, its `<main>`, the footer and the live band at
 * desktop windows, once with the first-load CSS alone (the chunk loading, the placeholder in `<main>`) and once with the
 * chunk's CSS after it (the card page in). Every property that places the footer must resolve the same in both, and the
 * placeholder must fit the frame (no overflow, so no scrollbar either). The cascade knows plain `@media` width, height
 * and pointer queries and matches the selectors this page uses as written (`.shell--widget > .bottom`); a rule written
 * another way (`body:has(.wp) .bottom`) is outside it.
 * On its own: `node_modules/.bin/tsx scripts/verify/card-frame.ts`.
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { cssSource } from './css-source'

type Rule = { media: string[]; selectors: string[]; decls: [string, string][] }
type Win = { w: number; h: number; coarse?: boolean }

const ROOT = new URL('../../', import.meta.url)
const read = (f: string) => readFileSync(new URL(f, ROOT), 'utf8')
const norm = (s: string) => s.replace(/\s*>\s*/g, ' > ').replace(/\s+/g, ' ').trim()

/** The rules of a stylesheet, with the `@media` queries around each; other at-rule blocks are skipped. */
export function parseRules(css: string, media: string[] = []): Rule[] {
  const out: Rule[] = [], src = css.replace(/\/\*[\s\S]*?\*\//g, '')
  let i = 0
  while (i < src.length) {
    const open = src.indexOf('{', i)
    if (open < 0) break
    const prelude = src.slice(i, open).replace(/^[\s;]*(@import[^;]*;\s*)*/g, '').trim()
    let depth = 1, j = open + 1
    for (; j < src.length && depth; j++) depth += src[j] === '{' ? 1 : src[j] === '}' ? -1 : 0
    const body = src.slice(open + 1, j - 1)
    if (prelude.startsWith('@media')) out.push(...parseRules(body, [...media, prelude.slice(6).trim()]))
    else if (!prelude.startsWith('@')) {
      const decls = body.split(';').map(d => d.trim()).filter(d => d.includes(':') && !d.includes('{'))
        .map(d => [d.slice(0, d.indexOf(':')).trim(), d.slice(d.indexOf(':') + 1).trim()] as [string, string])
      out.push({ media, selectors: prelude.split(',').map(norm), decls })
    }
    i = j
  }
  return out
}

const px = (v: string) => parseFloat(v) * (/r?em$/.test(v) ? 16 : 1)
/** One media query list at a window: width, height and pointer features; anything else is false. */
export function matches(query: string, win: Win): boolean {
  return query.split(',').some(part => {
    const neg = /^\s*not\s+/.test(part), q = part.replace(/^\s*not\s+/, '')
    const ok = q.split(/\band\b/).map(s => s.trim()).filter(Boolean).every(f => {
      if (f === 'screen' || f === 'all' || f === 'only screen') return true
      const m = /^\((min|max)-(width|height):\s*([\d.]+(?:px|r?em))\)$/.exec(f)
      if (m) { const at = m[2] === 'width' ? win.w : win.h, v = px(m[3]); return m[1] === 'min' ? at >= v : at <= v }
      const p = /^\((any-)?pointer:\s*(fine|coarse)\)$/.exec(f)
      if (p) return (p[2] === 'coarse') === !!win.coarse
      return false
    })
    return neg ? !ok : ok
  })
}

const specificity = (sel: string) => {
  const ids = (sel.match(/#[\w-]+/g) ?? []).length, classes = (sel.match(/\.[\w-]+|\[[^\]]+\]|:(?!:)[\w-]+/g) ?? []).length
  const types = sel.split(/[\s>+~]+/).filter(s => /^[a-z]/i.test(s)).length
  return ids * 1e4 + classes * 1e2 + types
}

/** The declarations that win on an element the `selectors` (as written) match, over `rules` in their order. */
export function resolve(rules: Rule[], selectors: string[], win: Win): Record<string, string> {
  const wins: Record<string, { v: string; spec: number; important: boolean }> = {}
  for (const r of rules) {
    if (!r.media.every(q => matches(q, win))) continue
    const hit = r.selectors.filter(s => selectors.includes(s))
    if (!hit.length) continue
    const spec = Math.max(...hit.map(specificity))
    for (const [k, raw] of r.decls) {
      const important = /!important$/.test(raw), v = raw.replace(/\s*!important$/, ''), old = wins[k]
      if (!old || important > old.important || (important === old.important && spec >= old.spec)) wins[k] = { v, spec, important }
    }
  }
  return Object.fromEntries(Object.entries(wins).map(([k, { v }]) => [k, v]))
}

/** The card page's boxes that place the footer, by the selectors that match each as the page writes them. */
const BOXES = {
  shell: ['.shell', '.shell--widget'],
  main: ['.shell > main', '.shell--widget > main'],
  footer: ['.bottom', '.shell--widget > .bottom'],
  band: ['.live-band', '.shell--widget .live-band'],
}
const PLACEHOLDER = ['.view-loading', '.shell--widget > main > .view-loading']
/** The desktop windows the frame applies at: its smallest, a laptop, Lighthouse's desktop and a wide screen. */
const DESKTOPS: Win[] = [{ w: 761, h: 560 }, { w: 1024, h: 768 }, { w: 1350, h: 940 }, { w: 1920, h: 1080 }, { w: 1366, h: 1024, coarse: true }]

/** The stylesheets a cold card page has before its chunk (first load: what main.tsx and App.tsx import) and the chunk's own. */
export function sheets() {
  const file = (f: string) => fileURLToPath(new URL(f, ROOT))
  const imports = (f: string) => [...read(f).matchAll(/^import '(\.\/[^']+\.css)'/gm)].map(m => fileURLToPath(new URL(m[1], new URL(f, ROOT))))
  const first = [...imports('src/main.tsx'), ...imports('src/App.tsx')]
  return { first: parseRules(first.map(f => cssSource(f)).join('\n')), chunk: parseRules(cssSource(file('src/components/widget/WidgetPage.css'))), files: first.length }
}

/** What places the footer, while the chunk loads and once the card page is in, at one window. */
export function frameStates(first: Rule[], chunk: Rule[], win: Win) {
  const at = (rules: Rule[]) => Object.fromEntries(Object.entries(BOXES).map(([k, sels]) => [k, resolve(rules, sels, win)])) as Record<keyof typeof BOXES, Record<string, string>>
  return { loading: at(first), loaded: at([...first, ...chunk]), placeholder: resolve(first, PLACEHOLDER, win) }
}

/** The properties that differ between the two states (`position: relative` alone moves nothing). */
export function moved(s: ReturnType<typeof frameStates>): string[] {
  return (Object.keys(BOXES) as (keyof typeof BOXES)[]).flatMap(box => {
    const a = s.loading[box], b = s.loaded[box]
    return [...new Set([...Object.keys(a), ...Object.keys(b)])]
      .filter(k => a[k] !== b[k] && !(k === 'position' && (a[k] ?? 'static') !== 'absolute' && b[k] === 'relative'))
      .map(k => `${box} ${k}: ${a[k] ?? 'unset'} → ${b[k] ?? 'unset'}`)
  })
}

export function cardFrameChecks(assert: Assert) {
  const { first, chunk, files } = sheets()
  assert('card frame: the first-load stylesheets are the ones main.tsx and App.tsx import', files > 10, `${files} files`)
  assert('card frame: the cascade finds the frame (the shell is the viewport\'s height on a desktop once the card page is in)',
    frameStates(first, chunk, { w: 1350, h: 940 }).loaded.shell.height === '100svh')
  for (const win of DESKTOPS) {
    const s = frameStates(first, chunk, win), diff = moved(s), tag = `${win.w}×${win.h}${win.coarse ? ' touch' : ''}`
    assert(`card frame ${tag}: the shell, its main, the footer and the live band resolve the same before and after the card chunk's CSS (#794)`,
      !diff.length, diff.join('; '))
    assert(`card frame ${tag}: the shell's height is fixed and its main shrinks, so the footer's place doesn't depend on what main holds`,
      s.loading.shell.height === '100svh' && s.loading.shell.display === 'flex' && s.loading.main['min-height'] === '0' && /^1 1 /.test(s.loading.main.flex ?? ''),
      `shell height ${s.loading.shell.height ?? 'unset'}, main flex ${s.loading.main.flex ?? 'unset'} and min-height ${s.loading.main['min-height'] ?? 'unset'}`)
    assert(`card frame ${tag}: the loading placeholder fits the frame (no overflow, no scrollbar)`,
      s.placeholder['min-height'] === '0', JSON.stringify(s.placeholder))
  }
  // phones and short windows keep the document flow: the frame never applies there, before or after the chunk
  for (const win of [{ w: 412, h: 915, coarse: true }, { w: 1280, h: 500 }] as Win[]) {
    const s = frameStates(first, chunk, win)
    assert(`card frame ${win.w}×${win.h}: no frame, the page scrolls (the placeholder holds a screen)`,
      s.loading.shell.height === undefined && s.loaded.shell.height === undefined && /100s?vh/.test(s.placeholder['min-height'] ?? ''), JSON.stringify(s.placeholder))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardFrameChecks(assert)
  done('card frame checks passed')
}
