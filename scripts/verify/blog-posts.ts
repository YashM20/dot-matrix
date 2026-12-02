/**
 * Blog post checks for `pnpm verify` (#77): every live figure a markdown post asks for can load. A `card` note names a
 * card the blog's table knows (`src/blog/cards.ts`), a `program` note is followed by its code block and that program
 * compiles (with the noise pack, as the figure loads it) and draws values in 0..1, every listed markdown post has its
 * file, a post behind a release flag stays out of the list while the flag is off, and the essay CSS (the blog's too) hides
 * the native range thumbs of card controls. On its own:
 * `npx tsx scripts/verify/blog-posts.ts`.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import '../../src/engine/noise/ir'
import { compileUntrusted } from '../../src/engine/ir'
import { parse } from '../../src/blog/markdown'
import { POSTS } from '../../src/blog/posts'
import { knowsCard } from '../../src/blog/cards'
import { flag } from '../../src/site/flags'
import { checker, type Assert } from '../lib/check'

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

  const missing = POSTS.filter(p => p.kind === 'md' && !existsSync(`${DIR}/${p.slug}.md`)).map(p => p.slug)
  assert('blog: every markdown post in the list has its file', !missing.length, missing.join(', '))
  const guides = POSTS.filter(p => p.guide).map(p => p.slug)
  assert('blog: the cookbook and the boards guide are listed as guides', guides.includes('field-ir-cookbook') && guides.includes('behind-the-boards'), guides.join(', '))
  // the program figures carry an xy pointer control: without these rules Chrome draws its two range thumbs over the card
  const css = readFileSync('src/essay/essay.css', 'utf8'), rule = (sel: string) => css.split(sel)[1]?.split('}')[0] ?? ''
  assert('blog: essay.css hides the range thumbs of card controls (no native thumbs over a FigIR card)',
    ['.dot-a11y-ctl::-webkit-slider-thumb', '.dot-a11y-ctl::-moz-range-thumb'].every(sel => /width:\s*0/.test(rule(sel))))
  const gated = POSTS.filter(p => p.flag && !flag(p.flag)).map(p => p.slug)
  assert(`blog: a post behind a flag that is off stays out of the list (MAKE is ${flag('make') ? 'on' : 'off'} here)`, !gated.length && POSTS.some(p => p.slug === 'make-your-first-card') === flag('make'), gated.join(', '))
}

if (/[\\/]verify[\\/]blog-posts\.ts$/.test(process.argv[1] ?? '')) { const c = checker('blog'); blogPostChecks(c.assert); c.done('blog: all checks passed') }
