/**
 * Board manifest: ids, titles, columns and density of every board, each with a lazy `load()` of its module.
 * The app imports only this file up front, so each board is its own chunk, fetched when it is opened
 * (or when its tab is hovered: `prefetchBoard`). `./index.ts` is the eager registry built from the same
 * list for scripts, the playground and the worker.
 *
 * Adding a board: one entry here, plus its contents in `./index.ts` (`tsc` fails if the two disagree).
 */
import type { Source } from '../data/source'
import type { WidgetPreset } from './types'
import { registerPresets } from './registry'
import { prefetching } from '../site/stale-deploy'

/** What a board module supplies; title and columns live in the manifest so tabs and meta need no chunk. */
export interface BoardContents {
  items: WidgetPreset[]
  /**
   * Opt-in board-level data: these keys live in one store on the board (seeded from the first card
   * default that defines each), are merged into every card's `data`, and control edits to them are
   * written back to the store, so one card's controls can drive another card. Cards stay pure in ctx.
   */
  shared?: string[]
  /** Live data (`src/data`): subscribed while the board is mounted; each card gets the keys its defaults declare. */
  sources?: readonly Source[]
}
/**
 * How a board's cards fill the screen (docs/LAYOUT-THEME-PLAN.md §3, DESIGN.md › Board grid): the site grid is
 * `repeat(auto-fill, minmax(--card-min, 1fr))` with `--card-min` per density, capped by the visitor's CARD SIZE
 * (`src/site/cards.ts`: 3 a row by default, a dense board 4). `hero`: few cards that want size
 * (showpieces, cameras, lock screens); `pair`: two showpieces, two wide cards a row at every CARD SIZE;
 * `standard`: the default; `dense`: many small tiles (dashboards); `wide`: one 16:9 card a row, as wide as the
 * frame allows under the height cap (film frames).
 * A board without one is `standard`.
 */
export type BoardDensity = 'hero' | 'pair' | 'standard' | 'dense' | 'wide'
/** `columns` is the reference sheet's column count (snapshots, the entry stagger); the site grid uses `density`. */
export interface BoardMeta { id: string; title: string; columns: number; density?: BoardDensity }
export interface BoardDef extends BoardMeta, BoardContents {}

