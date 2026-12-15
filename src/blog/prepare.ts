/**
 * Build side of `./prepared.ts` (#751): a post's markdown parsed and its code coloured, and the module the
 * `blogPosts` plugin in vite.config.ts serves for `docs/blog/<slug>.md?post`. Never imported by the page: the parser
 * and the highlighter stay out of the blog's chunks.
 */
import { parse } from './markdown.ts'
import { highlight } from './highlight.ts'
import { encodeTokens, type PostBlock } from './prepared.ts'

export const prepare = (md: string): PostBlock[] => parse(md).map(b => (b.t === 'code' ? { ...b, hl: encodeTokens(highlight(b.text, b.lang)) } : b))

/** The ES module of a post: its blocks as an object literal (the bundler minifies its keys and quotes). */
export const postModule = (md: string): string => `export default ${JSON.stringify(prepare(md))}\n`
