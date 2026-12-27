/**
 * CSS token lint (docs/LAYOUT-THEME-PLAN.md §1b "Consistency rules", §6). Every stylesheet under src/ uses token
 * names from src/tokens.css for colour, spacing, type size, radius, duration, stacking, tap size, tracking, line
 * height and easing; raw literals live only there.
 *
 *   npx tsx scripts/site/css-tokens.ts             → list violations, exit 1 if any (or if an allowlist entry is stale)
 *   npx tsx scripts/site/css-tokens.ts --summary   → also print literal counts per category for every file
 *
 * What counts as a literal:
 *   colour   hex, rgb()/hsl()/oklch()/lab()/lch()/hwb()/color(), named colours: in any declaration, custom properties
 *            included. `color-mix(in srgb, var(--role) N%, transparent)` is the way to write an alpha variant.
 *   spacing  px/rem in margin*, padding*, gap, row-gap, column-gap, scroll-margin*, scroll-padding*. 0 and 1px (a
 *            hairline overlap) are fine; em is typographic rhythm and fine. Sizes and offsets (width, top, inset)
 *            are geometry, not spacing, and are not checked.
 *   type     px/rem in font-size and in the size slot of the `font` shorthand (line-height after `/`: see leading).
 *   radius   px/rem in border-*radius; % (circles, glass) is fine.
 *   duration non-zero s/ms in transition* and animation*.
 *   z-index  anything but a --z-* token (`var(--z-sheet)`, or `calc(var(--z-sheet) + 2)` for a layer one step over
 *            its neighbour), auto, 0 or -1.
 *   tap      a raw 44px anywhere, custom properties included: tap sizes are var(--tap) (and var(--tap-min), 24 px).
 *   tracking anything but a var() in letter-spacing: var(--track-*); 0, normal and inherit are fine.
 *   leading  anything but a var() in line-height and in the `font` shorthand after `/`: var(--lh-*), or a size token
 *            (var(--tap)) for a box one line tall; 0, 1, normal and inherit are fine.
 *   easing   an easing keyword or function (ease-out, linear, cubic-bezier(), steps()) in transition* or animation*,
 *            and a transition or animation shorthand part with a non-zero duration and no var(--ease*). A
 *            `transition-duration` longhand is not checked: its rule, or the chrome base rule, sets the curve.
 *            The editor (src/components/editor/editor-*.css, MAKE behind a flag) skips these three for now (#355).
 *
 * Consistency rules (docs/LAYOUT-THEME-PLAN.md §1b, §1c #15, §6; DESIGN.md › Chrome states):
 *   four-state  every selector with `:hover` has the same selector with `:active` and with `:focus-visible` (or
 *               `:focus-within`, `:has(:focus-visible)`) in the same stylesheet. Hover resets inside
 *               `@media (hover: none)` are exempt. A scrollbar part
 *               (`::-webkit-scrollbar-thumb:hover`) takes no focus and needs only its `:active` twin.
 *   glow        `var(--glow…)` (the one signature effect) only on active, focus and live selectors.
 *   outline     no `outline: none` / `outline: 0` without a replacement (allowlist it with the reason).
 *   transition  no `transition: all` (name the properties).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const ROOT = 'src'
/** The token block(s): the only files allowed to hold raw values. */
// themes.css is the generated per-theme role table (scripts/site/theme.ts --write)
const TOKEN_FILES = new Set(['src/tokens.css', 'src/site/theme/themes.css'])
/** Intentional exceptions: file + a substring of `prop: value`, with the reason. Keep it short. */
const ALLOW: { file: string; has: string; why: string }[] = [
  { file: 'src/components/layer/time.css', has: 'xr-flash 1.2s', why: 'X-RAY outline flash: a one-shot effect, not chrome motion' },
  { file: 'src/site/app/skins.css', has: 'skin-nixie-flicker 5.3s', why: 'nixie flicker loop period: display physics' },
  { file: 'src/site/app/skins.css', has: 'animation-duration: 1ms', why: 'reduced motion: jump to the end state but still fire animationend' },
  { file: 'src/components/xray/inspector.css', has: 'padding-bottom: min(42dvh, 400px)', why: 'room for the pinned canvas: mirrors its height cap, not rhythm' },
  { file: 'src/site/app/skins.css', has: 'grid-template-columns: 4px 44px 1fr', why: 'the skin menu swatch column: a preview width, not a tap target' },
  { file: 'src/components/editor/editor-extras.css', has: 'grid-template-columns: 44px 1fr', why: 'the score list number column: a text width, not a tap target' },
  { file: 'src/index.css', has: 'letter-spacing: .18px', why: "the page's base tracking (.01em of the 18 px body): every element inherits it as a length" },
  { file: 'src/index.css', has: 'font: var(--fs-lead-18)/145%', why: 'the body line is a length (26 px) that text setting only a size inherits; a factor would move every such line' },
  { file: 'src/site/app/chrome.css', has: 'letter-spacing: -.095em', why: 'the hero heading: display numerals set tight, one of a kind' },
  { file: 'src/site/app/chrome.css', has: 'font: 500 var(--fs-h1-hero)/.86', why: 'the hero heading: display numerals set tight, one of a kind' },
  { file: 'src/essay/essay.css', has: 'font: var(--fs-label-12)/1.9', why: 'the contents list: the row pitch spaces the links as targets, not as reading rhythm' },
  { file: 'src/components/dwitter/CodeEditor.css', has: 'font: var(--fs-label-12)/18px', why: 'the code editor: the textarea and its highlight mirror share one pixel row height' },
  { file: 'src/site/app/tips.css', has: 'font: 500 var(--fs-label-12)/22px', why: 'the tooltip bubble: its line height is its height' },
  { file: 'src/components/CardRow.css', has: 'line-height: 18px', why: 'the card row tooltip bubble: its line height is its height' },
  { file: 'src/components/layer/palette.css', has: 'calc(var(--d) * 8) / calc(var(--d) * 9)', why: "the shell: text sits on the screen's dot grid, one row = 9 dots" },
  { file: 'src/components/layer/palette.css', has: 'letter-spacing: calc(var(--d) * 6 - 1ch)', why: "the shell: one character = 6 dots of the screen's grid" },
  { file: 'src/site/mobile/phone.css', has: 'animation: strip-fade linear', why: 'scroll-driven: progress follows the scroll 1:1' },
  { file: 'src/components/layer/sheet.css', has: 'animation: sheet-scrim linear', why: 'scroll-driven: progress follows the scroll 1:1' },
  { file: 'src/components/waitSign.css', has: 'animation: wait-pulse .9s ease-in-out 300ms', why: 'the loading sign: a slow pulse, and its wait is SIGN_MS in waitSign.ts (scripts/verify/wait-sign.ts)' },
  { file: 'src/components/waitSign.css', has: 'animation-delay: var(--wait-in, 100ms)', why: "the loading sign: the rest of SIGN_MS after waitSign.ts's lead (scripts/verify/wait-sign.ts)" },
]
/** Stylesheets that skip tracking, leading and easing for now: the editor's parts (MAKE, behind a flag) follow later (#355). */
const LATER = new Set(['frame', 'canvas', 'phone', 'select', 'extras'].map(p => `src/components/editor/editor-${p}.css`))