/** Every reference board in public/images, in the order they appear there. */
export const boardManifest = [
  { id: 'henry', title: 'MICRO UI', columns: 3, density: 'standard', load: () => import('./boards/henry').then(m => ({ items: m.henryBoard })) },
  { id: 'deerflow12', title: 'DEERFLOW AIoT DASHBOARD: 12', columns: 3, density: 'dense', load: () => import('./boards/deerflow12').then(m => ({ items: m.deerflow12Board })) },
  { id: 'mosaic', title: 'DEERFLOW MOSAIC: AIoT COMMAND CENTER', columns: 3, density: 'standard', load: () => import('./boards/mosaic').then(m => ({ items: m.mosaicBoard })) },
  { id: 'henry3', title: 'HENRY LI: 14A / 247W', columns: 3, density: 'standard', load: () => import('./boards/henry3').then(m => ({ items: m.henry3Board })) },
  { id: 'metro', title: 'METRO / OXYGEN / QUIET', columns: 3, density: 'standard', load: () => import('./boards/metro').then(m => ({ items: m.metroBoard })) },
  { id: 'ride', title: 'RIDE / HENRY / SYSTEM', columns: 3, density: 'standard', load: () => import('./boards/ride').then(m => ({ items: m.rideBoard })) },
  { id: 'audio', title: 'AUDIO / MIDI / INTERPRETER', columns: 3, density: 'dense', load: () => import('./boards/audio').then(m => ({ items: m.audioBoard })) },
  { id: 'departures', title: 'DEPARTURES: LIVE TRANSIT BOARD', columns: 3, density: 'dense', load: () => import('./boards/departures').then(m => ({ items: m.departuresBoard })) },
  { id: 'instrument', title: 'INSTRUMENT DEVICE', columns: 3, density: 'standard', load: () => import('./boards/instrument').then(m => ({ items: m.instrumentBoard, shared: m.instrumentShared })) },
  { id: 'ir', title: 'FIELD IR: DOT PROGRAMS', columns: 2, density: 'pair', load: () => import('./boards/ir').then(m => ({ items: m.irBoard })) },
  { id: 'cinema', title: 'CINEMA: THE AFTERLIGHT CYCLE', columns: 3, density: 'standard', load: () => import('./boards/cinema').then(m => ({ items: m.cinemaBoard })) },
  { id: 'light', title: 'LIGHT: RASTER LIGHT STACK', columns: 3, density: 'standard', load: () => import('./boards/light').then(m => ({ items: m.lightBoard })) },
  { id: 'levels', title: 'LEVELS: HIVE, CREST AND LOCK-ON', columns: 3, density: 'standard', load: () => import('./boards/levels').then(m => ({ items: m.levelsBoard })) },
  { id: 'heartbeat', title: 'HEARTBEAT: AGENT PRESENCE', columns: 3, density: 'standard', load: () => import('./boards/heartbeat').then(m => ({ items: m.heartbeatBoard })) },
  { id: 'sim', title: 'SIM: LIVING FIELDS', columns: 3, density: 'hero', load: () => import('./boards/sim').then(m => ({ items: m.simBoard })) },
  { id: 'lock', title: 'LOCK: LOCK SCREEN EXPERIENCES', columns: 2, density: 'hero', load: () => import('./boards/glyph').then(m => ({ items: m.lockBoard })) },
  { id: 'live', title: 'LIVE: WEATHER, NOW PLAYING, CONTRIBUTIONS, AURORA', columns: 3, density: 'hero', load: () => import('./boards/live').then(m => ({ items: m.liveBoard, sources: m.liveSources })) },
  { id: 'mirror', title: 'MIRROR: LIVE HALFTONE', columns: 3, density: 'hero', load: () => import('./boards/mirror').then(m => ({ items: m.mirrorBoard })) },
  { id: 'gpu', title: 'GPU: HALF A MILLION DOTS', columns: 2, density: 'pair', load: () => import('./boards/gpu').then(m => ({ items: m.gpuBoard })) },
  { id: 'surfaces', title: 'SURFACES: ONE FIELD, THREE SURFACES', columns: 3, density: 'standard', load: () => import('./boards/surfaces').then(m => ({ items: m.surfacesBoard, sources: m.surfacesSources })) },
  { id: 'components', title: 'PRIMITIVE COMPONENTS', columns: 5, density: 'standard', load: () => import('./boards/components').then(m => ({ items: m.componentsBoard })) },
  { id: 'type', title: 'TYPE: VARIABLE DOT TYPE', columns: 3, density: 'standard', load: () => import('./boards/type').then(m => ({ items: m.typeBoard })) },
  { id: 'physics', title: 'PHYSICS: DOTS YOU CAN TOUCH', columns: 4, density: 'dense', load: () => import('./boards/physics').then(m => ({ items: m.physicsBoard, sources: m.physicsSources })) },
  { id: 'scope', title: 'SCOPE: THE INSTRUMENT, SEEN', columns: 3, density: 'hero', load: () => import('./boards/scope').then(m => ({ items: m.scopeBoard, shared: m.scopeShared })) },
  { id: 'heal', title: 'HEAL: THE MIRROR THAT HEALS', columns: 2, density: 'pair', load: () => import('./boards/heal').then(m => ({ items: m.healBoard })) },
  { id: 'algorithms', title: 'ALGORITHMS: STIPPLE, ATTRACT, COLLAPSE, AGGREGATE', columns: 2, density: 'hero', load: () => import('./boards/algorithms').then(m => ({ items: m.algorithmsBoard })) },
  { id: 'pond', title: 'POND: LIVING SCENES IN GLYPH TILES', columns: 3, density: 'standard', load: () => import('./boards/pond/index').then(m => ({ items: m.pondBoard, sources: m.pondSources })) },
  { id: 'workshop', title: 'WORKSHOP: FROST, ICE, KINTSUGI, PAPER FOLD', columns: 4, density: 'dense', load: () => import('./boards/workshop').then(m => ({ items: m.workshopBoard, sources: m.workshopSources })) },
  { id: 'squares', title: 'SQUARES: SPACED AND JOINED', columns: 3, density: 'hero', load: () => import('./boards/squares').then(m => ({ items: m.squaresBoard })) },
  { id: 'fractals', title: 'FRACTALS: ESCAPE, TRAP, DENSITY', columns: 3, density: 'standard', load: () => import('./boards/fractals').then(m => ({ items: m.fractalsBoard })) },
  { id: 'oldschool', title: 'OLDSCHOOL: TUNNELS, CLOUDS AND FEEDBACK', columns: 3, density: 'standard', load: () => import('./boards/oldschool').then(m => ({ items: m.oldschoolBoard })) },
  { id: 'scenes', title: 'SCENES: 3D DISTANCE FIELDS IN DOTS', columns: 2, density: 'standard', load: () => import('./boards/scenes').then(m => ({ items: m.scenesBoard })) },
  { id: 'dash', title: 'CAR: DASH AND EV INSTRUMENTS', columns: 3, density: 'standard', load: () => import('./boards/dash').then(m => ({ items: m.dashBoard, shared: m.dashShared })) },
  { id: 'kinetic', title: 'KINETIC: ONE WORD, EIGHT WAYS TO MOVE IT', columns: 3, density: 'standard', load: () => import('./boards/kinetic').then(m => ({ items: m.kineticBoard, shared: m.kineticShared })) },
  { id: 'faces', title: 'FACES: DOTS THAT LOOK BACK', columns: 2, density: 'standard', load: () => import('./boards/faces').then(m => ({ items: m.facesBoard })) },
  { id: 'charts', title: 'CHARTS: A DOT CHARTS KIT', columns: 3, density: 'standard', load: () => import('./boards/charts').then(m => ({ items: m.chartsBoard })) },
  { id: 'motion', title: 'MOTION: LOADERS, PROGRESS, TOASTS AND REPLIES', columns: 3, density: 'standard', load: () => import('./boards/motion').then(m => ({ items: m.motionBoard })) },
  { id: 'watch', title: 'WATCH: EIGHT SMARTWATCH FACES', columns: 3, density: 'standard', load: () => import('./boards/watch').then(m => ({ items: m.watchBoard })) },
  { id: 'world', title: 'WORLD: ISS, EARTHQUAKES, DAY AND NIGHT', columns: 3, density: 'hero', load: () => import('./boards/world').then(m => ({ items: m.worldBoard, sources: m.worldSources })) },
  { id: 'tree', title: 'WORLD TREE: TIMELINES THAT BRANCH', columns: 2, density: 'hero', load: () => import('./boards/tree').then(m => ({ items: m.treeBoard })) },
  { id: 'frames', title: 'FRAMES: BACKGROUND SHOTS IN DOTS', columns: 1, density: 'wide', load: () => import('./boards/frames').then(m => ({ items: m.framesBoard })) },
  { id: 'arcade', title: 'ARCADE: FOUR SMALL GAMES IN DOTS', columns: 3, density: 'standard', load: () => import('./boards/arcade').then(m => ({ items: m.arcadeBoard })) },
  { id: 'optics', title: 'OPTICS: A FILM CAMERA VIEWFINDER', columns: 2, density: 'hero', load: () => import('./boards/optics').then(m => ({ items: m.opticsBoard })) },
  { id: 'desk', title: 'DESK: DOT-MATRIX OFFICE', columns: 2, density: 'hero', load: () => import('./boards/desk').then(m => ({ items: m.deskBoard })) },
] as const satisfies readonly (BoardMeta & { load: () => Promise<BoardContents> })[]

