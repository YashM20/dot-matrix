/**
 * How fast a theme or DISPLAY pick answers (#578), on full boards at 1280 × 800 with a mouse. For each pick the page
 * records, from the click's own timestamp:
 *  - feedback: the first frame that shows the pick (the picked option selected, or the busy dots), and not a frame the
 *    view transition is holding still while it updates the page;
 *  - paint: the click's Event Timing duration (input to the next paint);
 *  - look: the first frame that shows the new look (the theme wipe's `ready`, or every card under the new skin);
 *  - settled: the end of the last long animation frame within 3 s;
 *  - where the main thread went in those 3 s, from the Long Animation Frame API: script (by invoker), and the
 *    rendering part of each long frame (rAF callbacks, style, layout, paint).
 * Fails when feedback takes longer than `FEEDBACK_MS` on a pick made from a calm page (no frame gap over `CALM_MS` in the
 * 500 ms before it). A pick made while the page already drops frames at rest (a CRT or VFD stage copying every live card
 * on the 17-card board, on CI's software raster) is reported with its gap, not gated: its first frame is as late as the
 * page's own frames. A JSON report goes to `.snapshots/theme-speed/`,
 * and a table to the job summary.
 *
 *   npx tsx scripts/site/theme-speed.ts <base url> [--boards henry,components]
 * Needs a build served at the base URL (probes.ts serves `dist/`) and Chrome.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { launch, sleep } from '../lib/cdp'

const argv = process.argv.slice(2)
const BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4317/').replace(/\/?$/, '/')
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d }
const BOARDS = opt('boards', 'henry,components').split(',')
export const FEEDBACK_MS = 100
const CALM_MS = 34
const WINDOW_MS = 3000

// before any page script: the frame recorder, Event Timing, Long Animation Frames, and the view transition's phases
const RECORDER = `(() => {
  const P = window.__ts = { on: false, t0: 0, frames: [], ev: [], loaf: [], vt: [], phase: 'none', sel: () => false, look: () => false }
  const busy = () => [...document.querySelectorAll('.switch-busy')].some(e => e.getClientRects().length > 0)
  const loop = () => {
    if (!P.on) return
    const now = performance.now()
    P.frames.push({ t: now - P.t0, sel: !!P.sel(), busy: busy(), look: !!P.look(), phase: P.phase })
    if (now - P.t0 < ${WINDOW_MS}) requestAnimationFrame(loop); else P.on = false
  }
  P.arm = () => { P.frames = []; P.ev = []; P.loaf = []; P.vt = []; P.phase = 'none'; P.armed = true }
  addEventListener('click', e => { if (!P.armed) return; P.armed = false; P.t0 = e.timeStamp; P.on = true; queueMicrotask(() => { P.selAtClick = !!P.sel(); requestAnimationFrame(loop) }) })
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (e.name === 'click' || e.name === 'pointerup' || e.name === 'pointerdown') P.ev.push({ name: e.name, start: e.startTime, ps: e.processingStart, pe: e.processingEnd, dur: e.duration }) }).observe({ type: 'event', durationThreshold: 16, buffered: true }) } catch {}
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) P.loaf.push({ start: e.startTime, dur: e.duration, render: e.renderStart, style: e.styleAndLayoutStart, block: e.blockingDuration, scripts: e.scripts.map(s => ({ inv: s.invoker, src: (s.sourceURL || '').split('/').pop() + ':' + (s.sourceFunctionName || ''), dur: s.duration, forced: s.forcedStyleAndLayoutDuration })) }) }).observe({ type: 'long-animation-frame', buffered: true }) } catch {}
  const real = document.startViewTransition && document.startViewTransition.bind(document)
  if (real) document.startViewTransition = cb => {
    const at = performance.now(), rec = { called: at }
    P.vt.push(rec); P.phase = 'capture'
    const t = real(() => { rec.cb = performance.now(); P.phase = 'update'; const r = cb && cb(); rec.cbSync = performance.now(); queueMicrotask(() => { rec.cbReact = performance.now() }); return r })
    t.ready.then(() => { rec.ready = performance.now(); P.phase = 'wipe' }, () => { rec.skipped = true; P.phase = 'none' })
    t.finished.then(() => { rec.finished = performance.now(); if (P.phase === 'wipe') P.phase = 'none' }, () => {})
    return t
  }
})()`

interface Frame { t: number; sel: boolean; busy: boolean; look: boolean; phase: string }
interface Loaf { start: number; dur: number; render: number; style: number; block: number; scripts: { inv: string; src: string; dur: number; forced: number }[] }
interface Vt { called: number; cb?: number; cbSync?: number; cbReact?: number; ready?: number; finished?: number; skipped?: boolean }
interface Trace { t0: number; selAtClick: boolean; frames: Frame[]; ev: { name: string; start: number; ps: number; pe: number; dur: number }[]; loaf: Loaf[]; vt: Vt[] }
interface Row { board: string; pick: string; rest: number; feedback: number | null; paint: number | null; look: number | null; settled: number; script: number; render: number; style: number; longest: number; vt?: { cb: number; react: number; ready: number | null }; top: string }

const p = await launch(1280, 800, { mouse: true })
const rows: Row[] = []
let failures = 0
const r1 = (n: number) => Math.round(n * 10) / 10
try {
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: RECORDER })
  await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'dark' }, { name: 'prefers-reduced-motion', value: 'no-preference' }] })
  await p.cdp('Page.navigate', { url: BASE })
  await p.waitFor('document.readyState === "complete"', 30000)
  await p.js(`localStorage.removeItem('dot480:theme'); localStorage.removeItem('dot480:skin'); localStorage.setItem('dot480:intro', 'off'); 1`)
  const centre = async (sel: string) => {
    const r = await p.js<{ x: number; y: number } | null>(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    if (!r) throw new Error(`missing ${sel}`)
    return r
  }
  const click = async (sel: string) => { const { x, y } = await centre(sel); await p.mouse('mouseMoved', x, y, 0); await sleep(30); await p.mouse('mousePressed', x, y); await p.mouse('mouseReleased', x, y) }
  const idle = () => p.js(`new Promise(r => requestIdleCallback(() => r(1), { timeout: 4000 }))`, 10000)

  /** One pick: `open` opens its menu, `pick` is the option clicked, `sel` / `look` are page expressions (feedback, the new look). */
  const measure = async (board: string, name: string, open: string, ready: string, pick: string, sel: string, look: string) => {
    await p.mouse('mouseMoved', 5, 790, 0); await sleep(250)
    await click(open)
    if (!await p.waitFor(ready, 8000)) throw new Error(`${name}: ${ready} did not open`)
    await sleep(400); await idle()
    // the page at rest just before the pick: the longest gap between frames over 500 ms (a running skin stage or a live card keeps it busy)
    const rest = await p.js<number>(`new Promise(r => { const ts = []; const f = t => { ts.push(t); if (t - ts[0] < 500) requestAnimationFrame(f); else r(Math.round(Math.max(...ts.slice(1).map((x, i) => x - ts[i])))) }; requestAnimationFrame(f) })`, 10000)
    await p.js(`(() => { const P = window.__ts; P.sel = () => ${sel}; P.look = () => ${look}; P.arm(); return 1 })()`)
    await click(pick)
    await sleep(WINDOW_MS + 400)
    const tr = await p.js<Trace>(`(() => { const P = window.__ts; return { t0: P.t0, selAtClick: !!P.selAtClick, frames: P.frames, ev: P.ev, loaf: P.loaf, vt: P.vt } })()`)
    const visible = (f: Frame) => f.phase !== 'update'
    const fb = tr.frames.find(f => visible(f) && (f.sel || f.busy)), lk = tr.frames.find(f => visible(f) && f.look)
    const click0 = tr.ev.filter(e => e.name === 'click' && Math.abs(e.start - tr.t0) < 1)
    const inWin = tr.loaf.filter(l => l.start + l.dur > tr.t0 - 50 && l.start < tr.t0 + WINDOW_MS)
    const script = inWin.reduce((s, l) => s + l.scripts.reduce((a, x) => a + x.dur, 0), 0)
    const render = inWin.reduce((s, l) => s + Math.max(0, l.start + l.dur - l.render), 0)
    const style = inWin.reduce((s, l) => s + (l.style ? Math.max(0, l.start + l.dur - l.style) : 0), 0)
    const by = new Map<string, number>()
    for (const l of inWin) for (const x of l.scripts) by.set(`${x.inv} ${x.src}`, (by.get(`${x.inv} ${x.src}`) ?? 0) + x.dur)
    const top = [...by].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k, v]) => `${Math.round(v)} ms ${k}`).join('; ')
    const vt = tr.vt[0]
    const row: Row = {
      board, pick: name, rest, feedback: fb ? r1(fb.t) : null, paint: click0.length ? Math.max(...click0.map(e => e.dur)) : null, look: lk ? r1(lk.t) : null,
      settled: r1(Math.max(0, ...inWin.map(l => l.start + l.dur - tr.t0))), script: Math.round(script), render: Math.round(render), style: Math.round(style),
      longest: Math.round(Math.max(0, ...inWin.map(l => l.dur))), top,
      ...(vt ? { vt: { cb: r1((vt.cbSync ?? 0) - (vt.cb ?? 0)), react: r1((vt.cbReact ?? 0) - (vt.cb ?? 0)), ready: vt.ready ? r1(vt.ready - tr.t0) : null } } : {}),
    }
    rows.push(row)
    const fast = row.feedback !== null && row.feedback <= FEEDBACK_MS, gated = rest <= CALM_MS
    if (!fast && gated) failures++
    console.log(`${fast ? '✓' : gated ? '✗' : '·'} ${board} ${name}: feedback ${row.feedback ?? 'never'} ms (≤ ${FEEDBACK_MS}), paint ${row.paint ?? '-'} ms, look ${row.look ?? 'never'} ms, settled ${row.settled} ms; longest frame gap at rest before ${row.rest} ms${gated ? '' : ' (busy at rest: reported, not gated)'}; script ${row.script} ms, render ${row.render} ms (style+layout+paint ${row.style} ms), longest frame ${row.longest} ms${row.vt ? `; wipe: update ${row.vt.cb} ms (+React ${row.vt.react} ms), ready ${row.vt.ready} ms` : ''}`)
    if (top) console.log(`    script: ${top}`)
    // a slow answer: the long frames around the click, to see what held the first frame
    if ((row.feedback ?? Infinity) > FEEDBACK_MS / 2) for (const l of tr.loaf.filter(l => l.start + l.dur > tr.t0 - 100 && l.start < tr.t0 + (row.feedback ?? 300) + 50)) {
      const at = (n: number) => Math.round(n - tr.t0)
      console.log(`    frame at ${at(l.start)} ms, ${Math.round(l.dur)} ms (render from ${at(l.render)}, style from ${l.style ? at(l.style) : '-'}): ${l.scripts.map(x => `${x.inv} ${x.src} ${Math.round(x.dur)} ms${x.forced ? ` (forced style ${Math.round(x.forced)})` : ''}`).join('; ') || 'no long script'}`)
    }
    await p.key('Escape', 'Escape', 27); await sleep(300)
  }

  const theme = '.theme-menu-btn', themePop = '!!document.querySelector(".theme-pop")'
  const skinBtn = '.skin-switch .skin-menu-btn', skinMenu = '!!document.querySelector(".skin-menu")'
  const seg = (i: number) => `.theme-pop .theme-seg [role=radio]:nth-child(${i})`
  const sw = (a: string) => `.theme-pop .theme-swatches [role=option][data-accent=${a}]`
  const skinLabel = (label: string) => `document.querySelector('.skin-switch .skin-menu-btn b')?.textContent === ${JSON.stringify(label)}`
  const allSkin = (s: string) => `(() => { const w = [...document.querySelectorAll('.skin-surface')]; return w.length > 0 && w.every(e => e.dataset.skin === ${JSON.stringify(s)} || e.dataset.leaving !== undefined) })()`
  for (const board of BOARDS) {
    await p.cdp('Page.navigate', { url: `${BASE}${board}/` })
    await p.waitFor('document.readyState === "complete"', 30000)
    if (!await p.waitFor('document.querySelectorAll(".dot-card").length > 3 && !!document.querySelector(".theme-menu-btn") && !!document.querySelector(".pal-dock:not(.dock-ghost)")', 20000)) throw new Error(`${board}: the board did not load`)
    await sleep(3000); await idle()
    const dom = await p.js<{ cards: number; nodes: number; svg: number }>('({ cards: document.querySelectorAll(".dot-card").length, nodes: document.getElementsByTagName("*").length, svg: document.querySelectorAll(".dot-svg *").length })')
    console.log(`\n${board}: ${dom.cards} cards, ${dom.nodes} elements (${dom.svg} in SVG cards)`)
    await measure(board, 'scheme light', theme, themePop, seg(2), `!!document.querySelector('${seg(2)}[aria-checked="true"]')`, `document.documentElement.dataset.scheme === 'light'`)
    await measure(board, 'scheme dark', theme, themePop, seg(3), `!!document.querySelector('${seg(3)}[aria-checked="true"]')`, `document.documentElement.dataset.scheme === 'dark'`)
    await measure(board, 'accent amber', theme, themePop, sw('amber'), `!!document.querySelector('${sw('amber')}[aria-selected="true"]')`, `document.documentElement.dataset.accent === 'amber'`)
    await measure(board, 'accent signal', theme, themePop, sw('signal'), `!!document.querySelector('${sw('signal')}[aria-selected="true"]')`, `document.documentElement.dataset.accent === 'signal'`)
    await measure(board, 'display crt', skinBtn, skinMenu, '.skin-menu [data-skin=crt]', skinLabel('CRT'), allSkin('crt'))
    await measure(board, 'display vfd', skinBtn, skinMenu, '.skin-menu [data-skin=vfd]', skinLabel('VFD'), allSkin('vfd'))
    await measure(board, 'display oled', skinBtn, skinMenu, '.skin-menu [data-skin=oled]', skinLabel('OLED'), allSkin('oled'))
  }
  if (p.logs.length) console.log(`page errors:\n  ${p.logs.join('\n  ')}`)
} finally {
  await p.close()
}

mkdirSync('.snapshots/theme-speed', { recursive: true })
writeFileSync('.snapshots/theme-speed/report.json', JSON.stringify(rows, null, 2))
if (process.env.GITHUB_STEP_SUMMARY) {
  const md = ['### Theme and DISPLAY picks (#578)', '', '| board | pick | gap at rest | feedback | paint | new look | settled | script | render | longest frame |', '|---|---|--:|--:|--:|--:|--:|--:|--:|--:|',
    ...rows.map(r => `| ${r.board} | ${r.pick} | ${r.rest} | ${r.feedback ?? 'never'} | ${r.paint ?? '-'} | ${r.look ?? 'never'} | ${r.settled} | ${r.script} | ${r.render} | ${r.longest} |`), '', 'All in ms from the click.', '']
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n'))
}
console.log(failures ? `\n${failures} pick(s) gave no feedback within ${FEEDBACK_MS} ms` : `\nevery pick gave feedback within ${FEEDBACK_MS} ms`)
process.exit(failures ? 1 : 0)