type Cat = 'colour' | 'spacing' | 'type' | 'radius' | 'duration' | 'z-index' | 'tap' | 'tracking' | 'leading' | 'easing'
const RHYTHM: Cat[] = ['tracking', 'leading', 'easing']
const NAMED = /\b(white|black|red|green|blue|gray|grey|silver|orange|yellow|purple|pink|navy|teal|maroon|olive|lime|aqua|fuchsia)\b/i
const COLOUR = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch|hwb|color)\(/i
const LEN = /(?<![\w.-])-?\d*\.?\d+(px|rem)\b/g
const SPACE = /^(margin|padding|gap$|row-gap$|column-gap$|scroll-margin|scroll-padding)/
const Z_OK = /^(auto|0|-1|var\(--z-[\w-]+\)|calc\(var\(--z-[\w-]+\) [+-] \d+\))$/
const TAP = /(?<![\w.-])44px\b/
const COLOUR_PROPS = /^(--|color$|background|border|outline|box-shadow|text-shadow|fill$|stroke$|accent-color$|caret-color$|text-decoration|column-rule|mask|-webkit-mask|filter$|scrollbar-color$)/

function check(prop: string, value: string): Cat[] {
  const out: Cat[] = []
  const v = value.replace(/url\([^)]*\)/g, '')
  if (COLOUR.test(v.replace(/color-mix\(/g, '')) || (COLOUR_PROPS.test(prop) && NAMED.test(v.replace(/var\([^)]*\)/g, '')))) out.push('colour')
  if (TAP.test(v)) out.push('tap')
  if (prop.startsWith('--')) return out
  if (prop === 'z-index' && !Z_OK.test(v.trim())) out.push('z-index')
  const lens = (s: string) => [...s.matchAll(LEN)].map(m => m[0]).filter(x => parseFloat(x) !== 0)
  if (SPACE.test(prop) && lens(v).some(x => !/^-?1px$/.test(x))) out.push('spacing')
  if (prop === 'font-size' && lens(v).length) out.push('type')
  if (prop === 'font' && lens(v.replace(/\/\s*[^\s,]+/g, '')).length) out.push('type')
  if (/radius$/.test(prop) && lens(v).length) out.push('radius')
  if (/^(transition|animation)/.test(prop) && [...v.matchAll(/(?<![\w.-])\d*\.?\d+m?s\b/g)].some(m => parseFloat(m[0]) !== 0)) out.push('duration')
  if (prop === 'letter-spacing' && !/^(0|normal|inherit)?$/.test(noVar(v))) out.push('tracking')
  const lh = prop === 'line-height' ? v : prop === 'font' ? fontLeading(v) : undefined
  if (lh !== undefined && !/^(0|1|normal|inherit)?$/.test(noVar(lh))) out.push('leading')
  if (/^(transition|animation)(-timing-function)?$/.test(prop) && easingOff(prop, v)) out.push('easing')
  return out
}

