/**
 * The blog's build-time facts, from the files: prose words per post (its reading time) and the hero images in
 * public/og/blog/ with their alt text and size. The `blogMeta` plugin in vite.config.ts serves them to the page as
 * `virtual:blog-meta`, and scripts/site/post-top-html.ts writes the same ones into the built posts, so the line and the
 * hero in the HTML match what the page draws.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { essayText } from '../../src/essay/text.ts'

const DOCS = 'docs/blog', OG = 'public/og/blog', ESSAY_SLUG = 'dot-matrix-essay'
const count = (s: string) => s.match(/[A-Za-z0-9][\w'’.-]*/g)?.length ?? 0

export interface HeroFacts { alt: string; w: number; h: number }
export interface BlogFacts { words: Record<string, number>; heroes: Record<string, HeroFacts> }

/** `seen`: called with each post's file as it is read (the plugin watches them). */
export function blogFacts(seen?: (file: string) => void): BlogFacts {
  const words: Record<string, number> = {}, heroes: Record<string, HeroFacts> = {}
  for (const f of existsSync(DOCS) ? readdirSync(DOCS) : []) {
    if (!f.endsWith('.md') || f === 'README.md') continue
    seen?.(join(DOCS, f))
    words[f.slice(0, -3)] = count(readFileSync(join(DOCS, f), 'utf8').replace(/```[\s\S]*?```/g, '').replace(/<!--[\s\S]*?-->/g, ''))
  }
  // the essay's words (src/essay/text.ts, the one source of its page and its static HTML); the board count is one
  // word whatever it is, and the MAKE sentence a dozen, so neither moves the reading time (the config imports it, so
  // a change shows after a dev-server restart)
  words[ESSAY_SLUG] = count(essayText(0, false))
  const alt: Record<string, unknown> = existsSync(join(OG, 'alt.json')) ? JSON.parse(readFileSync(join(OG, 'alt.json'), 'utf8')) : {}
  for (const f of existsSync(OG) ? readdirSync(OG) : []) {
    const slug = /^(.+)-hero\.png$/.exec(f)?.[1]
    if (!slug) continue
    // alt.json is keyed by slug, `<slug>-hero` or the file name; a value is the text or `{ hero: text }`
    const a: unknown = alt[slug] ?? alt[`${slug}-hero`] ?? alt[f]
    // width and height from the PNG header, so the page reserves the hero's box before it loads
    const png = readFileSync(join(OG, f))
    heroes[slug] = {
      alt: typeof a === 'string' ? a : typeof (a as { hero?: unknown })?.hero === 'string' ? (a as { hero: string }).hero : '',
      w: png.readUInt32BE(16), h: png.readUInt32BE(20),
    }
  }
  return { words, heroes }
}
