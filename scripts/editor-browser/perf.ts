/**
 * #19 measurement (E7): pan and zoom frame times on a large MAKE document, with editor frames sampled on the main
 * thread (the `worker` flag off: before) and in the sample worker (the flag on: after), each at full CPU and at a 4x
 * CPU slowdown (a phone-class main thread). Prints one line per run so the CI log carries the numbers.
 *
 * The document is 24 animated preset frames from boards the sample worker carries. Pan is 3 s of wheel scrolling, zoom
 * 3 s of Ctrl+wheel in and out about the centre (it crosses the canvas resolution steps, so frames re-sample). In the
 * page: rAF intervals (p50 / p95 / max, ms), frames over 50 ms, and long tasks (count, total ms).
 *
 * It checks that the worker path ran (frames asked of the worker and landed), that frames held at their resolution
 * while zooming re-sample once the zoom settles (zoomCache.ts), and that nothing logged an error. Frame
 * times are printed, not gated: runner noise moves them, the PR records them.
 */
import { addFrame, docToJSON, presetCard, type EditorDoc, EDITOR_VERSION } from '../../src/components/editor/doc'
import { boards } from '../../src/widgets'
import { launch, sleep, type Page } from '../lib/cdp'
import { base, check } from './shared'
import { HINT_OFF } from './first'

/** Boards the worker build leaves out or can't sample (vite.config.ts `mainThreadOnly`, live media and sources, the GPU board). */
const SKIP = new Set(['pond', 'physics', 'tree', 'frames', 'arcade', 'optics', 'desk', 'workshop', 'light', 'live', 'mirror', 'gpu'])
const FRAMES = 24

/** The large test document: the first animated cards of the boards the worker carries that the editor imports, laid out the editor's way. */
export function perfDoc(n = FRAMES): EditorDoc {
  let d: EditorDoc = { kind: 'dot480.editor', v: EDITOR_VERSION, name: 'perf', frames: [] }
  const ids = boards.filter(b => !SKIP.has(b.id)).flatMap(b => b.items.filter(p => p.animated && !p.media).map(p => p.id))
  for (const id of ids) {
    if (d.frames.length >= n) break
    // a card the editor can't import (ASSETS shows a note for it, store.ts insertPreset) is skipped, as there
    let card
    try { card = presetCard(id) } catch { continue }
    d = addFrame(d, card, { source: `preset:${id}` }).doc
  }
  if (d.frames.length < n) throw new Error(`perf: only ${d.frames.length} of ${n} animated cards import`)
  return d
}

const RECORD = `(() => {
  const r = window.__perf = { t: [], long: [], on: true }
  const loop = now => { r.t.push(now); if (r.on) requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  try { r.obs = new PerformanceObserver(l => { for (const e of l.getEntries()) r.long.push(e.duration) }); r.obs.observe({ type: 'longtask' }) } catch {}
})()`
const STOP = `(() => {
  const r = window.__perf; r.on = false; r.obs?.disconnect()
  const d = r.t.slice(1).map((t, i) => t - r.t[i]).sort((a, b) => a - b), q = p => d[Math.min(d.length - 1, Math.floor(p * d.length))] ?? 0
  return { n: d.length, p50: q(.5), p95: q(.95), max: d[d.length - 1] ?? 0, slow: d.filter(x => x > 50).length, long: r.long.length, longMs: r.long.reduce((a, b) => a + b, 0) }
})()`
type Stats = { n: number; p50: number; p95: number; max: number; slow: number; long: number; longMs: number }

async function gesture(p: Page, kind: 'pan' | 'zoom', ms = 3000) {
  await p.js(RECORD)
  const t0 = Date.now()
  for (let i = 0; Date.now() - t0 < ms; i++) {
    const dir = Math.floor(i / 30) % 2 ? -1 : 1 // back and forth every ~half second, so the view stays over the frames
    await p.cdp('Input.dispatchMouseEvent', kind === 'pan'
      ? { type: 'mouseWheel', x: 720, y: 450, deltaX: 18 * dir, deltaY: 12 * dir }
      : { type: 'mouseWheel', x: 720, y: 450, deltaX: 0, deltaY: 40 * dir, modifiers: 2 })
    await sleep(16)
  }
  return p.js<Stats>(STOP)
}

const line = (s: Stats) => `p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms, max ${s.max.toFixed(0)} ms, ${s.slow}/${s.n} frames over 50 ms, long tasks ${s.long} (${s.longMs.toFixed(0)} ms)`

/** One run: the document loaded, fitted, then pan and zoom at full CPU and at 4x slower. */
async function run(worker: boolean, json: string) {
  const label = worker ? 'after (frames in the worker)' : 'before (frames on the main thread)'
  const p = await launch(1440, 900, { flags: { worker } })
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: HINT_OFF })
    // seed the document from a page that doesn't open the editor, so no autosave races the seed
    await p.cdp('Page.navigate', { url: `${base}about/` }); await sleep(1500)
    await p.js(`localStorage.setItem('dot480.editor.v1', ${JSON.stringify(json)})`)
    await p.cdp('Page.navigate', { url: `${base}?make` })
    // the canvas opens fitted (#186); Shift+1 fits again in case it did not, then every frame is on screen and draws
    const opened = await p.waitFor(`document.querySelectorAll('.ed-frame').length >= ${FRAMES}`, 90000)
    if (opened) await p.key('!', 'Digit1', 49, 8)
    const ok = opened && await p.waitFor(`(window.__editor?.drawn ?? 0) >= ${FRAMES}`, 60000)
    check(`perf ${label}: the ${FRAMES}-frame document opens and every frame draws`, ok, `${await p.js<number>(`document.querySelectorAll('.ed-frame').length`)} frames, ${await p.js<number>(`window.__editor?.drawn ?? 0`)} drawn`)
    if (!ok) return
    await sleep(1500)
    const out: string[] = []
    for (const rate of [1, 4]) {
      await p.cdp('Emulation.setCPUThrottlingRate', { rate })
      for (const kind of ['pan', 'zoom'] as const) {
        const s = await gesture(p, kind)
        out.push(`${kind} cpu÷${rate}: ${line(s)}`)
        console.log(`  editor perf · ${label} · ${kind} · cpu÷${rate}: ${line(s)}`)
        await sleep(400)
      }
    }
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    await sleep(600) // the zoom settles: every frame on screen re-samples at the resolution its zoom wants
    const st = await p.js<{ asked: number; landed: number; cached: number; held: number }>(`({ asked: window.__editor?.asked ?? 0, landed: window.__editor?.landed ?? 0, cached: window.__editor?.cached ?? 0, held: window.__editor?.held ?? -1 })`)
    console.log(`  editor perf · ${label}: ${st.asked} frames asked of the worker, ${st.landed} landed, ${st.cached} put back from cached bitmaps`)
    check(`perf ${label}: once the zoom settles, no frame on screen is held at another resolution`, st.held === 0, `${st.held} held`)
    if (worker) check('perf: with the worker flag on, frames are sampled in the sample worker and land on their canvases', st.asked > 50 && st.landed > 50, `${st.asked} asked, ${st.landed} landed`)
    else check('perf: with the worker flag off, no frame goes to the worker', st.asked === 0, `${st.asked} asked`)
    check(`perf ${label}: no uncaught errors or console errors`, p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } catch (e) {
    check(`perf ${label}`, false, String(e))
  } finally { await p.close() }
}

export async function perf() {
  console.log(`\n── perf (#19): pan and zoom on ${FRAMES} animated frames, 1440×900`)
  const json = docToJSON(perfDoc())
  await run(false, json)
  await run(true, json)
}
