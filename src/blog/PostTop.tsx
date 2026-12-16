/**
 * The top of a post: its trail, its line and its hero. The page draws it (`./Blog.tsx`), and the build renders the same
 * components into each post's HTML (`scripts/site/post-top-html.ts`, #779), so a phone paints the hero with the first
 * frame, before any script runs, and React then draws the same thing in the same place. Keep it free of hooks and of
 * `virtual:` imports: the build runs it in Node.
 */
import { POSTS, readingMinutes, type PostInfo } from './posts'

const pad = (n: number) => String(n).padStart(2, '0')

export interface HeroImage { src: string; alt: string; w: number; h: number }
/**
 * The hero image. Sync decoding: the page swaps the built copy's image for its own (the same bytes), and an async
 * decode could leave the box empty for a frame.
 */
export function Hero({ image }: { image?: HeroImage }) {
  if (!image) return null
  return <img className="post-hero" src={image.src} alt={image.alt} width={image.w} height={image.h} loading="eager" fetchPriority="high" decoding="sync" />
}

/** The trail the post's BreadcrumbList names (#540): MATRIX / BLOG / the post. */
function Crumbs({ post }: { post: PostInfo }) {
  return (
    <nav className="post-crumbs" aria-label="Breadcrumb">
      <ol><li><a href="/">MATRIX</a></li><li><a href="/blog/">BLOG</a></li><li aria-current="page">{post.title}</li></ol>
    </nav>
  )
}

/** The post's meta line: where it sits in the blog, who it is for and how long it takes. */
function PostLine({ post, words }: { post: PostInfo; words?: number }) {
  const i = POSTS.indexOf(post)
  return (
    <p className="post-line">
      <a href="/blog/">BLOG</a> · {pad(i + 1)} OF {pad(POSTS.length)}{post.reader && <> · FOR {post.reader.toUpperCase()}</>} · {readingMinutes(words)} MIN READ
    </p>
  )
}

/** `words`: the post's prose words; `hero`: its image, once it has one (until then the post opens on its title and first figure). */
export function PostTop({ post, words, hero }: { post: PostInfo; words?: number; hero?: HeroImage }) {
  return <><Crumbs post={post} /><PostLine post={post} words={words} /><Hero image={hero} /></>
}
