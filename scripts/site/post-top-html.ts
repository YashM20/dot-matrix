/**
 * A post's top in its built HTML (#779): the site bar, the trail, the post's line and the hero, rendered from the page's
 * own components (src/blog/PostTop.tsx, src/site/bar/SiteBar.tsx), and on the essay its title's box and lede, a phone's
 * largest text there (src/essay/EssayHead.tsx). The cookbook opens on a program you can edit, whose text is a phone's
 * largest element there, so its title's box and that figure's frame are in too (#803). `scripts/site/seo.ts` puts it first in the root, so
 * the browser paints it with the stylesheet, before any script; `createRoot` then clears the root and draws the same
 * markup in the same boxes (src/blog/main.tsx fetches the page only once this is on screen).
 *
 * The hero rides in the HTML as a data URI. It used to wait for React and about 140 kB of script, so phones painted it
 * at 1.7 to 2 s in Lighthouse. As a file it would still race the scripts for the connection; in the HTML it comes with
 * the text. A palette PNG is 5 to 11 kB (scripts/og-blog.ts), and scripts/site/perf-check.ts holds it under 12 kB. The
 * page reuses the same source, so nothing is fetched twice.
 *
 * With scripts off the reader gets the static post under it (seo-html.ts), which has its own trail, so this hides.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { heroImage, type PostInfo } from '../../src/blog/posts'
import { POST_TOP } from '../../src/blog/painted'
import { PostTop } from '../../src/blog/PostTop'
import { parse } from '../../src/blog/markdown'
import { figureWait } from '../../src/blog/figures'
import { EssayHead } from '../../src/essay/EssayHead'
import { DotTitle } from '../../src/essay/ui/DotTitle'
import { BarTheme } from '../../src/site/bar/BarTheme'
import { SiteBar } from '../../src/site/bar/SiteBar'
import { SkipLink } from '../../src/site/SkipLink'
import type { BlogFacts } from './blog-meta'

// tsx builds src/*.tsx here with the classic JSX runtime (the root tsconfig.json sets no `jsx`), which calls a global React
Object.assign(globalThis, { React })
const h = React.createElement

/** The head tag that goes with it. */
export const postTopHead = `<noscript><style>.${POST_TOP}{display:none!important}</style></noscript>`

/** A post that opens on a Field IR figure: its title's box and the figure's frame with the program in it, as src/blog/Doc.tsx lays them out; null for the others. */
function opening(md: string) {
  const [title, first] = parse(md)
  if (title?.t !== 'h' || first?.t !== 'visual' || first.what !== 'ir') return null
  return h(React.Fragment, null,
    h(DotTitle, { text: title.text, level: 1, max: 14, smooth: true, art: false }),
    h('figure', { className: 'fig' }, h('div', { className: 'fig-body' }, figureWait(first.what))))
}

/** The same boxes as `Shell` and `PostPage` in src/blog/Blog.tsx; '' for a post with no hero.
 * `md`: a markdown post's source; `chunks`: its body's chunks, which the entry preloads once this is on screen (`postChunks`, ./preload.ts). */
export function postTopHtml(post: PostInfo, { words, heroes }: BlogFacts, md?: string, chunks: readonly string[] = []): string {
  const facts = heroes[post.slug]
  if (!facts) return ''
  const hero = { ...facts, src: `data:image/png;base64,${readFileSync(join('public', heroImage(post.slug))).toString('base64')}` }
  const top = h(PostTop, { post, words: words[post.slug], hero }), wait = h('div', { className: 'post-wait', 'aria-busy': true })
  // the crawlable text under it has the page's one h1, so the essay's title box is a plain box here
  // the largest part carries the mark main.tsx waits on (src/site/shown.ts): the essay's lede, or the hero
  const marked = (html: string) => (post.kind === 'essay' ? html.replace('<p class="lede"', `$& elementtiming="${POST_TOP}"`) : html.replace(/(<img class="post-hero"[^>]*?)(\/?>)/, `$1 elementtiming="${POST_TOP}"$2`))
  return marked(renderToStaticMarkup(
    h('div', { className: `essay post ${POST_TOP}`, 'data-chunks': chunks.join(' ') || undefined },
      h(SkipLink), h(SiteBar, { here: 'post', end: h(BarTheme) }),
      h('main', { id: 'main', tabIndex: -1 }, post.kind === 'essay' ? h(EssayHead, { top, art: false }, wait) : h('header', { className: 'hero' }, top, md === undefined ? null : opening(md), wait))),
  ).replace(/<h1( class="dot-title[^>]*>[\s\S]*?)<\/h1>/, '<div$1</div>'))
}
