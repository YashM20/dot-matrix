/**
 * #19 checks (E7 task 2, zoom and cached bitmaps): a zoomed-out frame draws at one resolution, the zoom counts as moving
 * until it settles, animated frames refresh slower zoomed out or zooming, and the bitmap cache keeps still frames by
 * frame id and card version, least recently used first out, closing every bitmap it drops. A model of the perf probe's
 * zoom sweep counts re-samples with the old rule and the new one. `pnpm verify` runs them (group `editor-zoom`).
 * Alone: `node_modules/.bin/tsx scripts/editor/zoom.ts`.
 */
import { resolutionFor } from '../../src/components/editor/render'
import { bitmapCache, frameK, LIVE_MS, OUT_MS, OUT_PX, refreshMs, SETTLE_MS, zoomedOut, zoomWatch, type Bits } from '../../src/components/editor/zoomCache'
import { ZOOM_MAX, ZOOM_MIN } from '../../src/components/editor/input'

type Assert = (name: string, cond: boolean, detail?: string) => void

/** The perf probe's zoom (scripts/editor-browser/perf.ts): Ctrl+wheel 40 every 16 ms, direction flipped every 30 events, 3 s. */
function sweep(z0: number, ms = 3000) {
  const zs: { now: number; z: number }[] = []
  let z = z0
  for (let i = 0, now = 0; now < ms; i++, now += 16) {
    const dir = Math.floor(i / 30) % 2 ? -1 : 1
    z = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, z * Math.exp(-40 * dir * .0045)))
    zs.push({ now, z })
  }
  return zs
}

export function editorZoomChecks(assert: Assert) {
  // a TILE-like frame: 64 × 64 cells at a 4 px pitch
  const pitch = 4, w = 256, h = 256
  const outKs = new Set([.1, .2, .3, .4, .5].map(z => frameK(z, 1, w, h, pitch)))
  assert('#19 zoom: a frame is zoomed out once its dots are 2 CSS px apart or closer, and draws at one resolution across the whole zoomed-out range',
    zoomedOut(.5, pitch) && !zoomedOut(.6, pitch) && zoomedOut(1, 2) && !zoomedOut(1, 4) && outKs.size === 1 && [...outKs][0] === resolutionFor(OUT_PX / pitch, 1, w, h), [...outKs].join(','))
  assert('#19 zoom: zoomed in, a frame wants the resolution it always did (power-of-two steps of zoom × dpr)',
    [.75, 1, 2, 3, 8].every(z => frameK(z, 1, w, h, pitch) === resolutionFor(z, 1, w, h)) && frameK(1, 2, w, h, pitch) === 2 && frameK(.2, 2, w, h, pitch) === resolutionFor(1, 1, w, h))

  const at = zoomWatch()
  const seen = [at(0, 1), at(10, 1), at(20, 1.2), at(20 + SETTLE_MS - 1, 1.2), at(20 + SETTLE_MS, 1.2), at(400, .8)]
  assert(`#19 zoom: the first tick is not a zoom; a change counts as zooming for ${SETTLE_MS} ms, then it settles`, seen.join() === 'false,false,true,true,false,true', seen.join())

  assert('#19 zoom: an animated frame refreshes at full rate zoomed in and settled, slower zoomed out or while zooming',
    refreshMs(1, pitch, false) === LIVE_MS && refreshMs(1, pitch, true) === OUT_MS && refreshMs(.3, pitch, false) === OUT_MS && OUT_MS >= 3 * LIVE_MS)

  // the perf probe's zoom sweep, from the fitted zoom of its 24-frame document, every frame on screen (an upper bound):
  // the old rule re-sampled a frame each time its resolution changed, the new one holds it until the zoom settles
  const ticks = sweep(.37), watch = zoomWatch()
  let before = 0, after = 0, lastOld = resolutionFor(ticks[0].z, 1, w, h), held = frameK(ticks[0].z, 1, w, h, pitch)
  for (const { now, z } of ticks) {
    const old = resolutionFor(z, 1, w, h)
    if (old !== lastOld) { before++; lastOld = old }
    const want = frameK(z, 1, w, h, pitch)
    if (!watch(now, z) && want !== held) { after++; held = want }
  }
  const settled = !watch(ticks[ticks.length - 1].now + SETTLE_MS, ticks[ticks.length - 1].z) && frameK(ticks[ticks.length - 1].z, 1, w, h, pitch) !== held
  assert('#19 zoom: in the perf probe\'s zoom sweep a frame re-samples for resolution only once the zoom settles (it used to at every step crossed)',
    before >= 8 && after === 0 && settled, `${before} re-samples per frame before, ${after} during the sweep after`)
  console.log(`  zoom sweep model: ${before} resolution re-samples per frame before, ${after} during the sweep and 1 after it settles; an animated frame refreshes every ${OUT_MS} ms while zooming instead of ${LIVE_MS} ms`)

  // the cache: stand-in bitmaps that count their closes
  const closed: string[] = []
  const bits = (name: string, size: number): Bits & { name: string } => ({ name, width: size, height: size, close: () => { closed.push(name) } })
  const c = bitmapCache<Bits & { name: string }>(3 * 100 * 100 * 4)
  const card1 = {}, card2 = {}, other = {}
  c.put('a', { card: card1, theme: 'dot480', k: .5 }, bits('a.5', 100))
  c.put('a', { card: card1, theme: 'dot480', k: 1 }, bits('a1', 100))
  c.put('b', { card: other, theme: 'dot480', k: .5 }, bits('b.5', 100))
  const hit = c.get('a', { card: card1, theme: 'dot480', k: .5 })?.name, missState = c.get('a', { card: card1, theme: 'dot480', state: 'on', k: .5 }), missTheme = c.get('a', { card: card1, theme: 'paper', k: .5 })
  assert('#19 cache: a still frame gets its bitmap back for the same card, theme, state and resolution, and none for another state or theme',
    hit === 'a.5' && !missState && !missTheme && c.size === 3 && !closed.length, `${hit} ${c.size} ${closed.join()}`)

  // `a.5` was just used, so `a1` is the least recent: a fourth bitmap over budget drops it
  c.put('c', { card: other, theme: 'dot480', k: 1 }, bits('c1', 100))
  assert('#19 cache: over budget, the least recently used bitmap goes first and is closed', closed.join() === 'a1' && c.size === 3 && c.bytes === 3 * 100 * 100 * 4, closed.join())

  // an edit: frame `a`'s card is new, so its old bitmaps go
  const miss = c.get('a', { card: card2, theme: 'dot480', k: .5 })
  assert('#19 cache: an edited frame (a new card) misses, and its older bitmaps are dropped and closed', !miss && closed.join() === 'a1,a.5' && c.size === 2, closed.join())

  c.put('b', { card: other, theme: 'dot480', k: .5 }, bits('b.5x', 100))
  c.put('d', { card: other, theme: 'dot480', k: 8 }, bits('huge', 400))
  c.forget('c')
  assert('#19 cache: a bitmap put again replaces and closes the old one, one bigger than the whole budget is closed at once, and a frame that unmounts drops all of its own',
    closed.join() === 'a1,a.5,b.5,huge,c1' && c.size === 1 && c.get('b', { card: other, theme: 'dot480', k: .5 })?.name === 'b.5x', closed.join())
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/zoom.ts')) {
  let failed = 0
  editorZoomChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor zoom check(s) failed`); process.exit(1) }
  console.log('\nAll editor zoom checks passed')
  process.exit(0)
}
