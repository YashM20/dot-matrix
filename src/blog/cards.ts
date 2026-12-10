/**
 * The live cards the blog embeds (figures and index thumbnails), by preset id. Each board module is imported on its own (the same chunks the
 * boards use), so a post fetches only the boards its figures show. The manifest and the catalog stay out of this
 * entry on purpose: importing them here would split them out of the site's first load into a shared chunk.
 * A card id the table doesn't know renders as a missing-card note (`LiveCard.tsx`).
 */
import type { Source } from '../data/source'
import type { WidgetPreset } from '../widgets/types'
import { registerPresets } from '../widgets/registry'

interface Loaded { items: readonly WidgetPreset[]; sources?: readonly Source[] }
const BOARDS: Record<string, () => Promise<Loaded>> = {
  henry: () => import('../widgets/boards/henry').then(m => ({ items: m.henryBoard })),
  deerflow12: () => import('../widgets/boards/deerflow12').then(m => ({ items: m.deerflow12Board })),
  audio: () => import('../widgets/boards/audio').then(m => ({ items: m.audioBoard })),
  departures: () => import('../widgets/boards/departures').then(m => ({ items: m.departuresBoard })),
  ir: () => import('../widgets/boards/ir').then(m => ({ items: m.irBoard })),
  gpu: () => import('../widgets/boards/gpu').then(m => ({ items: m.gpuBoard })),
  pond: () => import('../widgets/boards/pond/index').then(m => ({ items: m.pondBoard, sources: m.pondSources })),
  light: () => import('../widgets/boards/light').then(m => ({ items: m.lightBoard })),
  squares: () => import('../widgets/boards/squares').then(m => ({ items: m.squaresBoard })),
  workshop: () => import('../widgets/boards/workshop').then(m => ({ items: m.workshopBoard, sources: m.workshopSources })),
  components: () => import('../widgets/boards/components').then(m => ({ items: m.componentsBoard })),
  heartbeat: () => import('../widgets/boards/heartbeat').then(m => ({ items: m.heartbeatBoard })),
  live: () => import('../widgets/boards/live').then(m => ({ items: m.liveBoard, sources: m.liveSources })),
  // the quakes feed only: the ISS polls every 10 s, and a post's cards carry no data-card-id for its in-view pause
  world: () => import('../widgets/boards/world').then(m => ({ items: m.worldBoard, sources: m.worldSources.filter(s => s.id === 'quakes') })),
}
/** Card id → its board (the rows of src/widgets/catalog.ts the posts use). */
const CARD_BOARD: Record<string, keyof typeof BOARDS> = {
  'home-clock': 'henry', timer: 'henry', weather: 'henry', 'device-overview': 'deerflow12', 'audio-levels': 'audio', 'level-03': 'audio', departures: 'departures',
  'ir-ripple': 'ir', 'ir-dial': 'ir', 'gpu-plasma': 'gpu',
  'pond-koi': 'pond', 'pond-jelly': 'pond', 'pond-marble': 'pond', 'pond-plankton': 'pond', 'light-torch': 'light', 'sq-stack': 'squares', 'sq-teletext': 'squares',
  'mat-frost': 'workshop', 'mat-kintsugi': 'workshop', 'mat-fold': 'workshop',
  'ui-knob': 'components', 'hb-agent': 'heartbeat',
  'live-weather': 'live', 'live-contribs': 'live', 'live-aurora': 'live', 'world-quakes': 'world',
}

/** Whether a post can show this card (the blog's checks read it: scripts/verify/blog-posts.ts). */
export const knowsCard = (id: string): boolean => Object.prototype.hasOwnProperty.call(CARD_BOARD, id)

export interface PostCard { preset: WidgetPreset; sources?: readonly Source[] }
const boards = new Map<string, Promise<Loaded>>()

/** The card and its board's live sources; undefined for an id the table doesn't know. */
export async function loadCard(id: string): Promise<PostCard | undefined> {
  const board = CARD_BOARD[id]
  if (!board) return undefined
  let p = boards.get(board)
  if (!p) {
    p = BOARDS[board]().then(b => { registerPresets(b.items); return b })
    p.catch(() => boards.delete(board)) // a failed fetch (offline, new deploy) retries next time
    boards.set(board, p)
  }
  const b = await p, preset = b.items.find(i => i.id === id)
  return preset && { preset, sources: b.sources }
}
