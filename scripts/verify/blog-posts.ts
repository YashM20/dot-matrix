/**
 * Blog post checks for `pnpm verify` (#77): every live figure a markdown post asks for can load. A `card` note names a
 * card the blog's table knows (`src/blog/cards.ts`), a `program` note is followed by its code block and that program
 * compiles (with the noise pack, as the figure loads it) and draws values in 0..1, every listed markdown post has its
 * file, a post behind a release flag stays out of the list while the flag is off, and the essay CSS (the blog's too) hides
 * the native range thumbs of card controls, and the index shows every post's card as still PNGs of the recorded size,
 * drawn from the card's current golden (no live card on `/blog/`, #540), no two posts share a thumbnail, and the
 * faster-ci figures (#554) are wired and drawn inside their grids in glyphs the font has. On its own:
 * `npx tsx scripts/verify/blog-posts.ts`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import '../../src/engine/noise/ir'
import { compileUntrusted } from '../../src/engine/ir'
import { parse } from '../../src/blog/markdown'
import { ALL_POSTS, nextRead, POSTS, READ_NEXT } from '../../src/blog/posts'
import { boardIds } from '../../src/widgets/manifest'
import { THUMBS } from '../../src/blog/thumbs'
import { goldenOf } from '../lib/golden-of'
import { knowsCard } from '../../src/blog/cards'
import { flag } from '../../src/site/flags'
import { checker, type Assert } from '../lib/check'
import { CI_FIGURES } from '../../src/blog/ci-figures'
import { bitmapFont } from '../../src/engine/fields/bitmapFont'

const DIR = 'docs/blog'

/** A program's value range over a 24 × 24 sample at a few times; throws when it doesn't compile. */
function range(src: string): [number, number] {
  const p = compileUntrusted(src)
  let lo = Infinity, hi = -Infinity
  for (const t of [0, 1.7, 9.3]) {
    const f = p({ t })
    for (let i = 0; i < 24; i++) for (let j = 0; j < 24; j++) { const x = f(i / 23, j / 23); lo = Math.min(lo, x); hi = Math.max(hi, x) }
  }
  return [lo, hi]
}

