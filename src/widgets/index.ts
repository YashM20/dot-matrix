import type { WidgetPreset } from './types'
import { henryBoard } from './boards/henry'
import { deerflow12Board } from './boards/deerflow12'
import { mosaicBoard } from './boards/mosaic'
import { henry3Board } from './boards/henry3'
import { metroBoard } from './boards/metro'
import { rideBoard } from './boards/ride'
import { audioBoard } from './boards/audio'
import { componentsBoard } from './boards/components'
import { departuresBoard } from './boards/departures'
import { instrumentBoard, instrumentShared } from './boards/instrument'
import { irBoard } from './boards/ir'
import { cinemaBoard } from './boards/cinema'
import { lightBoard } from './boards/light'
import { levelsBoard } from './boards/levels'
import { heartbeatBoard } from './boards/heartbeat'
import { simBoard } from './boards/sim'
import { physicsBoard, physicsSources } from './boards/physics'
import { lockBoard } from './boards/glyph'
import { liveBoard, liveSources } from './boards/live'
import { mirrorBoard } from './boards/mirror'
import { gpuBoard } from './boards/gpu'
import { surfacesBoard, surfacesSources } from './boards/surfaces'
import { typeBoard } from './boards/type'
import { scopeBoard, scopeShared } from './boards/scope'
import { healBoard } from './boards/heal'
import { algorithmsBoard } from './boards/algorithms'
import { squaresBoard } from './boards/squares'
import { fractalsBoard } from './boards/fractals'
import { pondBoard, pondSources } from './boards/pond/index'
import { workshopBoard, workshopSources } from './boards/workshop'
import { oldschoolBoard } from './boards/oldschool'
import { scenesBoard } from './boards/scenes'
import { dashBoard, dashShared } from './boards/dash'
import { kineticBoard, kineticShared } from './boards/kinetic'
import { facesBoard } from './boards/faces'
import { chartsBoard } from './boards/charts'
import { motionBoard } from './boards/motion'
import { watchBoard } from './boards/watch'
import { worldBoard, worldSources } from './boards/world'
import { treeBoard } from './boards/tree'
import { framesBoard } from './boards/frames'
import { arcadeBoard } from './boards/arcade'
import { opticsBoard } from './boards/optics'
import { deskBoard } from './boards/desk'
import { boardIds, boardManifest, resolveBoardId, resolveCardId, type BoardContents, type BoardDef, type BoardId, type BoardMeta } from './manifest'
import { registerPresets } from './registry'

/**
 * Eager registry: every board with its cards, for scripts and the playground. The app shell imports `./manifest`
 * instead (one lazy chunk per board; titles, columns and density come from there), and so does the sample worker,
 * which loads only the board of the card it is asked for (`src/workers/sampleWorker.ts`).
 */
const contents = {
  henry: { items: henryBoard },
  deerflow12: { items: deerflow12Board },
  mosaic: { items: mosaicBoard },
  henry3: { items: henry3Board },
  metro: { items: metroBoard },
  ride: { items: rideBoard },
  audio: { items: audioBoard },
  departures: { items: departuresBoard },
  instrument: { items: instrumentBoard, shared: instrumentShared },
  ir: { items: irBoard },
  cinema: { items: cinemaBoard },
  light: { items: lightBoard },
  levels: { items: levelsBoard },
  heartbeat: { items: heartbeatBoard },
  sim: { items: simBoard },
  lock: { items: lockBoard },
  live: { items: liveBoard, sources: liveSources },
  mirror: { items: mirrorBoard },
  gpu: { items: gpuBoard },
  surfaces: { items: surfacesBoard, sources: surfacesSources },
  components: { items: componentsBoard },
  type: { items: typeBoard },
  physics: { items: physicsBoard, sources: physicsSources },
  scope: { items: scopeBoard, shared: scopeShared },
  heal: { items: healBoard },
  algorithms: { items: algorithmsBoard },
  pond: { items: pondBoard, sources: pondSources },
  squares: { items: squaresBoard },
  fractals: { items: fractalsBoard },
  workshop: { items: workshopBoard, sources: workshopSources },
  oldschool: { items: oldschoolBoard },
  scenes: { items: scenesBoard },
  dash: { items: dashBoard, shared: dashShared },
  kinetic: { items: kineticBoard, shared: kineticShared },
  faces: { items: facesBoard },
  charts: { items: chartsBoard },
  motion: { items: motionBoard },
  watch: { items: watchBoard },
  world: { items: worldBoard, sources: worldSources },
  tree: { items: treeBoard },
  frames: { items: framesBoard },
  arcade: { items: arcadeBoard },
  optics: { items: opticsBoard },
  desk: { items: deskBoard },
} satisfies Record<BoardId, BoardContents>
export const boards: BoardDef[] = boardManifest.map(({ load: _load, ...meta }: BoardMeta & { load: unknown }) => ({ ...meta, ...contents[meta.id as BoardId] }))
export { boardIds }
export const boardById = (id: string): BoardDef | undefined => { const key = resolveBoardId(id); return boards.find(b => b.id === key) }

export const widgetPresets: WidgetPreset[] = boards.flatMap(b => b.items)
export const widgetById = (id: string): WidgetPreset | undefined => { const key = resolveCardId(id); return widgetPresets.find(p => p.id === id) ?? (key !== id ? widgetPresets.find(p => p.id === key) : undefined) }

registerPresets(widgetPresets)

export type { BoardContents, BoardDef, BoardMeta } from './manifest'
export * from './types'
