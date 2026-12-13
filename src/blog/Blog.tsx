/**
 * The blog (GitHub #77, #12): `/blog/` lists every post, `/blog/<slug>/` is one post. Every post uses the essay's
 * shell: its `.essay` measure, type and theme, the site bar, the post line, the hero image (when
 * `public/og/blog/<slug>-hero.png` exists: `scripts/og-blog.ts` draws it), "More posts" and the footer. The essay keeps
 * its own TSX page and figures (`src/essay/Essay.tsx`); the tutorials and guides are markdown (`docs/blog/*.md`, `./Doc.tsx`).
 */
import { lazy, Suspense, useEffect, type ComponentType, type ReactNode } from 'react'
import meta from 'virtual:blog-meta'
import { DotTitle } from '../essay/ui/DotTitle'
import { EssayHead } from '../essay/EssayHead'
import { SiteFoot } from '../essay/ui/SiteNav'
import { BarTheme } from '../site/bar/BarTheme'
import { SiteBar } from '../site/bar/SiteBar'
import { SkipLink } from '../site/SkipLink'
import { NextIcon } from '../components/icons'
import { BLOG, groupedPosts, heroImage, nextRead, POSTS, postFromPath, postPath, postSearchTitle, type PostInfo } from './posts'
import { THUMBS } from './thumbs'
import { scrollToHash } from '../site/safe-url'

const pad = (n: number) => String(n).padStart(2, '0')
/** Reading time at about 220 words a minute (word counts from the build, `virtual:blog-meta`). */
const minutes = (slug: string) => Math.max(1, Math.round((meta.words[slug] ?? 0) / 220))

const Foot = () => <SiteFoot name="BLOG" />

/** The post's meta line: where it sits in the blog, who it is for and how long it takes. */
function PostLine({ post }: { post: PostInfo }) {
  const i = POSTS.indexOf(post)
  return (
    <p className="post-line">
      <a href="/blog/">BLOG</a> · {pad(i + 1)} OF {pad(POSTS.length)}{post.reader && <> · FOR {post.reader.toUpperCase()}</>} · {minutes(post.slug)} MIN READ
    </p>
  )
}
/** The trail the post's BreadcrumbList names (#540): MATRIX / BLOG / the post. */
function Crumbs({ post }: { post: PostInfo }) {
  return (
    <nav className="post-crumbs" aria-label="Breadcrumb">
      <ol><li><a href="/">MATRIX</a></li><li><a href="/blog/">BLOG</a></li><li aria-current="page">{post.title}</li></ol>
    </nav>
  )
}
/** The post to read next, from the reading order in `./posts.ts` (#540). */
function NextRead({ current }: { current: PostInfo }) {
  const p = nextRead(current.slug)
  if (!p) return null
  return <p className="post-next"><span>NEXT READ</span> <a href={postPath(p.slug)}>{p.title}</a></p>
}
/** The page's hero image, once it exists (until then the post opens on its title and first figure). It is the top of the page, so it loads first. */
function Hero({ slug }: { slug: string }) {
  const h = meta.heroes[slug]
  if (h === undefined) return null
  return <img className="post-hero" src={heroImage(slug)} alt={h.alt} width={h.w} height={h.h} loading="eager" fetchPriority="high" decoding="async" />
}

/** Each post ends with the others. */
function MorePosts({ current }: { current: PostInfo }) {
  return (
    <nav className="more-posts" aria-labelledby="more-posts-h">
      <h2 id="more-posts-h">MORE POSTS</h2>
      <ul>
        {POSTS.filter(p => p !== current).map(p => (
          <li key={p.slug}><a href={postPath(p.slug)}>{p.title}</a><span>{p.dek}</span></li>
        ))}
      </ul>
      <a className="more-posts-all" href="/blog/">All posts<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>
    </nav>
  )
}

/**
 * Resolves once the first frame with the post's top (its hero, and the essay's lede) is on screen: two animation
 * frames, or 300 ms in a tab that draws no frames. A post's own chunks start after it (#644). Lighthouse's phone LCP
 * counts every script that ran before the largest paint, and a post's body chunk and its board links (about 20
 * requests) used to land and run just before the hero painted, which put the posts' LCP at 2.6 to 2.8 s.
 */
let paintedOnce: Promise<void> | undefined
const afterFirstPaint = () => paintedOnce ??= new Promise<void>(done => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()))
  setTimeout(done, 300)
})

type Body = ComponentType<{ post: PostInfo; top: ReactNode }>
// the essay and the markdown posts are their own chunks; a post fetches only its own, after its first paint
const EssayBody = lazy(() => afterFirstPaint().then(() => import('../essay/Essay')).then(m => ({ default: (({ top }) => <m.Essay nav={top} />) as Body })))
const DocBody = lazy(() => afterFirstPaint().then(() => import('./Doc')).then(m => ({ default: m.Doc as Body })))
// the board links (#540): names and blurbs in their own chunk, after the page. A chunk that fails to load shows nothing
// (the page reads fine without them); no LoadBoundary here, so the blog doesn't share a chunk with the site's first load.
const orNothing = <P,>(load: () => Promise<ComponentType<P>>) =>
  lazy(() => load().then(c => ({ default: c }), () => ({ default: (() => null) as ComponentType<P> })))