/** The value with a trailing !important and every var() (fallbacks and nesting included) removed. */
const noVar = (s: string) => { let t = s.replace(/!\s*important\s*$/i, ''), was; do { was = t; t = t.replace(/var\([^()]*\)/g, '') } while (t !== was); return t.trim() }
/** The `font` shorthand's line height: what follows the top-level `/`, a function read to its closing parenthesis. */
function fontLeading(v: string): string | undefined {
  let d = 0, i = 0
  for (; i < v.length && !(v[i] === '/' && !d); i++) d += v[i] === '(' ? 1 : v[i] === ')' ? -1 : 0
  if (i === v.length) return undefined
  let j = i + 1
  while (v[j] === ' ') j++
  let k = j
  for (d = 0; k < v.length && !(/\s/.test(v[k]) && !d); k++) d += v[k] === '(' ? 1 : v[k] === ')' ? -1 : 0
  return v.slice(j, k)
}
/** An easing keyword or function anywhere, or a shorthand part that moves with no var(--ease*): the browser's `ease`. */
function easingOff(prop: string, v: string): boolean {
  if (/cubic-bezier\(|steps\(|linear\(|(?<![\w-])(ease|ease-in|ease-out|ease-in-out|linear|step-start|step-end)(?![\w-])/.test(noVar(v))) return true
  if (prop.endsWith('-timing-function')) return noVar(v) !== ''
  return splitTop(v).some(part => {
    const dur = part.match(/var\(--dur-[\w-]+\)|(?<![\w.-])\d*\.?\d+m?s\b/)?.[0]
    const moves = dur !== undefined && dur !== 'var(--dur-in)' && !(/^[\d.]/.test(dur) && parseFloat(dur) === 0)
    return moves && !/var\(--ease[\w-]*\)/.test(part)
  })
}
/** Top-level comma split (keeps `calc(a, b)` whole). */
const splitTop = (s: string) => { const out: string[] = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur); cur = '' } else cur += ch } return [...out, cur] }
/** Regression cases for the rhythm checks, run every time: a mismatch fails the lint. */
const SELF: [string, string, Cat[]][] = [
  ['font', '500 var(--fs-label-12)/var(--lh-body, 1) var(--mono)', []],
  ['font', '500 var(--fs-label-12)/1.4 var(--mono)', ['leading']],
  ['font', '400 calc(var(--d) * 8) / calc(var(--d) * 9) var(--mono)', ['leading']],
  ['line-height', 'var(--lh-body) !important', []],
  ['letter-spacing', 'var(--track-caps, var(--track-wide)) !important', []],
  ['letter-spacing', '.14em', ['tracking']],
  ['transition-timing-function', 'var(--ease) !important', []],
  ['transition', 'color var(--dur-out)', ['easing']],
  ['transition', '--tip-on 0s var(--dur-tip)', []],
]
const selfFail = SELF.filter(([p, v, want]) => check(p, v).join() !== want.join())
for (const [p, v] of selfFail) console.log(`self-check failed: ${p}: ${v} → ${check(p, v).join() || 'no finding'}`)