export type BoardId = typeof boardManifest[number]['id']
export const boardIds: string[] = boardManifest.map(b => b.id)
/**
 * Old board ids that still resolve (deep links, bookmarks, paths): `?board=glyph` / `/glyph/` open the lock board, and
 * the removed MATERIALS board (#378) opens WORKSHOP. vercel.json redirects the same paths.
 */
export const boardAliases: Readonly<Record<string, string>> = { glyph: 'lock', materials: 'workshop' }
export const resolveBoardId = (id: string): string => boardAliases[id] ?? id
export const boardMeta = (id: string): BoardMeta | undefined => boardManifest.find(b => b.id === id)
/**
 * Old card ids (slugs) that still open their card (docs/SHARE-PLAN.md §3): a renamed card adds `old: 'new'`
 * here and its old `/widget/<old>/` link keeps working forever. The lock board's cards were `glyph-*`.
 */
export const cardAliases: Readonly<Record<string, string>> = { 'sq-tetris': 'sq-stack' }
export const resolveCardId = (id: string): string => cardAliases[id] ?? (id.startsWith('glyph-') ? `lock-${id.slice(6)}` : id)
/**
 * Retired cards (#364, #378, #221): slug → [uid, board]. Their old `/widget/<slug|uid>/`, `/<uid>` and `?card=` links open the
 * board they lived on (`viewFromUrl`; vercel.json redirects the same paths). The uids stay in `ids.json`, never reused.
 */
