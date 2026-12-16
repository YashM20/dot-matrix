/**
 * A post's body: the module that draws it and, for a markdown post, its blocks (a chunk per post). `./app.tsx` waits for
 * it before React draws, so the text is in the first commit (#803), with no Suspense box in between. A built post names
 * these chunks in its HTML (scripts/site/post-top-html.ts) and `./main.tsx` preloads them beside the app.
 */
import type { PostBlock } from './prepared'

/** A markdown post's page and its blocks, parsed at build time (`blogPosts` in vite.config.ts), or the essay. */
export type PostBody = { Doc: typeof import('./Doc').Doc; blocks: PostBlock[] } | { Essay: typeof import('../essay/Essay').Essay }

const SOURCES = import.meta.glob<PostBlock[]>('../../docs/blog/*.md', { query: '?post', import: 'default' })

/** The body of a post by its slug. A post without a markdown file is the essay. */
export async function loadBody(slug: string): Promise<PostBody> {
  const source = SOURCES[`../../docs/blog/${slug}.md`]
  if (!source) return { Essay: (await import('../essay/Essay')).Essay }
  const [{ Doc }, blocks] = await Promise.all([import('./Doc'), source()])
  return { Doc, blocks }
}
