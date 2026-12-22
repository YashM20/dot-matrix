/**
 * DotName's first wrap is the wrap of its real box (#794). Its first render guesses the box's width from the window's
 * (src/components/dotNameBox.ts): it guessed the window's own width, wider than a card page's rail, so six card names
 * took one line in a phone's first paint and two after it (CLS 0.011 on /widget/retail-analytics/ at 412 px), and 27
 * took one line in a desktop's 332 px rail (pond-waterfall's CLS 0.011).
 * - The numbers the guess uses are the CSS's own: read back here from src/tokens.css, the shell's frame and the card
 *   page's grid and rail.
 * - From those, the real box at every window width from 320 to 1920 px: the frame's content box for a title, the rail's
 *   `h1` for a card name. Every board, category, ALL, ABOUT and card name gets the same first wrap there as its box gives
 *   (`nameLines`), at the box's exact width and rounded down (`clientWidth`).
 * - A desktop rail that scrolls (a classic scrollbar, up to 17 px) wraps no card name differently.
 * - The check catches the old guess (the window's width) on the six phone names.
 * - The window's width comes from media queries, exact at every width.
 *
 *   pnpm exec tsx scripts/verify/dot-name-box.ts
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { nameLines } from '../../src/components/dotNameLines'
import { BOX_CSS, boxWidth, mediaWidth, type NameBox } from '../../src/components/dotNameBox'
import { builtNames } from './dot-name'
import { BOARD_PITCH } from '../site/board-head-html'

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), 'utf8')
/** The body of the first rule for `selector` that starts a line (`.wp-main {`), or of the block after `at`. */
function block(css: string, selector: string, from = 0): string {
  const i = css.indexOf(`\n${selector} {`, from)
  return i < 0 ? '' : css.slice(css.indexOf('{', i) + 1, css.indexOf('}', i))
}
const px = (v: string | undefined) => v === undefined ? NaN : v.endsWith('rem') ? parseFloat(v) * 16 : parseFloat(v)

