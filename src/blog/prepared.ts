/**
 * A markdown post as the page gets it (#751): the blocks `parse()` makes, with each code block's syntax colouring
 * already done, so opening a post runs neither the parser nor the highlighter. `blogPosts` in vite.config.ts builds it
 * from `docs/blog/<slug>.md?post` (`./prepare.ts`); `scripts/verify/blog-prepared.ts` checks it equals the runtime parse.
 *
 * A code block's colouring is one string, `hl`: per token its kind letter (`_` for plain) and its length in characters,
 * as `k5_1t3`. Spelled out as `{ k, s }` objects the longest post grew 47% gzipped; this way it grows about 25% and the
 * text is stored once.
 */
import type { Block } from './markdown.ts'
import type { Kind, Token } from './highlight.ts'

export type CodeBlock = Extract<Block, { t: 'code' }> & { hl: string }
export type PostBlock = Exclude<Block, { t: 'code' }> | CodeBlock

/** Tokens as the `hl` string. */
export const encodeTokens = (tokens: readonly Token[]): string => tokens.map(t => (t.k || '_') + t.s.length).join('')

/** The tokens back from `text` and its `hl` string; anything `hl` doesn't cover stays one plain token at the end. */
export function decodeTokens(text: string, hl: string): Token[] {
  const out: Token[] = []
  let at = 0
  for (const m of hl.matchAll(/([_a-z])(\d+)/g)) {
    const n = Number(m[2])
    out.push({ k: (m[1] === '_' ? '' : m[1]) as Kind, s: text.slice(at, at + n) })
    at += n
  }
  if (at < text.length) out.push({ k: '', s: text.slice(at) })
  return out
}
