/**
 * Where a card page sends a reader, and how a post names the cards it shows (#540 part 2, "dead ends"). Pure data, no
 * manifest and no catalog, so the card page (`src/components/widget/CardLinks.tsx`) and a post (`./Doc.tsx`) carry
 * only this file; the static blocks (`scripts/site/seo-html.ts`) read the same tables.
 *
 * `SHOWN` mirrors the `card` notes in each markdown post (`docs/blog/<slug>.md`), and `NAMES` the name each of those
 * cards has on its card page; `scripts/verify/blog-posts.ts` checks both against the posts and the catalog.
 */
import { ESSAY_SLUG, POSTS, postForBoard, postPath, type PostInfo } from './posts'

/** The live cards each markdown post shows, in the order the post shows them. */
export const SHOWN: Readonly<Record<string, readonly string[]>> = {
  'build-your-own-dot-engine': ['home-clock', 'audio-levels', 'departures', 'timer', 'device-overview', 'weather'],
  'a-tiny-language-for-dots': ['ir-ripple', 'gpu-plasma', 'ir-dial'],
  'living-matter': ['pond-koi', 'pond-jelly', 'pond-marble', 'light-torch', 'sq-stack', 'mat-frost'],
  'make-your-first-card': ['level-03', 'ir-ripple'],
  'behind-the-boards': ['mat-fold', 'pond-koi', 'sq-stack', 'sq-teletext', 'mat-kintsugi', 'mat-frost', 'pond-plankton'],
  'shadcn-registry': ['ui-knob', 'home-clock'],
  'mcp-server': ['hb-agent', 'level-03'],
  'live-data': ['live-aurora', 'live-weather', 'live-contribs', 'world-quakes'],
  'card-pages-in-under-a-second': ['pond-koi', 'timer', 'weather'],
}

/** Each shown card's name in natural case, with its board when another card has the same name. */
const NAMES: Readonly<Record<string, string>> = {
  'home-clock': 'Home', 'audio-levels': 'Audio', departures: 'Departures', timer: 'Timer', 'device-overview': 'Device Overview',
  weather: 'Weather (Micro UI)', 'ir-ripple': 'Ripple', 'gpu-plasma': 'Plasma', 'ir-dial': 'Dial', 'pond-koi': 'Pond Koi',
  'pond-jelly': 'Pond Jelly', 'pond-marble': 'Pond Marble', 'light-torch': 'Torch', 'sq-stack': 'Stack (Squares)', 'mat-frost': 'Frost',
  'level-03': 'Level 03', 'mat-fold': 'Paper fold', 'sq-teletext': 'Teletext', 'mat-kintsugi': 'Kintsugi', 'pond-plankton': 'Pond Plankton',
  'ui-knob': 'Knob', 'hb-agent': 'Agent', 'live-aurora': 'Aurora', 'live-weather': 'Weather (Live)', 'live-contribs': 'Contributions',
  'world-quakes': 'Earthquakes',
}
export const shownName = (id: string): string | undefined => NAMES[id]

/** A card's page (`widgetPath` in src/site/routes.ts with no scope). Written here so a post's chunk doesn't share
 * routes.ts with the site's first load, which would split it into a chunk of its own (dead-ends.ts holds them equal). */
export const cardPath = (id: string): string => `/widget/${id}/`

/** The link under a live card in a post: the card by name ("Open Pond Koi card"; "Open Weather (Live)" when two cards share it). */
export function openCardText(id: string): string {
  const name = NAMES[id]
  return !name ? 'Open the card' : name.endsWith(')') ? `Open ${name}` : `Open ${name} card`
}

/**
 * The essay section for a board no post explains, as [section id, its contents name] (`src/essay/text.ts`, checked by
 * scripts/verify/blog-posts.ts). Picked by what the board shows most: big digits and rings on lattices, controls you
 * drive, motion, simulation, field maths.
 */
export const ESSAY_PART: Readonly<Record<string, readonly [id: string, toc: string]>> = Object.fromEntries(([
  [['lattice', 'Lattices and sites'], ['deerflow12', 'mosaic', 'henry3', 'metro', 'ride', 'watch']],
  [['interaction', 'Interaction'], ['charts', 'dash', 'desk', 'arcade', 'optics', 'audio']],
  [['motion', 'Motion'], ['motion', 'kinetic', 'faces', 'frames', 'cinema']],
  [['pipeline', 'Field, sampler, renderer'], ['algorithms', 'fractals', 'oldschool', 'tree', 'scope']],
  [['sim', 'Simulation'], ['physics']],
  [['ir', 'Field IR'], ['gpu']],
  [['halftone', 'Halftone and time'], ['heal']],
] as const).flatMap(([part, boards]) => boards.map(b => [b, part])))

export interface ReadLink { href: string; title: string; via: 'card' | 'board' | 'essay' }

/**
 * A card page's Read line: the post that shows the card (the one that explains its board first), else the post that
 * explains its board, else the essay's section for the board, else the essay. Every card gets one.
 */
export function readFor(card: string, board: string, posts: readonly PostInfo[] = POSTS): ReadLink | undefined {
  const shows = posts.filter(p => SHOWN[p.slug]?.includes(card))
  const shown = shows.find(p => p.boards?.includes(board)) ?? shows[0]
  if (shown) return { href: postPath(shown.slug), title: shown.title, via: 'card' }
  const post = postForBoard(board, posts)
  if (post) return { href: postPath(post.slug), title: post.title, via: 'board' }
  const essay = posts.find(p => p.slug === ESSAY_SLUG), part = ESSAY_PART[board]
  if (!essay) return undefined
  return part ? { href: `${postPath(essay.slug)}#${part[0]}`, title: `${essay.title}: ${part[1]}`, via: 'essay' } : { href: postPath(essay.slug), title: essay.title, via: 'essay' }
}

/** Every board some post explains, once each, in post order: the blog index's board links. */
export const blogBoards = (posts: readonly PostInfo[] = POSTS): string[] => [...new Set(posts.flatMap(p => p.boards ?? []))]
