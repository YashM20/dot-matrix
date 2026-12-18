/**
 * Board 3 — DeerFlow Mosaic AIoT command center (public/images/HQIky8PaoAEHCij.jpg).
 * TILE cards (144×144): "NN  TITLE" labels with the card number in red, a small grey glyph top-right,
 * 5×7 captions on the card pitch, values on a 1–1.3 lattice, heroes as big single dots on a 2–3 lattice.
 * Photo-like content (thermal mug, car, desk scene) is a procedural luminance field in cell space.
 * The cards live by kind: `./mosaic-photo.ts` (thermal, EV charge, vision camera), `./mosaic-charts.ts` (Codex usage,
 * fitness rings, sleep), `./mosaic-apps.ts` (mini game, AI assistant, DeerFlow agent) and `./mosaic-xray.ts` (the
 * X-ray belt); what they share (header, captions, frames, cell fields) is in `./mosaic-kit.ts`.
 */
import { TILE, type WidgetPreset } from '../types'
import { numberBoard } from '../numbered'
import { prepareXray, xrayControls, xrayHasState, xrayLayers, xrayPlaying } from './mosaic-xray'
import { menuGlyph, num, photoStyle } from './mosaic-kit'
import { evCharge, thermalMonitor, visionCamera } from './mosaic-photo'
import { codexUsage, fitnessRings, henrySleep } from './mosaic-charts'
import { aiAssistant, deerflowAgent, miniGame } from './mosaic-apps'

export { aiAssistant, codexUsage, deerflowAgent, evCharge, fitnessRings, henrySleep, miniGame, thermalMonitor, visionCamera }

// ── 10 X-ray belt (#461): ./mosaic-xray.ts ──────────────────────────────────────────────────────────────────────
export const xrayBelt: WidgetPreset = {
  id: 'xray-belt', name: 'X-Ray Belt', label: 'X-RAY BELT', numbered: true, group: 'photo', chrome: 'dots', inset: 'dark', animated: true, concept: false,
  grid: TILE, style: photoStyle, defaults: { scrub: 0, clear: 0, belt: 0 }, controls: xrayControls, playing: xrayPlaying,
  localState: xrayHasState, prepare: prepareXray,
  credit: { by: ['Mattes'], title: 'X-ray luggage screening at Suvarnabhumi Airport (Wikimedia Commons)', source: 'https://commons.wikimedia.org/wiki/File:Luggage_screening_at_VTBS.JPG', note: 'mood: packed bags on a scanner screen' },
  layers: ctx => [num(xrayBelt), ...menuGlyph, ...xrayLayers(ctx)],
}

export const mosaicBoard = numberBoard([thermalMonitor, evCharge, codexUsage, fitnessRings, henrySleep, miniGame, aiAssistant, visionCamera, deerflowAgent, xrayBelt])
