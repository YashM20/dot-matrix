/**
 * Checks for KINETIC's CROWD card (#460, src/widgets/boards/kinetic-crowd*.ts), run from ./kinetic.ts:
 * - every word fits the stunt section whole (one or two lines, nothing clipped, a seat of ground round it), and the
 *   seats that carry ink are at least 2 cells apart, so the word stays legible on a phone;
 * - the rest frame shows the board's word: its white cards are exactly the word's ink seats;
 * - one red: at rest only the late fan's card, and none once the visitor wakes them;
 * - reduced motion holds the rest frame; the loop wraps on its period;
 * - a wave pressed on a still asks for the clock (`playing`), runs on it and gives it back once it has crossed;
 * - people, not seats (#513): every stunt fan has a head over their card, the roof band holds floodlights across the
 *   card, and the near tier's fans put their arms up as the crest passes them (a quarter or more at once);
 * - the control boxes sit inside the card, and the late fan's box covers the late fan.
 * Also runnable alone: `npx tsx scripts/kinetic-crowd.ts`.
 */
import { GW, bitsOf, wordData } from '../src/engine/kinetic/word'
import { dot480 } from '../src/engine/theme/tokens'
import { CONTROLS, LATE, PERIOD, crowdLayers, crowdPlaying, ktCrowd, resetCrowd, tierRaised } from '../src/widgets/boards/kinetic-crowd'
import { TIER_COUNT, tierX } from '../src/widgets/boards/kinetic-crowd-tier'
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
  // ── people, not seats (#513) ───────────────────────────────────────────────────────────────────────
  {
    resetCrowd()
    const layers = crowdLayers({ t: 0, reducedMotion: true, data: { ...ktCrowd.defaults } } as never)
    const small = layers.filter(l => l.sites && l.tone === 'mid' && (l.size ?? 1) <= 1.25).flatMap(l => l.sites!)
    let bare = 0
    for (let j = 0; j < ROWS; j++) for (let c = 0; c < COLS; c++) {
      const x = seatX(j, c), { y, p } = ROWS_OF[j]
      if (!small.some(([hx, hy]) => Math.abs(hx - x) <= .3 * p && hy < y && hy > y - p)) bare++
    }
    assert('crowd: every fan in the stunt has a head over their card (people, not seats)', bare === 0, `${bare} of ${ROWS * COLS} seats without a head`)
    const rows = (dots: { x: number; y: number }[], a: number, b: number) => dots.filter(d => d.y / pitch >= a && d.y / pitch < b)
    const rest = at(0, { reducedMotion: true })
    const band = rows(rest, 11, 24), xs = band.map(d => d.x / pitch)
    const fills = band.length >= 100 && Math.min(...xs) < 20 && Math.max(...xs) > 124
    assert('crowd: the roof band over the stand is filled (floodlights across)', fills,
      `${band.length} roof dots over cols ${Math.round(Math.min(...xs))}–${Math.round(Math.max(...xs))}`)
    // the near tier in the wave that brings in COUNT 3 (the scene starts 3.75 s into the clock): none up at rest; while
    // the crest is over the stand at least a quarter of the fans have their arms up, the ones in front of it; and
    // every fan has had them up once the wave has crossed
    const up = (t: number, extra: CtxExtra = {}) => { at(t, extra); return tierRaised() }
    const bits = (r: number) => Array.from({ length: TIER_COUNT }, (_, n) => (r >> n) & 1)
    const still = up(0, { reducedMotion: true })
    let fewest = TIER_COUNT, ever = 0, far = 0
    for (let t = 3.75; t < 5.4; t += .05) {
      const r = up(t), crest = (t - 3.75) * 34 - 3.2, x = seatX(ROWS - 1, 0) + crest * ROWS_OF[ROWS - 1].p
      ever |= r
      if (crest > 4 && crest < COLS - 4) fewest = Math.min(fewest, bits(r).reduce((a, b) => a + b, 0))
      bits(r).forEach((b, n) => { if (b && Math.abs(tierX(n) - x) > 30) far++ })
    }
    const all = bits(ever).every(Boolean)
    assert('crowd: the near tier puts its arms up as the wave passes (a quarter or more of the fans at the crest, every fan once, none at rest)',
      still === 0 && fewest * 4 >= TIER_COUNT && all && far === 0, `${fewest} of ${TIER_COUNT} up at the crest at least, all ${all}, ${far} up far from it, ${bits(still).filter(Boolean).length} at rest`)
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
