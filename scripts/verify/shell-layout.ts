/**
 * The board page shell's first commit reads no layout (#794). On a cold board page, React's first render of the shell
 * was one task of 120 to 130 ms at 4x CPU, before the board's chunk had even run. Two things in its layout effects
 * made it longer:
 *
 * - the board tabs (BoardPicker.tsx) read their strips' `scrollWidth` and `clientWidth`, which forced the page's whole
 *   first layout inside the commit (41 ms of a 210 ms traced task at 4x, 7.5 to 13.5 ms of 32 to 39 ms on Lighthouse);
 * - DotName read its box's `clientWidth` and set state in a layout effect, a sync render that also ran every passive
 *   effect of the commit in the same task. The board's own title did it again in the board chunk's commit (a 30 ms
 *   forced layout traced at 4x), and a card page's panel did too (#858).
 *
 * Both now read in a ResizeObserver's callback, which runs after the browser's own layout and before the paint. This
 * scans the shell's files: no `useLayoutEffect` body reads layout or sets state, outside a ResizeObserver callback,
 * either itself or through a function of the same file that reads layout. It also checks that DotName applies a new
 * wrap before the paint without a ResizeObserver loop, starting from its box's CSS width at the window's width so a
 * long name on a phone needs no second render, and that the scan catches main's old code.
 * On its own: `node_modules/.bin/tsx scripts/verify/shell-layout.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')

/** The shell a cold board page renders first, and the board's own title. */
export const SHELL_FILES = ['src/App.tsx', 'src/site/app/bars.tsx', 'src/components/BoardPicker.tsx', 'src/components/BoardView.tsx', 'src/components/Board.tsx', 'src/components/DotName.tsx']

/** A read that needs layout to be clean (it forces a layout when it isn't). `innerWidth` too: on a phone page it lays
 * the page out first (37 ms traced at 4x in a category page's commit, #794). */
