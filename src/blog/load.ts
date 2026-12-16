/**
 * What a post's page is made of, fetched by the blog's entry (`./main.tsx`) beside the app (`./app.tsx`), so the text
 * draws in React's first commit (#803): no round trip of its own after the app has run, and no Suspense box to wait on.
 * Types only from the page's own modules: this file is in the first script a post runs, which carries no React.
 */
import type { PostBlock } from './prepared'

/** A markdown post's page and its blocks, parsed at build time (`blogPosts` in vite.config.ts), or the essay. */
export type PostBody = { Doc: typeof import('./Doc').Doc; blocks: PostBlock[] } | { Essay: typeof import('../essay/Essay').Essay }

/** Each markdown post's blocks, a chunk per post. */
const SOURCES = import.meta.glob<PostBlock[]>('../../docs/blog/*.md', { query: '?post', import: 'default' })

/** The body of the post at `path`; undefined on the index. A post without a markdown file is the essay. */
export async function loadBody(path: string): Promise<PostBody | undefined> {
  const slug = /^\/blog\/([a-z0-9-]+)\/?$/.exec(path)?.[1], source = SOURCES[`../../docs/blog/${slug}.md`]
  if (source) {
    const [{ Doc }, blocks] = await Promise.all([import('./Doc'), source()])
    return { Doc, blocks }
  }
  // `/essay` and friends: the essay's old addresses, served by dev and preview only (./app.tsx rewrites them)
  return slug || /^\/essay\b/.test(path) ? { Essay: (await import('../essay/Essay')).Essay } : undefined
}
