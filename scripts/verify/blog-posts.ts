/**
 * Blog post checks for `pnpm verify` (#77): every live figure a markdown post asks for can load. A `card` note names a
 * card the blog's table knows (`src/blog/cards.ts`), a `program` note is followed by its code block and that program
 * compiles (with the noise pack, as the figure loads it) and draws values in 0..1, every listed markdown post has its
 * file, a post behind a release flag stays out of the list while the flag is off, and the essay CSS (the blog's too) hides
 * the native range thumbs of card controls, and the index shows every post's card as still PNGs of the recorded size,
 * drawn from the card's current golden (no live card on `/blog/`, #540), no two posts share a thumbnail, and the
 * faster-ci figures (#554) are wired and drawn inside their grids in glyphs the font has, wide and narrow (a phone's
 * layout) with no word over another, and hold their grid's ratio while they load. A post's chunks load after its first
 * paint, the essay waits on its own head with the lede, and post pages preload their font (#644). On its own:
 * `npx tsx scripts/verify/blog-posts.ts`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import '../../src/engine/noise/ir'
import { compileUntrusted } from '../../src/engine/ir'
import { parse } from '../../src/blog/markdown'
import { ALL_POSTS, ESSAY_SLUG, groupedPosts, nextRead, POSTS, READ_NEXT } from '../../src/blog/posts'
import { blogIndexBody } from '../site/seo-html'
import { boardIds } from '../../src/widgets/manifest'
import { THUMBS } from '../../src/blog/thumbs'
import { goldenOf } from '../lib/golden-of'
import { knowsCard } from '../../src/blog/cards'
import { flag } from '../../src/site/flags'
import { checker, type Assert } from '../lib/check'
import { CI_FIGURES } from '../../src/blog/ci-figures'
import { CI_SHAPES, NARROW_BELOW, type CiFigureId } from '../../src/blog/ci-shapes'
import { figureBody } from '../../src/blog/figures'
import { textSize } from '../../src/engine/layout'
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
  // #692: the index reads as four groups, each a heading with an id the jump row under the lede links, in the app and in
  // the static HTML a crawler or a visitor with no script gets (scripts/site/seo-html.ts)
  const groups = groupedPosts(ALL_POSTS), slugsOf = (id: string) => groups.find(g => g.id === id)?.posts.map(p => p.slug).join() ?? ''
  assert('blog: the index groups are ESSAY, TUTORIALS, NOTES and GUIDES in that order, and every post sits in exactly one',
    groups.map(g => g.id).join() === 'essay,tutorials,notes,guides' && groups.reduce((n, g) => n + g.posts.length, 0) === ALL_POSTS.length
      && slugsOf('essay') === ESSAY_SLUG && slugsOf('tutorials') === 'build-your-own-dot-engine,a-tiny-language-for-dots,living-matter'
      && slugsOf('notes') === 'faster-ci,card-pages-in-under-a-second', groups.map(g => `${g.id}: ${g.posts.map(p => p.slug).join(' ')}`).join('; '))
  const index = blogIndexBody(), shown = groupedPosts()
  const row = /<nav aria-label="Kinds of post">(.*?)<\/nav>/.exec(index)?.[1] ?? ''
  const rowLinks = [...row.matchAll(/<a href="#([a-z]+)">([A-Z]+)<\/a>/g)].map(m => `${m[1]}:${m[2]}`)
  const noHeading = shown.filter(g => !index.includes(`<section id="${g.id}" aria-labelledby="${g.id}-h"><h2 id="${g.id}-h">${g.label}</h2>`)).map(g => g.id)
  assert('blog: the static index HTML has the jump row (#essay, #tutorials, #notes, #guides) before the lists, and each group under its heading with that id',
    rowLinks.join() === 'essay:ESSAY,tutorials:TUTORIALS,notes:NOTES,guides:GUIDES' && index.indexOf('Kinds of post') < index.indexOf('<section') && !noHeading.length,
    `row ${rowLinks.join(' ')}; no heading for ${noHeading.join(', ') || 'none'}`)
  const app = readFileSync('src/blog/Blog.tsx', 'utf8')
  assert('blog: the app index renders the same jump row and group ids from groupedPosts() (Blog.tsx)',
    app.includes('<JumpRow groups={groups} />') && app.includes('id={g.id} aria-labelledby={`${g.id}-h`}') && app.includes('href={`#${g.id}`}'))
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
  // #554: the faster-ci post once reused the engine tutorial's clock; each post has a picture of its own
  const thumbs = ALL_POSTS.map(p => p.thumb), shared = ALL_POSTS.filter((p, i) => thumbs.indexOf(p.thumb) !== i).map(p => `${p.slug} (${p.thumb})`)
  assert('blog: no two posts share an index thumbnail', !shared.length, shared.join(', '))
  // the faster-ci figures: each diagram note has its figure and its loading box in figures.tsx, and each figure, wide
  // and narrow, keeps its dots on the grid and its words inside it, none on top of another
  const ciNotes = parse(readFileSync(`${DIR}/faster-ci.md`, 'utf8')).flatMap(b => (b.t === 'visual' && b.kind === 'diagram' ? [b.what] : []))
  const offGrid: string[] = [], overlap: string[] = []
  for (const [id, make] of Object.entries(CI_FIGURES)) for (const narrow of [false, true]) {
    const { grid, layers, label } = make(narrow), at = `${id}${narrow ? ' (narrow)' : ''}`, boxes: [string, number, number, number, number][] = []
    if (!label) offGrid.push(`${at}: no label`)
    for (const l of layers) {
      const out = (l.sites ?? []).filter(([x, y]) => x < 0 || y < 0 || x > grid.cols - 1 || y > grid.rows - 1)
      if (out.length) offGrid.push(`${at}: ${out.length} sites off the ${grid.cols}×${grid.rows} grid`)
      const text = (l.field as { text?: string }).text, gone = text ? [...text.toUpperCase()].filter(ch => !bitmapFont[ch]) : []
      if (gone.length) offGrid.push(`${at}: "${text}" has no glyph for ${gone.join('')}`)
      const from = (l.field as { from?: { gen: string; args: unknown[] } }).from
      if (from?.gen !== 'text') continue
      const [str, col, row, o] = from.args as [string, number, number, { align?: string } | undefined], [w, h] = textSize(str)
      const left = o?.align === 'center' ? Math.round(col - w / 2) : o?.align === 'right' ? col - w + 1 : col
      if (left < 0 || row < 0 || left + w > grid.cols || row + h > grid.rows) offGrid.push(`${at}: "${str}" runs off the ${grid.cols}×${grid.rows} grid`)
      for (const [s2, l2, r2, x2, y2] of boxes) if (left <= x2 && l2 <= left + w - 1 && row <= y2 && r2 <= row + h - 1) overlap.push(`${at}: "${str}" on "${s2}"`)
      boxes.push([str, left, row, left + w - 1, row + h - 1])
    }
  }
  assert('blog: every faster-ci diagram note has its CI figure and loading box wired in figures.tsx, drawn wide and narrow on its grid in glyphs the font has',
    ciNotes.length === 3 && ciNotes.every(w => w in CI_FIGURES && w in CI_SHAPES && figureBody(w)) && readFileSync('src/blog/Doc.tsx', 'utf8').includes('wait={figureWait(b.what, b.src)}') && !offGrid.length, [...ciNotes, ...offGrid].join('; '))
  assert("blog: no two words of a faster-ci figure overlap, wide or narrow (the narrow layout is a phone's, #554)", !overlap.length, overlap.join('; '))
  // the card-pages post (#654) draws its LCP chart with the same figure code, so the checks above cover its grid and words
  const lcpNotes = parse(readFileSync(`${DIR}/card-pages-in-under-a-second.md`, 'utf8')).flatMap(b => (b.t === 'visual' && b.kind === 'diagram' ? [b.what] : []))
  assert('blog: the card-pages post\'s diagram note is the lcp-by-pr figure, wired in figures.tsx with its loading box', lcpNotes.join() === 'lcp-by-pr' && !!figureBody('lcp-by-pr') && 'lcp-by-pr' in CI_SHAPES, lcpNotes.join('; '))
  // the box a figure holds while it loads is its grid's ratio, wide and narrow, so the page does not move when it draws
  const shapeOff = Object.entries(CI_FIGURES).flatMap(([id, make]) => (['wide', 'narrow'] as const).flatMap(k => {
    const { grid } = make(k === 'narrow'), want = CI_SHAPES[id as CiFigureId]?.[k]
    return want?.[0] === grid.cols && want[1] === grid.rows ? [] : [`${id} ${k}: ${grid.cols}×${grid.rows}, ci-shapes.ts says ${want?.join('×') ?? 'nothing'}`]
  }))
  assert("blog: each faster-ci figure's loading box (CI_SHAPES in ci-shapes.ts) has its grid's size, wide and narrow", !shapeOff.length && Object.keys(CI_SHAPES).length === Object.keys(CI_FIGURES).length, shapeOff.join('; '))
  // the narrow layout's switch: FigCi measures the stage against NARROW_BELOW, blog.css flips the box's ratio at the same width
  const blogCss = readFileSync('src/blog/blog.css', 'utf8')
  assert(`blog: blog.css flips the faster-ci box to its narrow ratio at NARROW_BELOW (${NARROW_BELOW}px), where FigCi draws the narrow layout`,
    blogCss.includes(`@container ci (width < ${NARROW_BELOW}px) { .ci-stage { aspect-ratio: var(--ci-narrow) } }`) && /\.ci-panel \{ container: ci \/ inline-size \}/.test(blogCss))
  // the social card and hero (scripts/og-blog.ts) for every post, flagged ones too, so a flagged post's link previews
  // are ready the day its flag goes on (og-blog.ts once drew only the posts the build shows, #554)
  const alts = JSON.parse(readFileSync('public/og/blog/alt.json', 'utf8')) as Record<string, { hero?: string; social?: string }>
  const noArt = ALL_POSTS.map(p => p.slug)
    .filter(s => !existsSync(`public/og/blog/${s}-social.png`) || !existsSync(`public/og/blog/${s}-hero.png`) || !alts[s]?.social || !alts[s]?.hero)
  assert('blog: every post, flagged ones too, has a social image and hero with alt text in public/og/blog (add the post to ART in scripts/og-blog.ts, then run it)', !noArt.length, noArt.join(', '))
  // a post's hero rides in its HTML (scripts/site/post-top-html.ts, #779), so it is a palette PNG (colour type 3) under 12 kB
  const heavy = ALL_POSTS.map(p => `public/og/blog/${p.slug}-hero.png`).filter(f => existsSync(f)).map(f => ({ f, b: readFileSync(f) })).filter(({ b }) => b[25] !== 3 || b.length > 12 * 1024)
  assert('blog: every hero is a palette PNG under 12 kB, as the built post carries it in its HTML (#779)', !heavy.length, heavy.map(({ f, b }) => `${f} (type ${b[25]}, ${b.length} bytes)`).join(', '))
  // a post's top is on screen before its scripts start (#644, #803): the entry imports only its styles and two small modules
  // without React, and asks for the page and the post's body together after that wait
  const page = readFileSync('src/blog/Blog.tsx', 'utf8'), entry = readFileSync('src/blog/main.tsx', 'utf8')
  const statics = [...entry.matchAll(/^import (?!type)(?:.* from )?'([^']+)'/gm)].map(m => m[1]).filter(f => !f.endsWith('.css'))
  assert('blog: the entry fetches the page and the post\'s body together, once the built top is on screen (#803)',
    statics.join() === './load,./painted' && /builtTopPainted\(\)\.then\(\(\) => Promise\.all\(\[import\('\.\/app'\), loadBody\(path\)/.test(entry) && !/^import (?!type)/m.test(readFileSync('src/blog/load.ts', 'utf8')), statics.join(', '))
  // a post's live card warms its simulation up in slices, as on the boards (#778, #803): living-matter's pond ran it in one task
  assert('blog: a post\'s card passes its preset\'s `prepare` to the canvas (#803)', /<DotCanvas [^>]*prepare=\{preset\.prepare\}/.test(readFileSync('src/essay/ui/Card.tsx', 'utf8')))
  assert('blog: the essay waits on its own head with the lede, and draws the same head (#644)',
    /<EssayHead top=\{top\} art=\{false\}>/.test(page) && /<EssayHead top=\{nav\}>/.test(readFileSync('src/essay/Essay.tsx', 'utf8')) && readFileSync('src/essay/EssayHead.tsx', 'utf8').includes('<p className="lede">{ESSAY_LEDE.text}</p>'))
  assert('blog: every post page preloads its font with the HTML (#644)', /fill\(join\('blog', p\.slug, 'index\.html'\)[^\n]*\.\.\.fontPreload\]\)/.test(readFileSync('scripts/site/seo.ts', 'utf8')))
  const gated = POSTS.filter(p => p.flag && !flag(p.flag)).map(p => p.slug)
  assert(`blog: a post behind a flag that is off stays out of the list (MAKE is ${flag('make') ? 'on' : 'off'} here)`, !gated.length && POSTS.some(p => p.slug === 'make-your-first-card') === flag('make'), gated.join(', '))
}

if (/[\\/]verify[\\/]blog-posts\.ts$/.test(process.argv[1] ?? '')) { const c = checker('blog'); blogPostChecks(c.assert); c.done('blog: all checks passed') }
