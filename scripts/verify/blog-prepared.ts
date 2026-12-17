/**
 * Blog posts parsed at build time (#751): for every markdown post in docs/blog, the module the `blogPosts` plugin in
 * vite.config.ts serves (`postModule`, evaluated as the browser would) holds exactly the blocks `parse()` makes from
 * the same markdown, and each code block's `hl` decodes to exactly the tokens `highlight()` makes, so a post renders
 * as it did when the page parsed it. The page itself reads the prepared chunks and never the parser or highlighter.
 * On its own: `pnpm exec tsx scripts/verify/blog-prepared.ts`.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { isDeepStrictEqual } from 'node:util'
import { parse } from '../../src/blog/markdown'
import { highlight } from '../../src/blog/highlight'
import { postModule } from '../../src/blog/prepare'
import { decodeTokens, encodeTokens, type PostBlock } from '../../src/blog/prepared'
import { checker, type Assert } from '../lib/check'

const DIR = 'docs/blog'

/** The module's default export, evaluated as JavaScript (what the post's chunk holds); a module of any other shape throws. */
function run(code: string): PostBlock[] {
  const m = /^export default ([\s\S]*)$/.exec(code)
  if (!m) throw new Error(`blog-prepared: unexpected module shape: ${code.slice(0, 40)}`)
  return new Function(`return (${m[1]})`)() as PostBlock[]
}

export async function blogPreparedChecks(assert: Assert) {
  const posts = readdirSync(DIR).filter(f => f.endsWith('.md') && f !== 'README.md')
  const blocks: string[] = [], tokens: string[] = []
  let codeBlocks = 0
  for (const f of posts) {
    const md = readFileSync(`${DIR}/${f}`, 'utf8'), want = parse(md), got = run(postModule(md))
    // the blocks without `hl` are parse()'s, in order
    const bare = got.map(b => { if (b.t !== 'code') return b; const { hl: _, ...rest } = b; return rest })
    if (!isDeepStrictEqual(bare, want)) blocks.push(f)
    for (const b of got) {
      if (b.t !== 'code') continue
      codeBlocks++
      if (!isDeepStrictEqual(decodeTokens(b.text, b.hl), highlight(b.text, b.lang))) tokens.push(`${f} ${b.lang || 'text'}`)
    }
  }
  assert('blog-prepared: every post\'s build-time blocks equal parse() of its markdown', posts.length > 0 && !blocks.length, blocks.length ? blocks.join(', ') : `${posts.length} posts`)
  assert('blog-prepared: every code block\'s build-time colouring decodes to highlight()\'s tokens', codeBlocks > 0 && !tokens.length, tokens.length ? tokens.join(', ') : `${codeBlocks} blocks`)
  const sample = highlight('const a = 1 // one\nf(a)', 'ts')
  assert('blog-prepared: tokens survive encode and decode, and text past the colouring stays plain',
    isDeepStrictEqual(decodeTokens('const a = 1 // one\nf(a)', encodeTokens(sample)), sample) && isDeepStrictEqual(decodeTokens('ab', 'k1'), [{ k: 'k', s: 'a' }, { k: '', s: 'b' }]))
  const doc = readFileSync('src/blog/Doc.tsx', 'utf8') + readFileSync('src/blog/load.ts', 'utf8'), config = readFileSync('vite.config.ts', 'utf8')
  assert('blog-prepared: the post page loads the prepared chunks (?post) and imports neither parse() nor the highlighter',
    doc.includes("import.meta.glob<PostBlock[]>('../../docs/blog/*.md', { query: '?post'") && !/\bparse\(|from '\.\/highlight'|\?raw/.test(doc) && /plugins: \[[\s\S]*?\bblogPosts\(\)/.test(config))
}

if (/[\\/]verify[\\/]blog-prepared\.ts$/.test(process.argv[1] ?? '')) { const c = checker('blog-prepared'); await blogPreparedChecks(c.assert); c.done('blog-prepared: all checks passed') }
