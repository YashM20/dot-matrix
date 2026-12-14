/**
 * #745: pan and zoom move the view without a React render per input event. On a 12-frame document at 1440×900:
 *
 *  - wheel pan, Ctrl+wheel zoom, the Hand tool, Space-drag, the middle button and a two-finger pinch each end where
 *    they should (the frames move by the pan; a zoom keeps the point under the pointer still) and stay there once the
 *    camera settles;
 *  - each gesture costs a handful of React commits in all, not one per event (a stub of React's devtools hook counts
 *    commits; the idle count over the same time is printed beside it);
 *  - mid-gesture, before the camera settles, a click hits the frame under it and the selection outline sits on its
 *    frame (both read the live camera); no gesture adds an undo step;
 *  - frame times (rAF p50 / p95 / max, long tasks), commits and main-thread time (script, style + layout) for 3 s of
 *    wheel pan and zoom at full CPU and 4x slower, printed for the PR (not gated: runner noise moves them).
 */
import { docToJSON } from '../../src/components/editor/doc'
import { launch, sleep, type Page } from '../lib/cdp'
import { base, check, CTRL, helpers, near, type Helpers } from './shared'
import { HINT_OFF } from './first'
import { perfDoc } from './perf'

const FRAMES = 12
/** React's devtools hook, stubbed before React loads: every commit of every root counts. */
const COMMITS = `window.__commits = 0; window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { supportsFiber: true, isDisabled: false, renderers: new Map(),
  inject() { return 1 }, onCommitFiberRoot() { window.__commits++ }, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, setStrictMode() {}, checkDCE() {} }`
const RECORD = `(() => {
  const r = window.__perf = { t: [], long: [], on: true, c0: window.__commits }
  const loop = now => { r.t.push(now); if (r.on) requestAnimationFrame(loop) }
  requestAnimationFrame(loop)
  try { r.obs = new PerformanceObserver(l => { for (const e of l.getEntries()) r.long.push(e.duration) }); r.obs.observe({ type: 'longtask' }) } catch {}
})()`
const STOP = `(() => {
  const r = window.__perf; r.on = false; r.obs?.disconnect()
  const d = r.t.slice(1).map((t, i) => t - r.t[i]).sort((a, b) => a - b), q = p => d[Math.min(d.length - 1, Math.floor(p * d.length))] ?? 0
  return { n: d.length, p50: q(.5), p95: q(.95), max: d[d.length - 1] ?? 0, long: r.long.length, longMs: r.long.reduce((a, b) => a + b, 0), commits: window.__commits - r.c0 }
})()`
type Stats = { n: number; p50: number; p95: number; max: number; long: number; longMs: number; commits: number; task: number; script: number; style: number }
/** Main-thread time so far (s), from CDP's Performance domain: all tasks, script, style recalc and layout. */
const busy = async (p: Page) => {
  const m = new Map<string, number>(((await p.cdp('Performance.getMetrics')).result?.metrics ?? []).map((x: { name: string; value: number }) => [x.name, x.value]))
  return { task: m.get('TaskDuration') ?? 0, script: m.get('ScriptDuration') ?? 0, style: (m.get('RecalcStyleDuration') ?? 0) + (m.get('LayoutDuration') ?? 0) }
}
type Box = { x: number; y: number; w: number; h: number }