/** The box numbers as the CSS writes them; NaN where a rule moved. */
export function cssBox(): Record<keyof typeof BOX_CSS, number> {
  const tokens = read('src/tokens.css'), chrome = read('src/site/app/chrome.css')
  const frame = read('src/components/widget/WidgetPage-frame.css'), widths = read('src/components/widget/WidgetPage-widths.css')
  const token = (name: string) => new RegExp(`--${name}:\\s*([^;]+);`).exec(tokens)?.[1].trim()
  const space = (v: string | undefined) => px(/^var\(--(space-\d+)\)$/.exec(v ?? '')?.[1] ? token(/^var\(--(space-\d+)\)$/.exec(v!)![1]) : v)
  const pad = /^clamp\((\d+)px,\s*([\d.]+)vw,\s*(\d+)px\)$/.exec(token('frame-pad') ?? '')
  const shell = block(chrome, '.shell'), main = block(frame, '.wp-main'), rail = block(frame, '.wp-rail')
  const cols = /grid-template-columns:\s*minmax\(0, 1fr\) minmax\((\d+)px, (\d+)px\)/.exec(main)
  const gap = /gap:\s*\S+ (var\(--space-\d+\))/.exec(main)?.[1]
  // the one-column layout: the media query that gives .wp-main one column
  const phone = /@media \(max-width: (\d+)px\) \{\s*\.wp-main \{\s*grid-template-columns: minmax\(0, 1fr\)\s*\}/.exec(widths)
  const shellOk = /max-width:\s*var\(--frame-max\)/.test(shell) && /padding:\s*\S+ var\(--frame-pad\) 0/.test(shell)
  return {
    padMin: shellOk && pad ? +pad[1] : NaN, padVw: pad ? +pad[2] / 100 : NaN, padMax: pad ? +pad[3] : NaN,
    frameMax: px(token('frame-max')),
    phoneMax: phone ? +phone[1] : NaN,
    railMin: cols ? +cols[1] : NaN, railMax: cols ? +cols[2] : NaN, railGap: space(gap),
    railPad: space(/padding:\s*([^;]+);/.exec(rail)?.[1].trim()),
  }
}

/** The box at a window `vw` px wide, as the CSS lays it out (the grid's fixed column takes its max before the 1fr). */
function realBox(css: Record<keyof typeof BOX_CSS, number>, box: NameBox, vw: number): number {
  const pad = Math.min(css.padMax, Math.max(css.padMin, css.padVw * vw)), frame = Math.min(vw, css.frameMax) - 2 * pad
  if (box === 'title') return frame
  return (vw <= css.phoneMax ? frame : Math.min(css.railMax, Math.max(css.railMin, frame - css.railGap))) - 2 * css.railPad
}

export function dotNameBoxChecks(assert: Assert): void {
  const css = cssBox(), off = (Object.keys(BOX_CSS) as (keyof typeof BOX_CSS)[]).filter(k => css[k] !== BOX_CSS[k])
  assert('dot name box: the numbers the first wrap uses are the CSS\'s own (frame pad, frame max, the card grid\'s rail column, gap and padding, the phone width)',
    !off.length, off.map(k => `${k}: ${BOX_CSS[k]} in dotNameBox.ts, ${css[k]} in the CSS`).join(', '))

  // nameLines depends on the width only through its cell count: one wrap per name and count
  const memo = new Map<string, string>()
  const lines = (upper: string, w: number, pitch: number) => {
    const k = `${upper}|${pitch}|${Math.floor(w / pitch)}`
    let v = memo.get(k)
    if (v === undefined) memo.set(k, v = nameLines(upper, w, pitch).join('\n'))
    return v
  }
  const names = builtNames().map(([n, p]) => ({ upper: n.toUpperCase(), pitch: p, box: (p === BOARD_PITCH ? 'title' : 'rail') as NameBox }))
  const wrong: string[] = [], old: string[] = []
  for (let vw = 320; vw <= 1920; vw++) for (const { upper, pitch, box } of names) {
    const real = realBox(css, box, vw), first = lines(upper, boxWidth(box, vw), pitch)
    if (first !== lines(upper, real, pitch) || first !== lines(upper, Math.floor(real), pitch)) wrong.push(`${upper}@${vw}px`)
    if (vw === 412 && box === 'rail' && lines(upper, vw, pitch) !== lines(upper, real, pitch)) old.push(upper)
  }
  assert(`dot name box: every name's first wrap is its real box's wrap at every window width from 320 to 1920 px (${names.length} names)`, !wrong.length, `${wrong.length} off: ${wrong.slice(0, 6).join(', ')}`)
  assert('dot name box: the check catches the window\'s own width as the guess (six card names at 412 px)', old.length === 6, old.join(', '))

  // a desktop rail that scrolls: a classic scrollbar takes up to 17 px of it
  const rail = realBox(css, 'rail', 1350), bar = names.filter(n => n.box === 'rail' && [15, 17].some(s => lines(n.upper, rail - s, n.pitch) !== lines(n.upper, rail, n.pitch)))
  assert('dot name box: a desktop rail with a scrollbar wraps every card name as one without', !bar.length, bar.map(n => n.upper).join(', '))

  const media = [0, 1, 320, 411, 412, 760, 761, 1350, 4095, 5000].filter(w => mediaWidth(q => ({ matches: w >= +/min-width: (\d+)px/.exec(q)![1] })) !== Math.min(w, 4096))
  assert('dot name box: the window\'s width from media queries is exact', !media.length, media.join(', '))
  assert('dot name box: DotName guesses from media queries, never innerWidth, and the card rail names its box',
    /boxWidth\(at, mediaWidth\(\)\)/.test(read('src/components/DotName.tsx')) && read('src/components/widget/CardRail.tsx').includes('box="rail"'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  dotNameBoxChecks(assert)
  done('dot name box checks passed')
}