const walk = (d: string): string[] => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p] })
const files = walk(ROOT).filter(f => f.endsWith('.css')).map(f => relative('.', f).replace(/\\/g, '/')).sort()
const summary = process.argv.includes('--summary')
const used = new Set<number>()
const counts: Record<string, Record<Cat, number>> = {}
let violations = 0

for (const file of files) {
  if (TOKEN_FILES.has(file)) continue
  // blank out comments but keep line numbers
  const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  const c = counts[file] = { colour: 0, spacing: 0, type: 0, radius: 0, duration: 0, 'z-index': 0, tap: 0, tracking: 0, leading: 0, easing: 0 }
  for (const m of src.matchAll(/(^|[{;\s])([a-z-]+|--[\w-]+)\s*:\s*([^;{}]+?)\s*(?=[;}])/g)) {
    const [, , prop, value] = m
    const cats = check(prop, value).filter(k => !LATER.has(file) || !RHYTHM.includes(k))
    if (!cats.length) continue
    const decl = `${prop}: ${value.replace(/\s+/g, ' ')}`
    const a = ALLOW.findIndex(e => e.file === file && decl.includes(e.has))
    if (a >= 0) { used.add(a); continue }
    const line = src.slice(0, m.index! + m[1].length).split('\n').length
    for (const k of cats) c[k]++
    violations++
    console.log(`${file}:${line}  ${cats.join('+')}  ${decl.slice(0, 120)}`)
  }
}
const stale = ALLOW.filter((_, i) => !used.has(i))
for (const e of stale) console.log(`stale allowlist entry: ${e.file} "${e.has}"`)
if (summary) for (const [f, c] of Object.entries(counts)) console.log(`  ${f.padEnd(40)} ${Object.entries(c).map(([k, n]) => `${k} ${n}`).join('  ')}`)
console.log(`css tokens: ${violations} raw literal(s) in ${files.length - TOKEN_FILES.size} stylesheets, allowlist ${ALLOW.length} (${stale.length} stale)`)