export function blogPostChecks(assert: Assert) {
  const files = readdirSync(DIR).filter(f => f.endsWith('.md') && f !== 'README.md')
  const cards: string[] = [], programs: string[] = [], bad: string[] = []
  for (const file of files) {
    const blocks = parse(readFileSync(`${DIR}/${file}`, 'utf8'))
    blocks.forEach((b, i) => {
      if (b.t !== 'visual') return
      if (b.kind === 'card') { cards.push(b.what); if (!knowsCard(b.what)) bad.push(`${file}: card ${b.what} is not in src/blog/cards.ts`) }
      if (b.what !== 'program') return
      const next = blocks[i + 1]
      if (next?.t !== 'code') { bad.push(`${file}: a program note with no code block after it`); return }
      programs.push(next.text)
      try {
        const [lo, hi] = range(next.text)
        if (!(Number.isFinite(lo) && Number.isFinite(hi) && hi > lo && lo > -.5 && hi < 2)) bad.push(`${file}: program "${next.text.split('\n')[0]}" draws ${lo}..${hi}`)
      } catch (e) { bad.push(`${file}: program "${next.text.split('\n')[0]}" does not compile: ${(e as Error).message}`) }
    })
  }
  assert(`blog: ${cards.length} card figures name cards the blog loads, and ${programs.length} program figures compile and draw`, cards.length > 10 && programs.length >= 9 && !bad.length, bad.join('; '))

  // tables (#554), GFM rules: a header, a rule row (`-:` right, `:-:` centre, one dash is enough) and rows padded or
  // cut to the header; a pipe line with no rule under it, or a rule row with another cell count, stays a paragraph
  const t = parse('Intro\n\n| Check | Time | Note |\n|---|---:|:-:|\n| `verify` | 61 s | a | extra |\n| typecheck |\n\n| not a table |\nplain')
  const tb = t[1]
  assert('blog: a markdown table parses into its header, rows padded or cut to it, and left, right and centre columns; a lone pipe line stays text',
    t.length === 3 && tb?.t === 'table' && tb.head.length === 3 && tb.align.join() === 'left,right,center' && tb.rows.length === 2
      && tb.rows[0][0][0]?.t === 'code' && tb.rows.every(r => r.length === 3) && t[2]?.t === 'p', JSON.stringify(t).slice(0, 300))
  const one = parse('| a | b |\n|-|:-|\n| 1 | 2 |')[0], odd = parse('| a | b |\n|---|---|---|\n| 1 | 2 |')
  assert("blog: a one-dash rule row makes a table, and a rule row whose cell count differs from the header's makes none",
    one?.t === 'table' && one.align.join() === 'left,left' && odd.length === 1 && odd[0].t === 'p', JSON.stringify([one, odd]).slice(0, 300))

  const missing = POSTS.filter(p => p.kind === 'md' && !existsSync(`${DIR}/${p.slug}.md`)).map(p => p.slug)
  assert('blog: every markdown post in the list has its file', !missing.length, missing.join(', '))
  const guides = POSTS.filter(p => p.guide).map(p => p.slug)
  // #540 Phase B: `boards` is the one map of post to board, and every post has a next read
  const listed = ALL_POSTS.flatMap(p => p.boards ?? []), twice = listed.filter((b, i) => listed.indexOf(b) !== i), unknown = listed.filter(b => !boardIds.includes(b))
  assert("blog: each board in a post's boards is a real board, in one post at most", !twice.length && !unknown.length, [...twice, ...unknown].join(', '))
  const order = new Set(READ_NEXT), noNext = POSTS.filter(p => !order.has(p.slug) || nextRead(p.slug)?.slug === p.slug || (POSTS.length > 1 && !nextRead(p.slug)))
  assert('blog: every post is in the reading order and has another post to read next', order.size === ALL_POSTS.length && ALL_POSTS.every(p => order.has(p.slug)) && !noNext.length, noNext.map(p => p.slug).join(', '))
  assert('blog: the cookbook and the boards guide are listed as guides', guides.includes('field-ir-cookbook') && guides.includes('behind-the-boards'), guides.join(', '))
  // the program figures carry an xy pointer control: without these rules Chrome draws its two range thumbs over the card
  const css = readFileSync('src/essay/essay.css', 'utf8'), rule = (sel: string) => css.split(sel)[1]?.split('}')[0] ?? ''
  assert('blog: essay.css hides the range thumbs of card controls (no native thumbs over a FigIR card)',
    ['.dot-a11y-ctl::-webkit-slider-thumb', '.dot-a11y-ctl::-moz-range-thumb'].every(sel => /width:\s*0/.test(rule(sel))))
  // the index (#540): a picture per post, flagged ones too, in both schemes at full and half size, of the size the page
  // reserves; and drawn from the card as its golden stands now (a card change that moves its golden needs new pictures)
  const png = (f: string) => { const b = readFileSync(f); return `${b.readUInt32BE(16)},${b.readUInt32BE(20)}` }
  const noThumb: string[] = [], stale: string[] = []
  for (const card of new Set(ALL_POSTS.map(p => p.thumb))) {
    const t = THUMBS[card], half = t && [Math.floor(t.w / 2), Math.floor(t.h / 2)]
    const files = t ? ['dark', 'light'].flatMap(s => [[`${card}-${s}-${t.w}.png`, `${t.w},${t.h}`], [`${card}-${s}-${half![0]}.png`, half!.join()]]) : []
    if (!t || !t.alt || files.some(([f, size]) => !existsSync(`public/images/blog/${f}`) || png(`public/images/blog/${f}`) !== size)) noThumb.push(card)
    else if (goldenOf(t.board, card) !== t.golden) stale.push(`${card} (drawn from ${t.golden}, golden now ${goldenOf(t.board, card) ?? 'missing'})`)
  }
  assert('blog: every post has its index thumbnail, dark and light at full and half size, with the size and alt text in src/blog/thumbs.ts (run scripts/blog-thumbs.ts)', !noThumb.length, noThumb.join(', '))
  assert('blog: each index thumbnail was drawn from its card as the golden stands now (else run scripts/blog-thumbs.ts again)', !stale.length, stale.join('; '))
  assert('blog: the index shows still pictures, never live cards (Blog.tsx imports no LiveCard)', !/from '\.\/LiveCard'/.test(readFileSync('src/blog/Blog.tsx', 'utf8')))
  // #554: the faster-ci draft reused the engine tutorial's clock; each post has a picture of its own
  const thumbs = ALL_POSTS.map(p => p.thumb), shared = ALL_POSTS.filter((p, i) => thumbs.indexOf(p.thumb) !== i).map(p => `${p.slug} (${p.thumb})`)
  assert('blog: no two posts share an index thumbnail', !shared.length, shared.join(', '))
  // the faster-ci figures: each diagram note has its figure in figures.tsx, and each figure keeps its dots on the grid
  const ciNotes = parse(readFileSync(`${DIR}/faster-ci.md`, 'utf8')).flatMap(b => (b.t === 'visual' && b.kind === 'diagram' ? [b.what] : []))
  const figTsx = readFileSync('src/blog/figures.tsx', 'utf8'), offGrid: string[] = []
  for (const [id, make] of Object.entries(CI_FIGURES)) {
    const { grid, layers, label } = make()
    if (!label) offGrid.push(`${id}: no label`)
    for (const l of layers) {
      const out = (l.sites ?? []).filter(([x, y]) => x < 0 || y < 0 || x > grid.cols - 1 || y > grid.rows - 1)
      if (out.length) offGrid.push(`${id}: ${out.length} sites off the ${grid.cols}×${grid.rows} grid`)
      const text = (l.field as { text?: string }).text, gone = text ? [...text.toUpperCase()].filter(ch => !bitmapFont[ch]) : []
      if (gone.length) offGrid.push(`${id}: "${text}" has no glyph for ${gone.join('')}`)
    }
  }
  assert('blog: every faster-ci diagram note has its CI figure wired in figures.tsx, drawn on its grid in glyphs the font has',
    ciNotes.length === 3 && ciNotes.every(w => w in CI_FIGURES && figTsx.includes(`'${w}'`)) && !offGrid.length, [...ciNotes, ...offGrid].join('; '))
  const gated = POSTS.filter(p => p.flag && !flag(p.flag)).map(p => p.slug)
  assert(`blog: a post behind a flag that is off stays out of the list (MAKE is ${flag('make') ? 'on' : 'off'} here)`, !gated.length && POSTS.some(p => p.slug === 'make-your-first-card') === flag('make'), gated.join(', '))
}

if (/[\\/]verify[\\/]blog-posts\.ts$/.test(process.argv[1] ?? '')) { const c = checker('blog'); blogPostChecks(c.assert); c.done('blog: all checks passed') }
