/**
 * The picker's categories (#724): seven big groups, each holding its boards as subcategories. This list is the one
 * place they live. A board's category comes from it (`categoryOf`), and so do the picker row, the category pages at
 * `/<id>/`, their titles, descriptions and static HTML, the sitemap, the breadcrumbs and NEXT BOARD.
 *
 * Changing a category later:
 *  - move a board: take its id out of one `boards` list and put it in another (the order is the page's order);
 *  - rename what visitors read: change `label` and `blurb` here, `title` and `description` in ./categoryText.ts;
 *  - rename the URL: change `id`, and add `'old-id': 'new-id'` to `categoryAliases`, so old links keep working;
 *    in vercel.json, put the new id in the category rewrite and redirect the old path to the new one, as the board
 *    aliases do (`scripts/site/seo-check.ts` says so if you forget).
 * `scripts/verify/categories.ts` fails if a board is in no category or in two, a category is empty, or an id clashes
 * with a board id, a reserved path or a file in `public/`.
 *
 * Ids are URL slugs. Two of the names the owner picked were taken: `/live/` is the LIVE board and `/lab/` is the Lab
 * page, so those categories are `/live-data/` and `/experiments/` and keep LIVE and LAB as their labels. Every
 * existing URL keeps showing what it showed.
 */
import type { BoardId } from './manifest'

export interface Category {
  /** The URL slug: `/<id>/`. */
  id: string
  /** What the picker shows, in caps like the boards. */
  label: string
  /** One plain line under the category's heading and in the picker. */
  blurb: string
  /** Its boards (subcategories), in page order. */
  boards: readonly BoardId[]
}

export const categories = [
  {
    id: 'ui-kit', label: 'UI KIT',
    blurb: 'The parts a dot interface is built from: controls, tiny screens, small motions and charts.',
    boards: ['components', 'henry', 'motion', 'charts'],
  },
  {
    id: 'dashboards', label: 'DASHBOARDS',
    blurb: 'Whole screens of tiles: a command centre, a personal assistant, transit, rides, audio gear and lock screens.',
    boards: ['mosaic', 'deerflow12', 'henry3', 'metro', 'ride', 'audio', 'lock'],
  },
  {
    id: 'devices', label: 'DEVICES',
    blurb: 'Things you could hold: a synth and its scope, a car dash, watch faces, a camera viewfinder and a desk.',
    boards: ['instrument', 'scope', 'dash', 'watch', 'optics', 'desk'],
  },
  {
    id: 'live-data', label: 'LIVE',
    blurb: 'Cards fed by real data: weather, the space station, earthquakes, departures and an agent at work.',
    boards: ['live', 'world', 'departures', 'heartbeat'],
  },
  {
    id: 'play', label: 'PLAY',
    blurb: 'Games, physics and faces: dots you can push, play with and talk to.',
    boards: ['levels', 'arcade', 'physics', 'faces', 'mirror', 'heal', 'tree'],
  },
  {
    id: 'art', label: 'ART',
    blurb: 'Dots as pictures: film scenes, a koi pond, background shots, light, 3D scenes and type.',
    boards: ['cinema', 'pond', 'frames', 'workshop', 'light', 'scenes', 'type', 'kinetic'],
  },
  {
    id: 'experiments', label: 'LAB',
    blurb: 'The engine at work: squares, demo effects, fractals, algorithms, living fields, programs and half a million dots.',
    boards: ['squares', 'oldschool', 'fractals', 'algorithms', 'sim', 'ir', 'gpu', 'surfaces'],
  },
] as const satisfies readonly Category[]

export type CategoryId = typeof categories[number]['id']
export const categoryIds: readonly string[] = categories.map(c => c.id)
/** Old category ids that still open their category (a rename keeps its old URL working). None yet. */
export const categoryAliases: Readonly<Record<string, string>> = {}
export const resolveCategoryId = (id: string): string => categoryAliases[id] ?? id
/** A category by id (an alias resolves), else undefined. */
export const categoryById = (id: string): Category | undefined => { const k = resolveCategoryId(id); return categories.find(c => c.id === k) }
/** The category a board lives in. Every board has one (`scripts/verify/categories.ts`); the fallback only satisfies the type. */
export const categoryOf = (board: string): Category => categories.find(c => (c.boards as readonly string[]).includes(board)) ?? categories[0]
/** The board after `id` in its category, wrapping: NEXT BOARD at the end of a board, its static block and a one-card board's card page (#540). */
export function nextBoard(id: string): string {
  const list = categoryOf(id).boards as readonly string[]
  return list[(list.indexOf(id) + 1) % list.length]
}