export const removedCards: Readonly<Record<string, readonly [uid: string, board: string]>> = {
  'cinema-last-call': ['y6q3xhhe', 'cinema'], 'cinema-closer': ['ezrp10da', 'cinema'], 'mirror-ladder': ['nhneq04s', 'mirror'],
  'surface-eink': ['pbq54zfr', 'surfaces'], 'surface-plotter': ['jfm4e97e', 'surfaces'], 'thermal-puppy': ['05cze99w', 'audio'],
  // the MATERIALS board (#378): its cards open WORKSHOP
  'mat-loom': ['0t47ey59', 'workshop'], 'mat-knob': ['9942tpm6', 'workshop'], 'mat-grille': ['k6h584d5', 'workshop'], 'mat-marble': ['cbmez41j', 'workshop'],
  'mat-terrazzo': ['5wg1q77w', 'workshop'], 'mat-lens': ['pe6dn0fm', 'workshop'], 'mat-pool': ['bm0q7rq9', 'workshop'], 'mat-window': ['8705twys', 'workshop'],
  'mat-patch': ['6bka443r', 'workshop'], 'mat-rust': ['gt231wn2', 'workshop'], 'mat-candle': ['pymm8vf0', 'workshop'],
  'mat-knit': ['k8par51e', 'workshop'], 'mat-denim': ['5ccpsd8c', 'workshop'], 'mat-paper': ['ev8dqt4a', 'workshop'], 'mat-wood': ['zv5k2rra', 'workshop'],
  'mat-leather': ['9q3kgrk7', 'workshop'], 'mat-sand': ['ey87ejrb', 'workshop'], 'mat-mercury': ['qn7td5fx', 'workshop'], 'mat-thread': ['rh733bmf', 'workshop'],
  'mat-mud': ['r9kvhax6', 'workshop'], 'mat-lichtenberg': ['rxtyh8y2', 'workshop'], 'mat-erosion': ['2xeq5xxe', 'workshop'],
  // the #221 picks
  'ir-plasma': ['c67z8djy', 'ir'], 'gpu-moire': ['hxrn7e57', 'gpu'], 'heal-persist': ['aq49ah2w', 'heal'],
  'light-matte': ['a1tbjq54', 'light'], 'light-glass': ['n444xcy1', 'light'], 'sq-blob': ['ns450j4j', 'squares'], 'sq-sort': ['sfsr5e3y', 'squares'],
  'sq-beads': ['c5pv0ygb', 'squares'], 'sq-morph': ['4kgr5vej', 'squares'], 'fr-lyapunov': ['4fqq6940', 'fractals'],
}
/** The board a retired card's slug or uid lived on, else undefined. */
export const removedCardBoard = (key: string): string | undefined => {
  const k = key.toLowerCase()
  return (Object.hasOwn(removedCards, k) ? removedCards[k] : Object.values(removedCards).find(([uid]) => uid === k))?.[1]
}

/**
 * The board picker (docs/UX-PLAN.md §4.2): plain names and groups. UI only: ids, paths, OG pages and goldens
 * don't depend on them. Every board sits in exactly one group after START HERE, the curated tour
 * (`scripts/verify.ts` checks). One-line descriptions are in `./blurbs.ts`, lazy.
 */
const LABELS: Partial<Record<BoardId, string>> = { henry: 'MICRO UI', deerflow12: 'DASHBOARD', henry3: 'PERSONAL', ir: 'PROGRAMS', sim: 'LIVING', gpu: '500K DOTS', dash: 'CAR', kinetic: 'KINETIC TYPE', motion: 'MICRO MOTION', charts: 'CHARTS', watch: 'WATCH FACES', tree: 'WORLD TREE', frames: 'FRAMES' }
export const boardLabel = (id: string): string => LABELS[id as BoardId] ?? id.toUpperCase()
export const boardGroups = [
  { id: 'start', label: 'START HERE', boards: ['henry', 'mosaic', 'physics', 'heal', 'levels', 'instrument', 'cinema'] },
  { id: 'ui', label: 'INTERFACES', boards: ['henry', 'deerflow12', 'mosaic', 'henry3', 'metro', 'ride', 'audio', 'lock', 'components', 'surfaces', 'dash', 'motion', 'watch'] },
  { id: 'data', label: 'DATA', boards: ['live', 'world', 'departures', 'heartbeat', 'charts'] },
  { id: 'play', label: 'PLAY', boards: ['levels', 'arcade', 'physics', 'instrument', 'scope', 'mirror', 'heal', 'pond', 'workshop', 'kinetic', 'faces', 'tree', 'frames', 'optics', 'desk'] },
  { id: 'engine', label: 'ENGINE', boards: ['ir', 'sim', 'algorithms', 'squares', 'light', 'gpu', 'type', 'cinema', 'fractals', 'oldschool', 'scenes'] },
] as const satisfies readonly { id: string; label: string; boards: readonly BoardId[] }[]
export type BoardGroupId = typeof boardGroups[number]['id']
/** The group a board lives in (START HERE is a tour, not a home). */
export const groupOf = (id: string): BoardGroupId => boardGroups.find(g => g.id !== 'start' && (g.boards as readonly string[]).includes(id))?.id ?? 'start'
/** The board after `id` in its picker group (START HERE for a tour board), wrapping: the "Next board" link at the end
 * of a board (`NextBoard`), in its static block and on the card page of a one-card board (#540). */
