/**
 * Writes on `<html>` that restyle the whole page (#794, style round 3). Chrome keys its style invalidation by class and
 * attribute name, not by element or value: when a class or attribute changes on an element, every rule that names it
 * left of its last compound is asked what below that element could change. A rule whose last compound has no class,
 * id, attribute or tag (`[data-motion="reduce"] *`, `.skin-surface:not([data-skin="oled"]) > *`) answers "all of it".
 * So a change to that name on `<html>` restyles every element on the page, whichever element the rule meant.
 *
 * Traced on a phone at 4x CPU (perf-ab load-c with invalidation tracking), two such writes ran on every cold load:
 * - DisplaySkinProvider mirrored the skin on `<html data-skin>` after the first render. skins.css keys `data-skin` that
 *   way on the card surfaces, so that write restyled the whole page: 131 elements, the longest style recalc on
 *   /components/ and /desk/. No stylesheet reads `<html data-skin>`; the `skin-<name>` classes stay as the page hook.
 * - motion.ts wrote `<html data-motion="full">` a task after boot, though with no reduce asked the CSS already shows
 *   full motion. On a desktop ALL that restyled all 809 prerendered elements a second time. It now writes
 *   `data-motion` only when it changes what the CSS shows: `reduce`, or `full` over an OS that asks to reduce.
 *
 * Checks, without a browser:
 * - every name a stylesheet under src/ keys a whole-subtree restyle on is listed in SUBTREE with its reason (a new one
 *   fails, so whoever adds it checks it is never written on `<html>` during a load);
 * - no source file writes `data-skin` on `<html>`;
 * - motion.ts, with a stand-in document: no attribute with no reduce asked, `reduce` for the OS or the setting, `full`
 *   only for the setting over an OS that asks to reduce, and the attribute goes when the setting goes back to system.
 * On its own: `node_modules/.bin/tsx scripts/verify/root-restyle.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { checker, type Assert } from '../lib/check'
import { lastCompound, selectorLists, splitTop } from './first-load-css'

/** Names that start a whole-subtree restyle, each with why changing it on `<html>` is fine or never happens. */
const SUBTREE: Record<string, string> = {
  '[data-motion]': 'written only when it changes what the CSS shows (motion.ts; checked below)',
  '[data-skin]': 'on .skin-surface only, never on <html> (checked below)',
  '[data-leaving]': 'on .skin-surface only, while a display skin wipes off',
  '[data-cards]': 'card size: the boot script writes it before the first style; later only on a DISPLAY pick',
  '[data-grid]': 'the ruled card grid: only the layout probe writes it (scripts/site/layout.ts --grid)',
  '[data-density]': 'on .board-grid and .browse-grid only',
  '[data-ambient]': 'entering the ambient view (Ambient.tsx), a user action',
}

/** A compound gives the invalidation something to look for: a class, id, attribute or tag of its own, or one in every
 * item of an `:is()`/`:where()` list (`:not()` and other pseudo-classes give nothing). */
export function keyed(compound: string): boolean {
  let own = '', depth = 0
  for (const c of compound) {
    if (c === '(') depth++
    else if (c === ')') depth--
    else if (!depth) own += c
  }
  if (/[.#[]|^[a-z]/i.test(own.replace(/::?[\w-]+/g, ''))) return true
  for (const m of compound.matchAll(/:(is|where)\(/g)) {
    let d = 1, j = (m.index ?? 0) + m[0].length
    const from = j
    for (; j < compound.length && d; j++) d += compound[j] === '(' ? 1 : compound[j] === ')' ? -1 : 0
    const items = splitTop(compound.slice(from, j - 1))
    if (items.length && items.every(s => keyed(lastCompound(s)))) return true
  }
  return false
}

/** The attribute and class names left of a selector's last compound, when that compound gives the invalidation nothing. */
export function subtreeKeys(sel: string): string[] {
  const last = lastCompound(sel)
  if (keyed(last)) return []
  const left = sel.trim().slice(0, sel.trim().length - last.length)
  return [...new Set([...left.matchAll(/\[\s*([\w-]+)/g)].map(m => `[${m[1]}]`).concat([...left.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)].map(m => `.${m[1]}`)))]
}

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? cssFiles(join(dir, d.name)) : d.name.endsWith('.css') ? [join(dir, d.name).replace(/\\/g, '/')] : [])
}
function srcFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(d => d.isDirectory() ? srcFiles(join(dir, d.name)) : /\.(ts|tsx)$/.test(d.name) ? [join(dir, d.name).replace(/\\/g, '/')] : [])
}

type Doc = { documentElement: { dataset: Record<string, string | undefined> } }
const g = globalThis as unknown as { document?: Doc; window?: unknown }
/** motion.ts loaded fresh against a stand-in window: `os` is the OS's reduce answer, `stored` the saved setting. The
 * stand-ins stay until the next call (the module reads `document` on each change); `restore` puts the real ones back. */