const commits = (p: Page) => p.js<number>('window.__commits')
const undoOff = (p: Page) => p.js<boolean>(`!!document.querySelector('.ed-top button[aria-label^="Undo"]')?.disabled`)
const wheel = (p: Page, x: number, y: number, dx: number, dy: number, modifiers = 0) => p.cdp('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX: dx, deltaY: dy, modifiers })
const btn = (p: Page, type: string, x: number, y: number, button: 'left' | 'middle', buttons: number) => p.cdp('Input.dispatchMouseEvent', { type, x, y, button, buttons, clickCount: 1 })

/** Commits while `run` goes and until the camera settles (400 ms after it), and the page's script time over both. */
async function counted(p: Page, run: () => Promise<void>) {
  await sleep(400)
  const c0 = await commits(p), b0 = await busy(p)
  await run()
  const during = (await commits(p)) - c0
  await sleep(400)
  return { during, total: (await commits(p)) - c0, script: ((await busy(p)).script - b0.script) * 1000 }
}

/** The world point under screen (sx, sy) stays there through a zoom: same fraction across a frame before and after. */
const kept = (a: Box, b: Box, sx: number, sy: number) => near((sx - a.x) / a.w, (sx - b.x) / b.w, .01) && near((sy - a.y) / a.h, (sy - b.y) / b.h, .01)

async function gestures(p: Page, h: Helpers, idle: number) {
  const [f0] = await h.frameIds(), vp = (await h.rect('.ed-viewport'))!, cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2
  const at = async () => (await h.frameRect(f0))!
  const said = (c: { during: number; total: number; script: number }) => `${c.total} commits (${c.during} before it settled; idle ${idle}), script ${c.script.toFixed(0)} ms`
  const few = (c: { total: number }) => c.total <= 4 + idle
  await p.mouse('mouseMoved', cx, cy, 0); await sleep(300)

  // wheel pan: 40 events of (6, 4) px
  let a = await at()
  const wp = await counted(p, async () => { for (let i = 0; i < 40; i++) { await wheel(p, cx, cy, 6, 4); await sleep(16) } })
  let b = await at()
  check('#745 wheel pan: the frames move by the scroll and stay once it settles', near(b.x - a.x, -240, 2) && near(b.y - a.y, -160, 2), `${(b.x - a.x).toFixed(1)}, ${(b.y - a.y).toFixed(1)}`)
  check('#745 wheel pan: a few React commits for the whole gesture, not one per event', few(wp), said(wp))
  console.log(`  pan-zoom · wheel pan (40 events): ${said(wp)}`)

  // Ctrl+wheel zoom about a point off centre: 30 events in
  const zx = cx - 180, zy = cy - 90
  await p.mouse('mouseMoved', zx, zy, 0); await sleep(300)
  a = await at()
  const pct = () => p.js<number>(`parseInt(document.querySelector('.ed-zoom-pct')?.textContent ?? '0')`), z0 = await pct()
  const zz = await counted(p, async () => { for (let i = 0; i < 30; i++) { await wheel(p, zx, zy, 0, -8, CTRL); await sleep(16) } })
  b = await at()
  check('#745 Ctrl+wheel zoom: it zooms in about the pointer (the point under it stays) and stays once it settles', b.w > a.w * 1.5 && kept(a, b, zx, zy), `×${(b.w / a.w).toFixed(2)}`)
  check('#745 Ctrl+wheel zoom: a few React commits for the whole gesture, not one per event', few(zz), said(zz))
  const z1 = await pct()
  check('#745 the zoom readout shows the settled zoom', Math.abs(z1 / z0 / (b.w / a.w) - 1) < .03, `${z0} % → ${z1} %, frames ×${(b.w / a.w).toFixed(2)}`)
  console.log(`  pan-zoom · Ctrl+wheel zoom (30 events): ${said(zz)}`)
  await p.key('!', 'Digit1', 49, 8); await sleep(400) // Shift+1: fit all again

  // mid-gesture: the live camera is what a click and the selection outline see
  const fb = await at()
  await p.mouse('mouseMoved', fb.x + fb.w / 2, fb.y + fb.h / 2, 0); await sleep(200)
  for (let i = 0; i < 6; i++) { await wheel(p, fb.x + fb.w / 2, fb.y + fb.h / 2, 5, 0); await sleep(8) }
  const live = await at()
  await p.mouse('mousePressed', live.x + live.w / 2, live.y + live.h / 2); await p.mouse('mouseReleased', live.x + live.w / 2, live.y + live.h / 2)
  await sleep(300)
  check('#745 a click right after a wheel pan (before it settles) selects the frame under the pointer', await h.sel() === f0, String(await h.sel()))
  for (let i = 0; i < 6; i++) { await wheel(p, cx, cy, -9, 3); await sleep(8) }
  const [sel, fr] = [await h.rect('.ed-sel'), await at()]
  check('#745 mid-pan, the selection outline sits on its frame', !!sel && near(sel.x, fr.x, 2) && near(sel.y, fr.y, 2) && near(sel.w, fr.w, 2), sel ? `outline ${sel.x.toFixed(1)},${sel.y.toFixed(1)} frame ${fr.x.toFixed(1)},${fr.y.toFixed(1)}` : 'no outline')
  await sleep(400)

  // Hand tool, Space-drag and the middle button: 24 moves of (5, 3) px each
  const drag = async (button: 'left' | 'middle') => {
    const bits = button === 'left' ? 1 : 4
    await btn(p, 'mousePressed', cx, cy, button, bits)
    for (let i = 1; i <= 24; i++) { await btn(p, 'mouseMoved', cx + i * 5, cy + i * 3, button, bits); await sleep(16) }
    await btn(p, 'mouseReleased', cx + 120, cy + 72, button, 0)
  }
  const out: Awaited<ReturnType<typeof counted>>[] = []
  const pans: [string, () => Promise<void>][] = [
    ['the Hand tool', async () => { await p.key('h', 'KeyH', 72); await p.mouse('mouseMoved', cx, cy, 0); await sleep(200); const c = await counted(p, () => drag('left')); await p.key('v', 'KeyV', 86); out.push(c) }],
    ['Space-drag', async () => {
      await h.blur()
      await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }); await sleep(150)
      const c = await counted(p, () => drag('left'))
      await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: ' ', code: 'Space', windowsVirtualKeyCode: 32 }); out.push(c)
    }],
    ['the middle button', async () => { out.push(await counted(p, () => drag('middle'))) }],
  ]
  for (const [name, run] of pans) {
    a = await at(); await run(); b = await at()
    const c = out.at(-1)!
    check(`#745 ${name} pans by the drag and stays once released`, near(b.x - a.x, 120, 2) && near(b.y - a.y, 72, 2), `${(b.x - a.x).toFixed(1)}, ${(b.y - a.y).toFixed(1)}`)
    check(`#745 ${name}: a few React commits for the whole drag, not one per move`, few(c), said(c))
    console.log(`  pan-zoom · ${name} (24 moves): ${said(c)}`)
  }
  check('#745 no pan or zoom added an undo step', await undoOff(p))
}