export const LAYOUT_READ = /\.(?:client|scroll|offset)(?:Width|Height|Left|Top)\b|getBoundingClientRect|getClientRects|getComputedStyle|\.innerText\b|\binner(?:Width|Height)\b/
/** A React state setter called by name (`setWidth(`), not a method (`style.setProperty(`). */
const SET_STATE = /(?<![.\w])set[A-Z]\w*\(/

/** The text inside the parentheses that open at `open` (strings and comments are not special: fine for this code). */
function argsAt(src: string, open: number): string {
  let depth = 0
  for (let i = open; i < src.length; i++) {
    if (src[i] === '(') depth++
    else if (src[i] === ')' && --depth === 0) return src.slice(open + 1, i)
  }
  return src.slice(open + 1)
}

/** Every `call(` argument list in `src`. */
const calls = (src: string, call: string) => [...src.matchAll(new RegExp(`\\b${call}\\(`, 'g'))].map(m => ({ at: m.index, args: argsAt(src, m.index + m[0].length - 1) }))

/** `src` with the arguments of every `new ResizeObserver(...)` taken out: its callback runs where layout is clean. */
export function withoutObservers(src: string): string {
  let out = src
  for (const { args } of calls(src, 'new ResizeObserver').reverse()) out = out.replace(args, '')
  return out
}

/** Names of the file's top-level functions whose own body reads layout: `function centre(` up to its closing `}` at
 * the line start, or a one-line `const fit = ...`. */
export function readers(src: string): string[] {
  const names: string[] = []
  for (const m of src.matchAll(/^(?:export )?(?:function (\w+)\(|const (\w+) = )/gm)) {
    const close = src.indexOf('\n}', m.index), eol = src.indexOf('\n', m.index)
    const body = m[1] ? src.slice(m.index, close < 0 ? undefined : close) : src.slice(m.index, eol < 0 ? undefined : eol)
    if (LAYOUT_READ.test(withoutObservers(body))) names.push(m[1] ?? m[2])
  }
  return names
}

/** What a file's layout effects do in the commit: each body that reads layout or sets state outside an observer. */
export function layoutEffectFaults(src: string): string[] {
  const faults: string[] = [], named = readers(src)
  for (const { at, args } of calls(src, 'useLayoutEffect')) {
    const body = withoutObservers(args), line = src.slice(0, at).split('\n').length
    const read = LAYOUT_READ.exec(body)?.[0] ?? named.find(n => new RegExp(`(?<![.\\w])${n}\\(`).test(body))
    if (read) faults.push(`line ${line}: reads layout (${read})`)
    const set = SET_STATE.exec(body)?.[0]
    if (set) faults.push(`line ${line}: sets state (${set})`)
  }
  return faults
}

/** Main's code before #794's change, which the scan must catch. */
const OLD_PICKER = `export function BoardPicker() {
  useLayoutEffect(() => {
    for (const el of root.current?.querySelectorAll<HTMLElement>('.selected') ?? []) {
      const strip = el.closest<HTMLElement>('.board-groups, .board-tabs')
      if (strip.scrollWidth <= strip.clientWidth) continue
    }
  }, [board, category, all])
}`
const OLD_NAME = `export function DotName() {
  useLayoutEffect(() => {
    const el = box.current?.parentElement
    if (!el) return
    const measure = () => setWidth(el.clientWidth)
    const ro = new ResizeObserver(measure)
    ro.observe(el); measure()
    return () => ro.disconnect()
  }, [])
}`
const HELPER = `function centre(picked: HTMLElement[]) {
  for (const el of picked) el.closest('.board-tabs')!.scrollTo({ left: el.offsetLeft })
}
export function Picker() {
  useLayoutEffect(() => { centre(picked) }, [board])
}`

export function shellLayoutChecks(assert: Assert) {
  for (const f of SHELL_FILES) {
    const faults = layoutEffectFaults(read(f))
    assert(`shell: ${f}'s layout effects read no layout and set no state outside a ResizeObserver callback (#794)`, !faults.length, faults.join('; '))
  }
  assert('shell: the scan catches the old board tabs\' strip read, DotName\'s width read and its state update, and a read through a helper',
    layoutEffectFaults(OLD_PICKER).length === 1 && layoutEffectFaults(OLD_NAME).length === 2 && layoutEffectFaults(HELPER).length === 1,
    [OLD_PICKER, OLD_NAME, HELPER].map(s => layoutEffectFaults(s).join(', ')).join(' | '))
  const picker = read('src/components/BoardPicker.tsx')
  assert('shell: the board tabs centre the open tab from a ResizeObserver\'s first callback, at once the first time (#644) and before the paint',
    /new ResizeObserver\(\(\) => \{ ro\.disconnect\(\); centre\(picked, behavior\) \}\)/.test(picker)
    && /const behavior: ScrollBehavior = placed\.current \? scrollBehavior\(\) : 'instant'/.test(picker) && /\buseLayoutEffect\(\(\) => \{\s*const behavior/.test(picker))
  const name = read('src/components/DotName.tsx')
  assert('shell: DotName renders a new wrap before the paint (flushSync) and stops watching its box for that render, so the new height is no ResizeObserver loop',
    /ro\.unobserve\(el\)\s*flushSync\(\(\) => setWidth\(w\)\)\s*frame = requestAnimationFrame\(\(\) => ro\.observe\(el\)\)/.test(name)
    && /=== now\.wrapped\) return setWidth\(w\)/.test(name) && /useMemo\(\(\) => wrapped\.split\('\\n'\), \[wrapped\]\)/.test(name))
  // the box's width at the window's width as the CSS gives it (./dotNameBox.ts); scripts/verify/dot-name-box.ts checks the wraps
  assert('shell: DotName\'s first wrap is at its box\'s CSS width for the window\'s width from media queries (no layout read, no innerWidth), so a name that wraps on a phone has its lines in the first commit',
    /useState\(\(\) => typeof matchMedia === 'undefined' \? 0 : boxWidth\(at, mediaWidth\(\)\)\)/.test(name)
    && !LAYOUT_READ.test(name.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '').replace(/new ResizeObserver\([\s\S]*?\n {4}\}\)/, '')))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  shellLayoutChecks(assert)
  done('shell layout checks passed')
}
