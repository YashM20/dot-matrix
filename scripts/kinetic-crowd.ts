/**
 * Checks for KINETIC's CROWD card (#460, src/widgets/boards/kinetic-crowd*.ts), run from ./kinetic.ts:
 * - every word fits the stunt section whole (one or two lines, nothing clipped, a seat of ground round it), and the
 *   seats that carry ink are at least 2 cells apart, so the word stays legible on a phone;
 * - the rest frame shows the board's word: its white cards are exactly the word's ink seats;
 * - one red: at rest only the late fan's card, and none once the visitor wakes them;
 * - reduced motion holds the rest frame; the loop wraps on its period;
 * - a wave pressed on a still asks for the clock (`playing`), runs on it and gives it back once it has crossed;
 * - the control boxes sit inside the card, and the late fan's box covers the late fan.
 * Also runnable alone: `npx tsx scripts/kinetic-crowd.ts`.
 */
import { GW, bitsOf, wordData } from '../src/engine/kinetic/word'
import { dot480 } from '../src/engine/theme/tokens'
import { CONTROLS, LATE, PERIOD, crowdPlaying, ktCrowd, resetCrowd } from '../src/widgets/boards/kinetic-crowd'
import { COLS, INK, ROWS, ROWS_OF, codeAt, seatX, wordLines, wordRaster } from '../src/widgets/boards/kinetic-crowd-stand'
import { sampleCard, type CtxExtra } from './lib/cards'

type Assert = (name: string, cond: boolean, detail?: string) => void
const WORDS = ['KINETIC', 'A', 'GO', 'HELLO WORLD', 'ABCDEFGHIJKL', 'GO 42!', 'STADIUM']
const pitch = 2.25
const inStand = (y: number) => y / pitch > ROWS_OF[0].y - 2 && y / pitch < ROWS_OF[ROWS - 1].y + 1