async function motionWith(os: boolean, stored: string | null, n: number) {
  const doc: Doc = { documentElement: { dataset: {} } }
  const store = new Map<string, string>(stored ? [['dot480:motion', stored]] : [])
  g.document = doc
  g.window = {
    matchMedia: () => ({ matches: os, addEventListener() {} }),
    localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) },
  }
  const m = await import(`../../src/site/motion.ts?root-restyle=${n}`) as typeof import('../../src/site/motion')
  const sync = doc.documentElement.dataset.motion ?? null
  await new Promise(r => setTimeout(r, 5))
  return { m, sync, now: () => doc.documentElement.dataset.motion ?? null }
}

export async function rootRestyleChecks(assert: Assert) {
  const samples: [string, string[]][] = [
    [':where([data-motion="reduce"]) *', ['[data-motion]']], ['.skin-surface:not([data-skin="oled"]) > *', ['[data-skin]', '.skin-surface']],
    ['.skin-surface[data-skin="crt"] > .skin-overlay', []], ['.no-transition ::before', ['.no-transition']], ['.a :is(.b, .c)', []],
    ['.a :is(.b, :hover)', ['.a']], ['[data-x] button', []], ['.a > :not(.b)', ['.a']], ['.x', []],
  ]
  const wrong = samples.filter(([s, want]) => subtreeKeys(s).join() !== want.join()).map(([s]) => `${s} -> ${subtreeKeys(s).join()}`)
  assert('root restyle: the reader finds the names each test selector restyles a whole subtree on', !wrong.length, wrong.join(' | '))

  // every attribute name keyed that way (classes are many and are set on their own elements: only listed ones count)
  const found = new Map<string, string>()
  for (const f of cssFiles('src')) {
    for (const list of selectorLists(readFileSync(f, 'utf8'))) for (const sel of splitTop(list)) {
      for (const k of subtreeKeys(sel)) if (k.startsWith('[') && !found.has(k)) found.set(k, `${f}: ${sel.replace(/\s+/g, ' ')}`)
    }
  }
  const fresh = [...found].filter(([k]) => !SUBTREE[k]).map(([k, at]) => `${k} (${at})`)
  assert('root restyle: every attribute a stylesheet restyles a whole subtree on is listed, with why <html> never changes it during a load', !fresh.length, fresh.join(' | '))
  const gone = Object.keys(SUBTREE).filter(k => k.startsWith('[') && !found.has(k))
  assert('root restyle: every listed attribute is still keyed that way (drop the ones gone)', !gone.length, gone.join(' | '))

  const skinWrites = srcFiles('src').filter(f => /(documentElement|\broot)\.dataset\.skin\s*=|documentElement\.setAttribute\(\s*['"]data-skin/.test(readFileSync(f, 'utf8')))
  assert('root restyle: nothing writes data-skin on <html> (it restyled every element on every cold load)', !skinWrites.length, skinWrites.join(', '))

  const saved = { document: g.document, window: g.window }
  try { await motionChecks(assert) } finally { g.document = saved.document; g.window = saved.window }
}

async function motionChecks(assert: Assert) {
  const none = await motionWith(false, null, 1)
  assert('root restyle: motion with no reduce asked writes no data-motion (the CSS already shows full motion)', none.sync === null && none.now() === null, `${none.sync} then ${none.now()}`)
  const os = await motionWith(true, null, 2)
  assert('root restyle: motion with the OS asking to reduce writes data-motion="reduce"', os.now() === 'reduce', String(os.now()))
  const on = await motionWith(false, 'on', 3)
  assert('root restyle: the setting "on" writes data-motion="reduce" before the first paint', on.sync === 'reduce', String(on.sync))
  const off = await motionWith(true, 'off', 4)
  assert('root restyle: the setting "off" over an OS that asks to reduce writes data-motion="full" before the first paint', off.sync === 'full', String(off.sync))
  const quiet = await motionWith(false, 'off', 5)
  assert('root restyle: the setting "off" with no reduce asked by the OS writes nothing', quiet.sync === null && quiet.now() === null, `${quiet.sync} then ${quiet.now()}`)
  const back = await motionWith(false, 'on', 6)
  back.m.setReducedMotion('system')
  assert('root restyle: the setting back to system with no reduce asked takes data-motion away', back.now() === null, String(back.now()))
  const osOff = await motionWith(true, null, 7)
  osOff.m.setReducedMotion('off')
  assert('root restyle: the setting "off" picked over an OS that asks to reduce writes data-motion="full"', osOff.now() === 'full', String(osOff.now()))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/root-restyle.ts')) {
  const { assert, done } = checker('root restyle')
  await rootRestyleChecks(assert)
  done('root restyle: all checks passed')
}