export function nextBoard(id: string): string {
  const list = boardGroups.find(g => g.id === 'start' && (g.boards as readonly string[]).includes(id))?.boards ?? boardGroups.find(g => g.id === groupOf(id))!.boards
  return (list as readonly string[])[((list as readonly string[]).indexOf(id) + 1) % list.length]
}
/** Boards that stream live data: the header shows LIVE while one is open. */
export const liveBoards: readonly string[] = ['live', 'world', 'surfaces'] satisfies BoardId[]

const loaded = new Map<string, Promise<BoardDef>>()
/** The boards whose chunks have landed: a card page opened in the app draws on its first frame (`cachedBoard`). */
const resolved = new Map<string, BoardDef>()
/** Waits between tries of a board chunk: a network blip heals, a chunk gone with an old deploy fails in about 2 s. */
const RETRY_MS = [500, 1500]
/** A failed board stays failed this long, so a re-render (React's `use()`, the next worker frame) fetches nothing. */
export const FAILED_HOLD_MS = 30_000
const pause = (ms: number) => new Promise(r => setTimeout(r, ms))
async function tryLoad(load: () => Promise<BoardContents>): Promise<BoardContents> {
  for (let i = 0; ; i++) {
    try { return await load() } catch (e) { if (i >= RETRY_MS.length) throw e; await pause(RETRY_MS[i]) }
  }
}
/** A board whose chunk has already landed, else undefined. */
export const cachedBoard = (id: string): BoardDef | undefined => resolved.get(id)
/**
 * The board's definition, loading its chunk on first call (an unknown id loads the first board).
 * Returns the same promise for the same id, so React's `use()` can suspend on it. A failed fetch is tried three
 * times in all, then the rejection is kept for `FAILED_HOLD_MS` (the card or board shows its error state); an
 * open after that tries again. Dropping it at once would hand `use()` a fresh import on every render, an endless
 * loop of requests for a chunk that a new deploy removed.
 */
export function loadBoard(id: string): Promise<BoardDef> {
  const entry = boardManifest.find(b => b.id === id) ?? boardManifest[0]
  let p = loaded.get(entry.id)
  if (!p) {
    const { load, ...meta } = entry
    const q: Promise<BoardDef> = tryLoad(load).then((contents: BoardContents) => {
      registerPresets(contents.items)
      const def = { ...meta, ...contents }
      resolved.set(entry.id, def)
      return def
    })
    q.catch(() => setTimeout(() => { if (loaded.get(entry.id) === q) loaded.delete(entry.id) }, FAILED_HOLD_MS))
    loaded.set(entry.id, p = q)
  }
  return p
}
/**
 * Start fetching a board's chunk ahead of an open (a pick, or intent: src/site/prefetch.ts). Quiet, one try: a failure
 * reloads nothing and leaves nothing held, so the open fetches again and its own failure reloads (src/site/stale-deploy.ts).
 */
export const prefetchBoard = (id: string) => {
  const entry = boardManifest.find(b => b.id === id) ?? boardManifest[0]
  if (!loaded.has(entry.id)) prefetching(entry.load).then(() => loadBoard(entry.id), () => {}).catch(() => {})
}
/** A preset by id from any board (gallery, `?card=`): the catalog names its board, so one chunk loads. An id the
 * catalog doesn't list loads every board chunk. */
export async function findPreset(id: string): Promise<WidgetPreset | undefined> {
  const { catalog } = await import('./catalog')
  const want = resolveCardId(id), row = catalog.find(r => r[0] === id || r[0] === want)
  if (row) return (await loadBoard(row[2])).items.find(i => i.id === row[0])
  const all = await Promise.all(boardManifest.map(b => loadBoard(b.id)))
  for (const b of all) { const p = b.items.find(i => i.id === id); if (p) return p }
}
