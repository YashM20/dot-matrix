/**
 * Board intro checks for `pnpm verify` (#540 Phase B item 9): every board has an intro in `src/widgets/intros.ts`, 60 to
 * 150 words, with a related board that exists and a post that resolves (the post whose `boards` names the board, else
 * the essay; never one behind a flag). The board page (`src/components/BoardIntro.tsx`, rendered here to a string) and
 * the static block (`scripts/site/seo-html.ts`) show the same text and the same two links.
 * On its own: `node_modules/.bin/tsx scripts/verify/board-intros.ts`.
 */
import { pathToFileURL } from 'node:url'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { boardIntros, introPost } from '../../src/widgets/intros'
import { boardIds } from '../../src/widgets/manifest'
import { ALL_POSTS, ESSAY_SLUG, postFromPath, postPath } from '../../src/blog/posts'
import { BoardIntro } from '../../src/components/BoardIntro'
import { boardBody, esc } from '../site/seo-html'
import { checker, type Assert } from '../lib/check'

// tsx builds src/*.tsx here with the classic JSX runtime (the root tsconfig.json sets no `jsx`), which calls a global React
Object.assign(globalThis, { React })

export const MIN_WORDS = 60, MAX_WORDS = 150
/** Words as a reader counts them: runs with a letter or a digit ("5 × 7" is two, "×" is none). */
export const words = (s: string) => s.split(/\s+/).filter(w => /[\p{L}\p{N}]/u.test(w)).length

export function boardIntroChecks(assert: Assert) {
  const keys = Object.keys(boardIntros)
  const missing = boardIds.filter(id => !keys.includes(id)), stray = keys.filter(k => !boardIds.includes(k))
  assert(`intros: every board has one intro (${boardIds.length} boards), none for a board that doesn't exist`, !missing.length && !stray.length, [...missing, ...stray].join(', '))

  const counts = boardIds.map(id => [id, words(boardIntros[id as keyof typeof boardIntros]?.text ?? '')] as const)
  const out = counts.filter(([, n]) => n < MIN_WORDS || n > MAX_WORDS)
  const ns = counts.map(([, n]) => n)
  assert(`intros: each is ${MIN_WORDS} to ${MAX_WORDS} words`, !out.length, out.length ? out.map(([id, n]) => `${id} ${n}`).join(', ') : `${Math.min(...ns)} to ${Math.max(...ns)}`)
  const plain = keys.filter(k => /[<>\n]|https?:/.test(boardIntros[k as keyof typeof boardIntros].text))
  assert('intros: plain text in one paragraph (no markup, line breaks or bare URLs)', !plain.length, plain.join(', '))
  const texts = keys.map(k => boardIntros[k as keyof typeof boardIntros].text), twice = keys.filter((_, i) => texts.indexOf(texts[i]) !== i)
  assert('intros: no two boards share a text', !twice.length, twice.join(', '))

  const badRel = keys.filter(k => { const r = boardIntros[k as keyof typeof boardIntros].related; return r === k || !boardIds.includes(r) })
  assert('intros: each related board is another real board', !badRel.length, badRel.join(', '))

  // the post: the board's explaining post (posts.ts `boards`, the one map), else the essay; a page with no flag, so it opens for everyone
  const visible = ALL_POSTS.filter(p => !p.flag)
  const badPost: string[] = []
  let viaEssay = 0
  for (const id of boardIds) {
    const post = introPost(id, visible), owner = ALL_POSTS.find(p => p.boards?.includes(id))
    const want = owner && !owner.flag ? owner.slug : ESSAY_SLUG
    if (!post || post.slug !== want || post.flag || postFromPath(postPath(post.slug))?.slug !== post.slug) badPost.push(`${id} → ${post?.slug ?? 'none'} (want ${want})`)
    if (want === ESSAY_SLUG && !owner) viaEssay++
  }
  assert('intros: each links the post that explains its board, else the essay, at a path that opens it', !badPost.length, badPost.join('; ') || `${boardIds.length - viaEssay} by a post's boards, ${viaEssay} by the essay`)

  // the page and the static block: the same text and the same two links, from the one data file
  const differ: string[] = []
  for (const id of boardIds) {
    const intro = boardIntros[id as keyof typeof boardIntros], post = introPost(id)
    if (!intro || !post) continue
    const page = renderToStaticMarkup(React.createElement(BoardIntro, { id })), block = boardBody(id, [])
    const want = [esc(intro.text), `href="/${intro.related}/"`, `href="${postPath(post.slug)}"`]
    const lost = (html: string) => want.filter(w => !html.includes(w)).length
    if (lost(page) || lost(block)) differ.push(`${id}: page misses ${lost(page)}, static block misses ${lost(block)}`)
  }
  assert('intros: the board page and its static block show the same text, related board and post for every board', !differ.length, differ.slice(0, 3).join('; '))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  boardIntroChecks(assert)
  done('board intro checks passed')
}
