/**
 * A main-thread card's entrance (#794, src/components/liveCpu.ts): /desk/'s printer re-ran its layers through the whole
 * sampler on each of its five reveal frames, since the reveal masked the frame it kept and the next frame could not
 * reuse it. Checks:
 *  - the printer's frames through an entrance (blank, reveal, last reveal frame, live) are the old path's dot for dot:
 *    a whole sample, masked while it enters; a live frame's diff base is what the canvas shows;
 *  - after the first reveal frame, a card that marks dirty cells samples only those, and a stable frame is not sampled
 *    again (main sampled every cell on every reveal frame);
 *  - `revealInto` leaves its source whole and gives what `revealBuffer` gives.
 * On its own: `pnpm exec tsx scripts/verify/live-reveal.ts`.
 */
import { checker, type Assert } from '../lib/check'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import type { Field, GridConfig, Layer } from '../../src/engine/types'

const hash = (b: DotBuffer) => {
  const parts = [`${b.n}|${b.palette.join(',')}`]
  for (let i = 0; i < b.n; i++) parts.push(`${b.x[i]},${b.y[i]},${b.r[i]},${b.opacity[i]},${b.tone[i]}`)
  return parts.join(';')
}

export async function liveRevealChecks(assert: Assert) {
  const { liveCpu } = await import('../../src/components/liveCpu')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { stampDirty } = await import('../../src/engine/sampler/dirty')
  const { stableLayers } = await import('../../src/engine/sampler/repeat')
  const { ease, duration, maskByName, revealBuffer, revealInto } = await import('../../src/engine/motion')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const { withChrome } = await import('../../src/widgets/types')
  const { deskPrinter, resetDesk } = await import('../../src/widgets/boards/desk')

  const FPS = 12, DUR = duration.enter / 1000
  const pAt = (i: number) => (i === 0 ? 0 : i / FPS >= DUR ? (i / FPS - DUR < 1 / FPS ? 1 : -1) : ease.decelerate(i / FPS / DUR))
  const areaOf = (g: GridConfig) => ({ cols: g.cols, rows: g.rows, pitch: g.pitch ?? 2.25, mask: maskByName('bayer'), edge: .06 })

  // 1) the printer through an entrance and on: the old path's frames, the diff base the canvas shows
  {
    resetDesk()
    const lf = withChrome(deskPrinter), g = deskPrinter.grid, s = deskPrinter.style, data = { ...deskPrinter.defaults }, area = areaOf(g)
    // a theme of its own keeps the reference out of the sampler's repeat cache, so neither side reads the other's frame
    const refTheme = { ...dot480 }, ref = createDotBuffer(g.cols * g.rows), kept = liveCpu(g.cols * g.rows)
    let bad = '', reveals = 0, onCanvas = ''
    for (let i = 0; i < 40 && !bad; i++) {
      const p = pAt(i), t = 1.3 + i / FPS
      const all = lf({ t, frame: i, data, grid: g })
      if (p === 0) { onCanvas = hash(kept.blank()); continue }
      sampleLayersInto(all, g, s, refTheme, ref)
      if (p > 0 && p < 1) { revealBuffer(ref, { ...area, p }); reveals++ }
      const f = kept.frame(all, g, s, dot480, p, area, true)
      if (!f) { if (onCanvas !== hash(ref)) bad = `t=${t.toFixed(3)}: skipped a frame the canvas does not show`; continue }
      if (hash(f.buf) !== hash(ref)) bad = `t=${t.toFixed(3)} p=${p.toFixed(3)}: frame differs from a whole sample`
      else if (f.from && hash(f.from) !== onCanvas) bad = `t=${t.toFixed(3)}: diff base is not what the canvas shows`
      onCanvas = hash(f.buf)
    }
    kept.dispose(); resetDesk()
    assert('live reveal: the printer\'s entrance and live frames match a whole sample, masked while it enters (#794)', !bad && reveals >= 4, bad || `${reveals} reveal frames`)
  }

  // 2) cost: after the first reveal frame a dirty card samples only its dirty cells, a stable one nothing
  {
    const g: GridConfig = { cols: 32, rows: 32, pitch: 2.25 }, s = deskPrinter.style, area = areaOf(g)
    let calls = 0
    const field: Field = (u, v) => { calls++; return (u + v) / 2 }
    const box: [number, number, number, number] = [0, 0, 3, 3]
    let tok = 0
    const dirtyFrame = () => stampDirty([{ field, toneOf: () => 'value', dirty: box }], tok, ++tok)
    const stable = stableLayers([{ field, toneOf: () => 'value' }])
    const run = (next: () => Layer[]) => {
      const kept = liveCpu(g.cols * g.rows), per: number[] = []
      for (let i = 1; pAt(i) > 0 && pAt(i) < 1; i++) { calls = 0; kept.frame(next(), g, s, dot480, pAt(i), area, true); per.push(calls) }
      kept.dispose()
      return per
    }
    const d = run(dirtyFrame), st = run(() => stable), cells = g.cols * g.rows, win = (box[2] + 1) * (box[3] + 1)
    const dirtyOk = d.length >= 4 && d[0] >= cells && d.slice(1).every(n => n > 0 && n <= win * 4)
    const stableOk = st.length >= 4 && st[0] >= cells && st.slice(1).every(n => n === 0)
    assert('live reveal: reveal frames after the first sample only the dirty cells, or nothing for a stable frame (#794)', dirtyOk && stableOk,
      `field calls per reveal frame: dirty ${d.join(',')}, stable ${st.join(',')} (${cells} cells)`)
  }

  // 3) revealInto: revealBuffer's frame, its source untouched
  {
    const lf = withChrome(deskPrinter), g = deskPrinter.grid
    const src = sampleLayersInto(lf({ t: 2, frame: 0, data: { ...deskPrinter.defaults }, grid: g, pure: true }), g, deskPrinter.style, dot480, createDotBuffer(g.cols * g.rows))
    const before = hash(src), baseStart = src.baseStart, dirtyId = src.dirtyId, area = { ...areaOf(g), p: .4 }
    const out = revealInto(src, createDotBuffer(16), area)
    const copy = createDotBuffer(src.n)
    copy.x.set(src.x.subarray(0, src.n)); copy.y.set(src.y.subarray(0, src.n)); copy.r.set(src.r.subarray(0, src.n))
    copy.opacity.set(src.opacity.subarray(0, src.n)); copy.tone.set(src.tone.subarray(0, src.n)); copy.n = src.n; copy.palette = src.palette
    revealBuffer(copy, area)
    assert('live reveal: revealInto gives revealBuffer\'s frame and leaves its source whole (#794)',
      hash(out) === hash(copy) && hash(src) === before && src.baseStart === baseStart && src.dirtyId === dirtyId && out.n > 0 && out.n < src.n,
      `${out.n} of ${src.n} dots`)
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/live-reveal.ts')) {
  const { assert, done } = checker('live-reveal')
  await liveRevealChecks(assert)
  done('live-reveal: all checks passed')
}