const PostBoards = orNothing(() => afterFirstPaint().then(() => import('./PostBoards')).then(m => m.PostBoards))
const BlogBoards = orNothing(() => import('./PostBoards').then(m => m.BlogBoards))

/**
 * Every blog page: SKIP TO CONTENT, the site bar (sticky; on a post it carries the section menu, #40), the page in
 * `<main>`, the footer. The bar and footer sit outside `<main>`, as in the app, so they count as landmarks and the
 * skip link passes the nav (#187).
 */
function Shell({ kind, children }: { kind: 'post' | 'blog'; children: ReactNode }) {
  return (
    <div className={`essay ${kind}`}>
      <SkipLink />
      <SiteBar here={kind} end={<BarTheme />} />
      <main id="main" tabIndex={-1}>{children}</main>
      <Foot />
    </div>
  )
}

function PostPage({ post }: { post: PostInfo }) {
  const top = <><Crumbs post={post} /><PostLine post={post} /><Hero slug={post.slug} /></>
  const Body = post.kind === 'essay' ? EssayBody : DocBody
  // while the post's chunk loads: its top, and on the essay its title's box and lede too (the largest text on a phone)
  const wait = <div className="post-wait" aria-busy="true" />
  return (
    <Shell kind="post">
      <Suspense fallback={post.kind === 'essay' ? <EssayHead top={top} art={false}>{wait}</EssayHead> : <header className="hero">{top}{wait}</header>}><Body post={post} top={top} /></Suspense>
      {post.boards?.length ? <Suspense fallback={null}><PostBoards post={post} /></Suspense> : null}
      <NextRead current={post} />
      <MorePosts current={post} />
    </Shell>
  )
}

/**
 * One tile per post: its card as a still picture and the post's line. The picture is a PNG drawn ahead of time
 * (`scripts/blog-thumbs.ts`, #540): six live cards here cost the page about 10 s of mobile main-thread time. It comes in
 * both schemes, and CSS shows the one `data-scheme` names; a lazy image that isn't shown isn't fetched, so a reader gets
 * one set. `srcset` gives a phone's 96 px slot the half-size file. The tiles sit under the hero, so the pictures load
 * lazily, in a box their size reserves.
 */
function Thumb({ card }: { card: string }) {
  const t = THUMBS[card]
  if (!t) return null
  const half = Math.floor(t.w / 2), at = (scheme: string, w: number) => `/images/blog/${card}-${scheme}-${w}.png`
  return <>{(['dark', 'light'] as const).map(scheme => (
    <img key={scheme} className={`post-thumb post-thumb--${scheme}`} src={at(scheme, t.w)} srcSet={`${at(scheme, half)} ${half}w, ${at(scheme, t.w)} ${t.w}w`}
      sizes="(max-width: 640px) 96px, 200px" alt={t.alt} width={t.w} height={t.h} loading="lazy" decoding="async" />
  ))}</>
}
function tile(p: PostInfo) {
  return (
    <li key={p.slug} className="post-tile">
      <div className="post-thumbs"><Thumb card={p.thumb} /></div>
      <div className="post-meta">
        <span className="post-num">{pad(POSTS.indexOf(p) + 1)}{p.guide && <> · GUIDE</>}{p.reader && <> · FOR {p.reader.toUpperCase()}</>} · {minutes(p.slug)} MIN</span>
        <h2><a href={postPath(p.slug)}>{p.title}</a></h2>
        <p>{p.dek}</p>
      </div>
    </li>
  )
}

/** The jump row under the lede (#692): one plain link per group, so it works before (and without) the script. */
function JumpRow({ groups }: { groups: readonly { id: string; label: string }[] }) {
  return (
    <nav className="post-jump" aria-label="Kinds of post">
      <ul>{groups.map(g => <li key={g.id}><a href={`#${g.id}`}>{g.label}</a></li>)}</ul>
    </nav>
  )
}

function BlogIndex() {
  const groups = groupedPosts()
  // a link to a group (ABOUT's GUIDES opens /blog/#guides): the page renders after load, so scroll once it is in
  useEffect(() => scrollToHash(), [])
  return (
    <Shell kind="blog">
      <header className="hero">
        <Hero slug={BLOG.slug} />
        <DotTitle text="Blog" level={1} max={10} smooth />
        <p className="lede">
          Long reads on how the Dot/480 engine draws interfaces in dots. The essay is the tour of the whole engine. The three tutorials each
          follow one small build from the first field to a working card, with code you can copy and run. The notes tell how parts of the site
          got faster, and the guides show what you can do on the site itself.
        </p>
        <JumpRow groups={groups} />
      </header>
      {groups.map(g => (
        <section key={g.id} className="post-group" id={g.id} aria-labelledby={`${g.id}-h`}>
          <h2 id={`${g.id}-h`}>{g.label}</h2>
          <ol className="post-list">{g.posts.map(tile)}</ol>
        </section>
      ))}
      <Suspense fallback={null}><BlogBoards /></Suspense>
    </Shell>
  )
}

export function Blog() {
  const post = postFromPath(location.pathname)
  useEffect(() => { document.title = post ? postSearchTitle(post) : BLOG.title }, [post])
  return post ? <PostPage post={post} /> : <BlogIndex />
}