// ── consistency rules ────────────────────────────────────────────────────────────────────────────────────────────
/** `outline: none` with a replacement elsewhere: file + selector substring, with the reason. */
const OUTLINE_OK: { file: string; sel: string; why: string }[] = [
  { file: 'src/site/app/input.css', sel: '.dot-a11y-ctl', why: 'in-card controls: the card draws focus as marching dots (DESIGN.md › Interaction)' },
  { file: 'src/essay/essay.css', sel: '.dot-a11y-ctl', why: 'in-card controls: the card draws focus as marching dots' },
  { file: 'src/components/dwitter/CodeEditor.css', sel: '.dw-code textarea', why: 'the editor box shows focus: .dw-editor:focus-within' },
  { file: 'src/components/layer/palette.css', sel: '.pal-input', why: 'the field row shows focus: .pal-field:focus-within' },
  { file: 'src/components/editor/editor-canvas.css', sel: '.ed-viewport', why: 'the canvas shows focus: .ed-viewport:focus-visible' },
  { file: 'src/components/editor/editor-canvas.css', sel: '.ed-field input:focus', why: 'fields show focus with the accent border' },
  { file: 'src/components/game/hive.css', sel: '.hive-screen', why: 'the full-screen game owns the screen; it has no other focus target' },
  { file: 'src/site/skip-link.css', sel: '#main:focus', why: 'not a control: the skip link focuses the page body only to start the Tab order there' },
]
/** Selectors where the glow may appear: active, selected, pressed, open, focus, live. */
const LIVE_SEL = /:active|:focus|:checked|\[aria-(pressed|selected|checked|expanded|current)|\[open\]|\[data-engaged\]|\.selected\b|\.on\b|--sel\b|--engaged\b|--live\b|\.live\b|\.busy\b/
/** Top-level comma split (keeps `:is(a, b)` whole). */
const splitSel = (s: string) => { const out: string[] = []; let d = 0, cur = ''; for (const ch of s) { if (ch === '(') d++; if (ch === ')') d--; if (ch === ',' && !d) { out.push(cur.trim()); cur = '' } else cur += ch } if (cur.trim()) out.push(cur.trim()); return out }
const norm = (s: string) => s.replace(/\s+/g, ' ').replace(/\s*([>+~,])\s*/g, '$1').trim()
interface Rule { sels: string[]; body: string; line: number; media: string }
function rules(src: string): Rule[] {
  const out: Rule[] = [], stack: { at: string; kind: 'at' | 'kf' | 'style' }[] = []
  let start = 0
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (ch === '{') {
      const prelude = src.slice(start, i).trim(), top = stack[stack.length - 1]
      if (prelude.startsWith('@')) stack.push({ at: prelude, kind: /^@(-\w+-)?keyframes/.test(prelude) ? 'kf' : 'at' })
      else if (top?.kind === 'kf') stack.push({ at: '', kind: 'kf' })
      else {
        const end = src.indexOf('}', i)
        out.push({ sels: splitSel(prelude), body: src.slice(i + 1, end), line: src.slice(0, i).split('\n').length, media: stack.map(s => s.at).join(' ') })
        i = end; start = end + 1; continue
      }
      start = i + 1
    } else if (ch === '}') { stack.pop(); start = i + 1 } else if (ch === ';' && !stack.length) start = i + 1
  }
  return out
}
let consistency = 0
const usedOutline = new Set<number>()
const fail = (file: string, line: number, what: string) => { consistency++; console.log(`${file}:${line}  ${what}`) }
for (const file of files) {
  if (TOKEN_FILES.has(file)) continue
  const src = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, m => m.replace(/[^\n]/g, ' '))
  const rs = rules(src), have = new Set(rs.flatMap(r => r.sels.map(norm)))
  for (const r of rs) {
    for (const sel of r.sels) {
      // a selector that already names all three states (`:is(:hover, :active, :focus-visible)`) is its own twin
      if (sel.includes(':hover') && !(sel.includes(':active') && sel.includes(':focus-visible')) && !/hover:\s*none/.test(r.media)) {
        const s = norm(sel), act = s.replaceAll(':hover', ':active')
        const foc = [':focus-visible', ':focus-within', ':has(:focus-visible)'].map(f => s.replaceAll(':hover', f))
        // a scrollbar part (::-webkit-scrollbar-thumb) can't take focus: its pair is :active (the drag) only
        const part = /::-webkit-scrollbar/.test(s)
        const miss = [!have.has(act) && ':active', !part && !foc.some(f => have.has(f)) && ':focus-visible'].filter(Boolean)
        if (miss.length) fail(file, r.line, `four-state  "${s}" has no ${miss.join(' / ')} twin`)
      }
    }
    if (/var\(--glow/.test(r.body)) for (const sel of r.sels) if (!LIVE_SEL.test(sel)) fail(file, r.line, `glow  "${norm(sel)}" is not an active / focus / live selector`)
    if (/(^|;)\s*outline(-style)?\s*:\s*(none|0)\s*(;|$)/m.test(r.body)) {
      const ok = OUTLINE_OK.findIndex(e => e.file === file && r.sels.some(s => s.includes(e.sel)))
      if (ok >= 0) usedOutline.add(ok); else fail(file, r.line, `outline  "${r.sels.map(norm).join(', ')}" removes the focus outline with no replacement`)
    }
    if (/(^|;)\s*transition(-property)?\s*:\s*all\b/m.test(r.body)) fail(file, r.line, `transition  "${r.sels.map(norm).join(', ')}" uses transition: all`)
  }
}
const staleOutline = OUTLINE_OK.filter((_, i) => !usedOutline.has(i))
for (const e of staleOutline) console.log(`stale outline allowlist entry: ${e.file} "${e.sel}"`)
console.log(`css consistency: ${consistency} issue(s) (four-state, glow, outline, transition), outline allowlist ${OUTLINE_OK.length} (${staleOutline.length} stale)`)
process.exit(violations || selfFail.length || stale.length || consistency || staleOutline.length ? 1 : 0)