export function crowdChecks(assert: Assert): void {
  // ── the word on the stand ──────────────────────────────────────────────────────────────────────────
  {
    const bad: string[] = []
    for (const w of WORDS) {
      const r = wordRaster(w), lines = wordLines(w)
      let ink = 0, edge = false, minP = Infinity
      for (let j = 0; j < ROWS; j++) for (let c = 0; c < COLS; c++) if (codeAt(r, c, j) === INK) {
        ink++
        if (c === 0 || j === 0 || c === COLS - 1 || j === ROWS - 1) edge = true
        minP = Math.min(minP, ROWS_OF[j].p)
      }
      const bits = lines.join('').split('').reduce((n, ch) => n + bitsOf(ch).flat().filter(Boolean).length, 0)
      const whole = [1, 2, 3].some(s => ink === bits * s * s)
      const wide = Math.max(...lines.map(l => l.length * (GW + 1) - 1))
      if (!whole || edge || minP < 2 || wide > COLS - 2 || lines.length > 2) bad.push(`${w} (ink ${ink}/${bits}, edge ${edge}, pitch ${minP.toFixed(2)}, ${lines.length} lines)`)
    }
    assert('crowd: every word fits the section whole, a seat of ground round it, its ink seats ≥ 2 cells apart', bad.length === 0, bad.join('; ') || `${WORDS.length} words, ${COLS} × ${ROWS} seats`)
  }
  const at = (t: number, extra: CtxExtra = {}) => { resetCrowd(); return sampleCard(ktCrowd, t, ktCrowd.style, undefined, extra) }
  const red = (d: { color: string }) => d.color === dot480.dotActive
  {
    const wrong: string[] = []
    for (const w of ['KINETIC', 'GOAL', 'HELLO WORLD']) {
      const dots = at(0, { reducedMotion: true, data: wordData(w) }), r = wordRaster(w)
      let ink = 0
      for (let j = 0; j < ROWS; j++) for (let c = 0; c < COLS; c++) if (codeAt(r, c, j) === INK) ink++
      const white = dots.filter(d => d.color === dot480.value && inStand(d.y)).length
      if (white !== ink) wrong.push(`${w}: ${white} white cards for ${ink} ink seats`)
    }
    assert('crowd: the rest frame spells the board\'s word (its white cards are the word\'s ink seats)', wrong.length === 0, wrong.join('; '))
  }
  // ── one red, the late fan ──────────────────────────────────────────────────────────────────────────
  {
    const rest = at(0, { reducedMotion: true }).filter(red), [lx, ly] = [seatX(LATE.j, LATE.c), ROWS_OF[LATE.j].y]
    const onFan = rest.length === 1 && Math.abs(rest[0].x / pitch - .5 - lx) < .6 && Math.abs(rest[0].y / pitch - .5 - ly) < .6
    resetCrowd()
    const still = { reducedMotion: true, focus: 'late', pressed: 'late' }
    sampleCard(ktCrowd, 0, ktCrowd.style, undefined, still)
    const woken = sampleCard(ktCrowd, 0, ktCrowd.style, undefined, { ...still, data: { late: 1 } }).filter(red).length
    let loopRed = 0
    for (let t = 0; t < PERIOD; t += .5) loopRed = Math.max(loopRed, at(t).filter(red).length)
    assert('crowd: one red (the late fan\'s card at rest, none once woken, never more than one card in the loop)', onFan && woken === 0 && loopRed === 1, `${rest.length} red at rest, ${woken} woken, ${loopRed} max in the loop`)
  }
  // ── reduced motion, the loop, the wave on a still ──────────────────────────────────────────────────
  {
    const key = (t: number, extra: CtxExtra = {}) => JSON.stringify(at(t, extra))
    const held = key(2.5, { reducedMotion: true }) === key(0, { reducedMotion: true }) && key(0, { reducedMotion: true }) === key(0)
    const loops = [1.25, 4.5, 8.75, 13.5].every(t => key(t) === key(t + PERIOD))
    const moves = new Set([0, 4.5, 8.75, 13.5, 17].map(t => key(t))).size === 5
    assert('crowd: reduced motion holds the rest frame (the loop\'s own start), the loop wraps and moves', held && loops && moves, `held ${held}, loops ${loops}, moves ${moves}`)

    resetCrowd()
    const s = { reducedMotion: true, focus: 'sec1', pressed: 'sec1' }
    const restKey = JSON.stringify(sampleCard(ktCrowd, 0, ktCrowd.style, undefined, s))
    sampleCard(ktCrowd, 0, ktCrowd.style, undefined, { ...s, data: { sec1: 1 } })
    const asks = crowdPlaying()
    const run = { reducedMotion: true, playing: true }
    sampleCard(ktCrowd, 10, ktCrowd.style, undefined, run)
    const mid = JSON.stringify(sampleCard(ktCrowd, 10.4, ktCrowd.style, undefined, run))
    const midPlaying = crowdPlaying()
    sampleCard(ktCrowd, 13, ktCrowd.style, undefined, run)
    const done = !crowdPlaying()
    resetCrowd()
    assert('crowd: a wave pressed on a still asks for the clock, runs on it and gives it back', asks && midPlaying && mid !== restKey && done, `asks ${asks}, running ${midPlaying}, moved ${mid !== restKey}, done ${done}`)
  }
  // ── controls ───────────────────────────────────────────────────────────────────────────────────────
  {
    const out = CONTROLS.filter(c => { const [x, y, w, h] = c.box; return x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 144 || y + h > 144 }).map(c => c.key)
    const lb = CONTROLS.find(c => c.key === 'late')!.box, lx = seatX(LATE.j, LATE.c), ly = ROWS_OF[LATE.j].y
    const covers = lx >= lb[0] && lx <= lb[0] + lb[2] && ly >= lb[1] && ly <= lb[1] + lb[3]
    assert('crowd: control boxes inside the card, the late fan\'s box on the late fan', out.length === 0 && covers, out.join(', ') || `late box ${lb.join(' ')}`)
  }
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('kinetic-crowd')
  crowdChecks(assert)
  done()
}
