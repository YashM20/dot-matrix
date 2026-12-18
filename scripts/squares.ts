/**
 * Checks for the squares track, phase Q1 (docs/living-matter/Q-squares.md §2.7): join masks, joined-cell geometry,
 * the sampler's join pass and its hook points, the DotBuffer channels and worker round trip, the Canvas and SVG
 * join paths, and the Squares board (Tetris sim, quads, blob accent, ink, frame budget).
 * Called from verify.ts (`squaresChecks(assert)`); also runnable alone: `npx tsx scripts/squares.ts`.
 * Pixel parity across SVG / Canvas / WebGL lives in the browser probe `scripts/squares-browser.ts`.
 * Timings are printed; budgets scale by a measured load factor so a busy box doesn't fail them.
 */
import { installSquares } from '../src/engine/squares'
import { squareStyle } from '../src/widgets/boards/squares'
import { loadFactor, type Assert } from './squares-kit'
import { joinChecks } from './squares-joins'
import { rectChecks } from './squares-rect'
import { formChecks } from './squares-forms'
import { boardChecks } from './squares-board'

export function squaresChecks(assert: Assert): void {
  installSquares()
  const load = loadFactor()
  console.log(`  squares: load factor ${load.toFixed(2)} (timing budgets scale by it)`)
  const style = squareStyle, grid = { cols: 24, rows: 24, pitch: 2.25 }
  joinChecks(assert, style, grid)
  rectChecks(assert, style)
  formChecks(assert, style, grid)
  boardChecks(assert, style, load)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('squares')
  squaresChecks(assert)
  done()
}