/** Two fingers apart about the centre: zooms in about their midpoint, a few commits. Touch emulation on from here. */
async function pinch(p: Page, h: Helpers, idle: number) {
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await p.key('!', 'Digit1', 49, 8); await sleep(400)
  const [f0] = await h.frameIds(), vp = (await h.rect('.ed-viewport'))!, cx = vp.x + vp.w / 2, cy = vp.y + vp.h / 2
  const a = (await h.frameRect(f0))!
  const c = await counted(p, () => p.touch(Array.from({ length: 16 }, (_, i) => [[cx - 20 - i * 8, cy - i * 5], [cx + 20 + i * 8, cy + i * 5]])))
  const b = (await h.frameRect(f0))!
  check('#745 pinch: two fingers apart zoom in about their midpoint and it stays once they lift', b.w > a.w * 1.5 && kept(a, b, cx, cy), `×${(b.w / a.w).toFixed(2)}`)
  const said = `${c.total} commits (${c.during} before the lift; idle ${idle}), script ${c.script.toFixed(0)} ms`
  check('#745 pinch: a few React commits for the whole gesture, not one per move', c.total <= 6 + idle, said)
  console.log(`  pan-zoom · pinch (16 moves): ${said}`)
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: false })
}

/** 3 s of wheel pan or Ctrl+wheel zoom about the centre, back and forth, recorded in the page. */
async function timed(p: Page, kind: 'pan' | 'zoom', x: number, y: number, ms = 3000) {
  const b0 = await busy(p)
  await p.js(RECORD)
  const t0 = Date.now()
  let i = 0
  for (; Date.now() - t0 < ms; i++) {
    const dir = Math.floor(i / 30) % 2 ? -1 : 1
    await (kind === 'pan' ? wheel(p, x, y, 18 * dir, 12 * dir) : wheel(p, x, y, 0, 40 * dir, CTRL))
    await sleep(16)
  }
  const s = await p.js<Stats>(STOP), b1 = await busy(p)
  return { ...s, task: (b1.task - b0.task) * 1000, script: (b1.script - b0.script) * 1000, style: (b1.style - b0.style) * 1000, events: i }
}
const line = (s: Stats) => `p50 ${s.p50.toFixed(1)} ms, p95 ${s.p95.toFixed(1)} ms, max ${s.max.toFixed(0)} ms, long tasks ${s.long} (${s.longMs.toFixed(0)} ms), ${s.commits} React commits; main thread ${s.task.toFixed(0)} ms (script ${s.script.toFixed(0)}, style + layout ${s.style.toFixed(0)})`

export async function panZoom() {
  console.log(`\n── pan and zoom (#745): ${FRAMES} frames, 1440×900, React commits per gesture`)
  const p = await launch(1440, 900, { mouse: true }), h = helpers(p)
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
    await p.cdp('Performance.enable')
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: HINT_OFF })
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: COMMITS })
    // seed the document from a page that doesn't open the editor, so no autosave races the seed
    await p.cdp('Page.navigate', { url: `${base}about/` }); await sleep(1500)
    await p.js(`localStorage.setItem('dot480.editor.v1', ${JSON.stringify(docToJSON(perfDoc(FRAMES)))})`)
    await p.cdp('Page.navigate', { url: `${base}?make` })
    const ok = await p.waitFor(`document.querySelectorAll('.ed-frame').length >= ${FRAMES} && (window.__editor?.drawn ?? 0) >= ${FRAMES}`, 90000)
    check(`pan-zoom: the ${FRAMES}-frame document opens, draws, and React's commits are counted`, ok && (await commits(p)) > 0, `${await commits(p)} commits`)
    if (!ok) return
    await p.key('!', 'Digit1', 49, 8); await sleep(1500)
    const c0 = await commits(p); await sleep(1000); const idle = (await commits(p)) - c0
    console.log(`  pan-zoom · idle: ${idle} React commits in 1 s`)
    await gestures(p, h, idle)
    const vp = (await h.rect('.ed-viewport'))!, x = vp.x + vp.w / 2, y = vp.y + vp.h / 2
    await p.key('!', 'Digit1', 49, 8); await p.mouse('mouseMoved', x, y, 0); await sleep(800)
    for (const rate of [1, 4]) {
      await p.cdp('Emulation.setCPUThrottlingRate', { rate })
      for (const kind of ['pan', 'zoom'] as const) {
        const s = await timed(p, kind, x, y)
        console.log(`  pan-zoom · ${kind} cpu÷${rate} (${s.events} wheel events): ${line(s)}`)
        await sleep(500)
      }
    }
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    await pinch(p, h, idle)
    check('pan-zoom: no uncaught errors or console errors', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } catch (e) {
    check('pan-zoom run', false, String(e))
  } finally { await p.close() }
}
