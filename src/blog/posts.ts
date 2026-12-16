/**
 * The blog: every long-form piece, in one format (GitHub #77; #12 "essay name and URL"). Pure data, so the ⌘K
 * palette and the site's links can name posts without loading the blog. Order is deliberate: the essay first (the
 * tour of the whole engine), then the tutorials in reading order.
 *
 * A post is either the essay (`src/essay/Essay.tsx`, a TSX page with its own live figures) or a markdown file in
 * `docs/blog/<slug>.md`. `thumb` is the card the index shows as a still picture (`scripts/blog-thumbs.ts` draws it);
 * `reader` is who it is for, when the post has one in mind. Reading times come from `virtual:blog-words`
 * (vite.config.ts counts the words at build time).
 *
 * Guides (#77, `guide`) are markdown posts for visitors who want to use the site rather than build an engine; the index
 * lists them under GUIDES. Notes (`note`) are write-ups of work on the site itself (CI, page speed). The index groups
 * the posts by `POST_GROUPS` (#692): the essay, the tutorials, the notes and the guides, each under a heading the jump
 * row links. A post with `flag` exists only while that release flag is on: off, it leaves the index, the palette, the
 * sitemap and the built pages, and its URL opens the index (like a MAKE URL opening the home board).
 */
import { flag, type FlagId } from '../site/flags'

export interface PostInfo {
  slug: string; title: string; dek: string; reader?: string; thumb: string; kind: 'essay' | 'md'; date: string; guide?: boolean; note?: boolean; flag?: FlagId
  /** The boards this post explains (#540): the one source for a board's or a card's "explained in" link. A board sits
   * in one post at most (`scripts/verify/blog-posts.ts` checks). */
  boards?: readonly string[]
}

export const ESSAY_SLUG = 'dot-matrix-essay'
/** Every post, flagged ones too (the scripts that draw images for all of them read this). */
export const ALL_POSTS: readonly PostInfo[] = [
  { slug: ESSAY_SLUG, title: 'Ditherpunk for UI', dek: 'How the Dot/480 engine turns fields into dots, with every figure running live in the page.', thumb: 'level-03', kind: 'essay', date: '2026-10-24', boards: ['levels', 'lock', 'departures', 'instrument', 'light', 'mirror', 'surfaces', 'heartbeat'] },
  { slug: 'build-your-own-dot-engine', title: 'Build your own dot engine', dek: 'Write a field, a sampler and a canvas renderer, then build a dot clock with them.', reader: 'Front-end developers', thumb: 'home-clock', kind: 'md', date: '2026-11-01', boards: ['henry', 'components', 'type'] },
  { slug: 'a-tiny-language-for-dots', title: 'A tiny language for dots', dek: 'Parse a safe formula language and share programs as links.', reader: 'Tool makers and creative coders', thumb: 'ir-ripple', kind: 'md', date: '2026-11-01', boards: ['ir'] },
  { slug: 'living-matter', title: 'Living matter', dek: 'Make ripples, swimming koi and lit materials that run for hours.', reader: 'Generative artists', thumb: 'pond-koi', kind: 'md', date: '2026-11-01', boards: ['sim'] },
  { slug: 'make-your-first-card', title: 'Make your first card', dek: 'Build a card in the MAKE editor, type on it, and share it as a link from a desktop or a phone.', thumb: 'ir-dial', kind: 'md', date: '2026-12-02', guide: true, flag: 'make' },
  { slug: 'field-ir-cookbook', title: 'Field IR cookbook', dek: 'Nine short dot programs that run in the page, with the numbers worth changing.', thumb: 'gpu-plasma', kind: 'md', date: '2026-12-02', guide: true },
  { slug: 'behind-the-boards', title: 'Behind the boards', dek: 'How the koi pond, the joined squares and the workshop materials handle motion, shape and light.', thumb: 'sq-teletext', kind: 'md', date: '2026-12-02', guide: true, boards: ['pond', 'squares', 'workshop', 'scenes'] },
  // the CI speed work (#544, #554); the MICRO UI timer for wall time
  { slug: 'faster-ci', title: 'Faster CI on free runners', dek: 'How CI on a pull request went from 3 to 7 minutes to about 90 s, and the full browser probes from 7 to 12 minutes to about 4 to 5, with what did not work.', reader: 'Anyone with a slow CI', thumb: 'timer', kind: 'md', date: '2026-12-09', note: true },
  { slug: 'shadcn-registry', title: 'Matrix cards for shadcn', dek: 'Install the dot cards and controls from the @matrix registry into a React app, then wire their data and input.', reader: 'React developers', thumb: 'ui-knob', kind: 'md', date: '2026-12-09', guide: true },
  // the hosted MCP server (/mcp, PR #624): setup per app, the tools, limits, running it locally
  { slug: 'mcp-server', title: 'Matrix in your AI app', dek: 'Add the Matrix MCP server to Claude, ChatGPT, Cursor or VS Code, then ask the model to draw, score and fix dot cards.', reader: 'Anyone with an AI app', thumb: 'hb-agent', kind: 'md', date: '2026-12-09', guide: true },
  // the LIVE and WORLD boards' data (#619): sources, polling, fallbacks and how numbers become dots
  { slug: 'live-data', title: 'How the live cards get their data', dek: 'Where the weather, aurora, GitHub and earthquake cards get their numbers, how often they ask, what they show offline and how a number becomes dots.', thumb: 'live-aurora', kind: 'md', date: '2026-12-09', guide: true, boards: ['live', 'world'] },
  // card page LCP on phones (#617, #654): what Lighthouse simulates, the PRs that didn't move it and the one that did
  { slug: 'card-pages-in-under-a-second', title: 'Card pages in under a second', dek: 'How the pond-koi card page on a phone went from 4.91 s to 0.91 s of LCP in Lighthouse, why less work on the main thread did not move it, and the text that now comes in the HTML.', reader: 'Front-end developers chasing LCP', thumb: 'weather', kind: 'md', date: '2026-12-10', note: true },
]
/** The posts this build and browser show: a post behind a release flag is left out while the flag is off. */
export const POSTS: readonly PostInfo[] = ALL_POSTS.filter(p => !p.flag || flag(p.flag))
/** The index's groups, in page order (#692): each is a heading with this id, and the jump row under the lede links them. */
export const POST_GROUPS = [
  { id: 'essay', label: 'ESSAY' }, { id: 'tutorials', label: 'TUTORIALS' }, { id: 'notes', label: 'NOTES' }, { id: 'guides', label: 'GUIDES' },
] as const
export type PostGroup = (typeof POST_GROUPS)[number]['id']
/** The group a post sits in on the index: the essay, a guide, a note, else a tutorial. */
export const postGroup = (p: PostInfo): PostGroup => (p.kind === 'essay' ? 'essay' : p.guide ? 'guides' : p.note ? 'notes' : 'tutorials')
/** The groups with at least one post in `posts`, each with its posts in list order. */
export const groupedPosts = (posts: readonly PostInfo[] = POSTS) =>
  POST_GROUPS.map(g => ({ ...g, posts: posts.filter(p => postGroup(p) === g.id) })).filter(g => g.posts.length > 0)
/** Posts behind a release flag: vercel.json sends their paths to `blog.html`, so a flag turned on in the browser still
 * opens them when the build left them out (#540; seo-check keeps the rule in step with this list). */
export const FLAGGED_POSTS: readonly string[] = ALL_POSTS.filter(p => p.flag).map(p => p.slug)
/** The reading order behind each post's "next read" link (#540): a post links to the next one shown in this build, and
 * the last back to the first. */
export const READ_NEXT: readonly string[] = [ESSAY_SLUG, 'build-your-own-dot-engine', 'a-tiny-language-for-dots', 'living-matter', 'field-ir-cookbook', 'make-your-first-card', 'shadcn-registry', 'mcp-server', 'behind-the-boards', 'live-data', 'faster-ci', 'card-pages-in-under-a-second']
/** The post to read after `slug`, from `READ_NEXT` and the posts this build shows; undefined when there is no other. */
export function nextRead(slug: string, posts: readonly PostInfo[] = POSTS): PostInfo | undefined {
  const order = READ_NEXT.map(s => posts.find(p => p.slug === s)).filter((p): p is PostInfo => !!p && p.slug !== slug)
  const at = READ_NEXT.indexOf(slug)
  return order.find(p => READ_NEXT.indexOf(p.slug) > at) ?? order[0]
}
/** The post that explains a board (its `boards` field), if one does. */
export const postForBoard = (board: string, posts: readonly PostInfo[] = POSTS): PostInfo | undefined => posts.find(p => p.boards?.includes(board))
/** The index page's own meta (title, description; its images are `public/og/blog/blog-*`). */
export const BLOG = { slug: 'blog', title: 'Blog: Dot-Matrix Essays, Tutorials and Guides · Matrix', dek: 'Long reads on how the Dot/480 engine draws interfaces in dots: the essay, three tutorials and guides to the site, with live cards and code you can copy.' }
/**
 * A post's `<title>` (#540): its title, then `Blog · Matrix`, the one suffix every page shares. A title too short to fill
 * 30 characters that way gets its longer name here (seo-check wants 30 to 65).
 */
const LONGER: Readonly<Record<string, string>> = { 'living-matter': 'Living matter: ripples, koi and lit materials' }
export const postSearchTitle = (p: Pick<PostInfo, 'slug' | 'title'>): string => `${LONGER[p.slug] ?? p.title} · Blog · Matrix`
/** Images by convention (`scripts/og-blog.ts` draws them): the hero at the top of a post and on the index, the social card. */
export const heroImage = (slug: string): string => `/og/blog/${slug}-hero.png`
export const socialImage = (slug: string): string => `/og/blog/${slug}-social.png`

/** Reading time at about 220 words a minute (word counts from the build, scripts/site/blog-meta.ts). */
export const readingMinutes = (words = 0): number => Math.max(1, Math.round(words / 220))

/** The page path of a post, or of the index. */
export const postPath = (slug?: string): string => (slug ? `/blog/${slug}/` : '/blog/')
/** The essay's old addresses (`/essay`, `/essay/`, `/essay.html`): they open the essay's post. */
export const isEssayAlias = (pathname: string): boolean => /^\/essay(\/|\.html)?$/.test(pathname)
/** The post a path names (`/blog/<slug>/`, or an essay alias); undefined on the index or an unknown slug. */
export function postFromPath(pathname: string): PostInfo | undefined {
  if (isEssayAlias(pathname)) return POSTS[0]
  const slug = /^\/blog\/([a-z0-9-]+)\/?$/.exec(pathname)?.[1]
  return POSTS.find(p => p.slug === slug)
}
