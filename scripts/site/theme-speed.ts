/**
 * How fast a theme or DISPLAY pick answers (#578), on full boards at 1280 × 800 with a mouse. For each pick the page
 * records, from the click's own timestamp:
 *  - feedback: the first frame that shows the pick (the picked option selected, or the busy dots), and not a frame the
 *    view transition is holding still while it updates the page;
 *  - paint: the click's Event Timing duration (input to the next paint);
 *  - chrome look: the first frame of the new look around the cards (the theme wipe's `ready`);
 *  - cards: the first frame where every card has re-rendered with the new theme (DotWidget's `data-look`, set for
 *    probes) or sits under the new skin;
 *  - busy dots end: the first frame without them after they showed;
 *  - settled: the end of the last long animation frame within 3 s;
 *  - where the main thread went in those 3 s, from the Long Animation Frame API: script (by invoker), and the
 *    rendering part of each long frame (rAF callbacks, style, layout, paint).
 * The gate is a painted frame: the later of feedback and paint must be within `FEEDBACK_MS` on a calm page (its longest
 * frame gap in the 500 ms before the pick under `CALM_MS`). On a page that already drops frames at rest it must be within
 * the page's own gap plus one frame; a pick listed in `KNOWN` with its issue is reported instead, and more than one
 * busy-page pick fails the run. Under a display skin the page at rest is gated too (#583): over 500 ms it must be calm
 * (no frame gap at `CALM_MS` or more, so a page steady at 30 fps fails), and the display stages of the cards in view must
 * show the card frames they copy (at most `UNSHOWN_SHARE` of them overwritten by a newer copy before a render). The probe
 * prints where those frames went (the stages' renders and their ms, the long frames by script).
 * It also checks that the last pick wins when several land inside one frame (LIGHT then DARK; LIGHT then an accent;
 * ⌘K "Accent: next" twice). A JSON report goes to `.snapshots/theme-speed/`, and a table to the job summary.
 *
 *   pnpm exec tsx scripts/site/theme-speed.ts <base url> [--boards henry,components]
 * Needs a build served at the base URL (probes.ts serves `dist/`) and Chrome.
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { launch, sleep } from '../lib/cdp'
import { menuShown } from '../lib/menu'

const argv = process.argv.slice(2)
const BASE = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4317/').replace(/\/?$/, '/')
const opt = (k: string, d: string) => { const i = argv.indexOf(`--${k}`); return i >= 0 ? argv[i + 1] : d }
const BOARDS = opt('boards', 'henry,components').split(',')
export const FEEDBACK_MS = 100
/** A page whose longest frame gap at rest stays under this is calm (60 fps gives 17 ms; CI's busy pages give 33 or more). */
const CALM_MS = 25
/** One frame at 60 fps: a pick on a busy page may take the page's own gap plus this. */
const FRAME_MS = 17
/** Picks known to miss even that, with their issue: reported, not gated. */
const KNOWN: Record<string, string> = {}
/**
 * Under a skin, the share of copied card frames a stage may lose to a newer copy before it renders (#583). Copies run only
 * for cards in view, and while the page keeps its frame rate every due stage renders every frame, so a card frame is lost
 * only when two copies beat one render: a card ticking faster than the page draws, or stages taking turns. A tenth leaves
 * room for a hiccup at the window's edges; stages taking turns on a busy page (each at a fraction of its card's rate)
 * lose half or more and fail.
 */
const UNSHOWN_SHARE = .1
const WINDOW_MS = 3000

// before any page script: the frame recorder, Event Timing, Long Animation Frames, and the view transition's phases
const RECORDER = `(() => {
  const P = window.__ts = { on: false, t0: 0, frames: [], ev: [], loaf: [], vt: [], phase: 'none', sel: () => false, look: () => false, cards: () => false }
  const busy = () => [...document.querySelectorAll('.switch-busy')].some(e => e.getClientRects().length > 0)
  const loop = () => {
    if (!P.on) return
    const now = performance.now()
    P.frames.push({ t: now - P.t0, sel: !!P.sel(), busy: busy(), look: !!P.look(), cards: !!P.cards(), phase: P.phase })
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

interface Frame { t: number; sel: boolean; busy: boolean; look: boolean; cards: boolean; phase: string }
interface Loaf { start: number; dur: number; render: number; style: number; block: number; scripts: { inv: string; src: string; dur: number; forced: number }[] }
interface Vt { called: number; cb?: number; cbSync?: number; cbReact?: number; ready?: number; finished?: number; skipped?: boolean }
interface Trace { t0: number; selAtClick: boolean; frames: Frame[]; ev: { name: string; start: number; ps: number; pe: number; dur: number }[]; loaf: Loaf[]; vt: Vt[] }
/** The page at rest before a pick: its frames, the skin on, the display stages' work and the long frames in those 500 ms. */
interface Rest { gap: number; frames: number; over: number; skin: string; renders: number; renderMs: number; feeds: number; unshown: number; loaf: Loaf[] }
interface Row { board: string; pick: string; rest: number; restSkin: string; feedback: number | null; paint: number | null; look: number | null; cards: number | null; dotsEnd: number | null; settled: number; script: number; render: number; style: number; longest: number; vt?: { cb: number; react: number; ready: number | null }; top: string }

const p = await launch(1280, 800, { mouse: true })
const rows: Row[] = []
let failures = 0, busyPicks = 0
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
  /**
   * The page at rest over 500 ms: the longest gap between frames (a running skin stage or a live card keeps it busy),
   * and with a skin on, what the display stages did (`__skinPerf`, probe pages only) and the long frames in the window.
   */
  const restOf = () => p.js<Rest>(`new Promise(r => {
    const skin = (/\\bskin-(\\w+)/.exec(document.documentElement.className) || [])[1] || 'oled', perf = (window.__skinPerf || {})[skin] || { renders: 0, frames: 0, unshown: 0, render: [] }
    const r0 = perf.renders || 0, f0 = perf.frames || 0, u0 = perf.unshown || 0, ts = []
    const f = t => {
      ts.push(t)
      if (t - ts[0] < 500) { requestAnimationFrame(f); return }
      const gaps = ts.slice(1).map((x, i) => x - ts[i]), renders = (perf.renders || 0) - r0
      const ms = renders > 0 ? perf.render.slice(-Math.min(renders, perf.render.length)) : []
      const feeds = (perf.frames || 0) - f0, unshown = (perf.unshown || 0) - u0, renderMs = ms.length ? Math.round(ms.reduce((a, b) => a + b, 0) / ms.length * 10) / 10 : 0
      // the long-frame observer reports a little after the frame: give it 100 ms before reading the window's entries
      setTimeout(() => r({ gap: Math.round(Math.max(...gaps)), frames: gaps.length, over: gaps.filter(g => g >= ${CALM_MS}).length, skin, renders, feeds, unshown, renderMs,
        loaf: (window.__ts.loaf || []).filter(l => l.start + l.dur > ts[0] && l.start < t) }), 100)
    }
    requestAnimationFrame(f)
  })`, 10000)

  /** One pick: `open` opens its menu, `pick` is the option clicked, `sel` / `look` are page expressions (feedback, the new look). */
  const measure = async (board: string, name: string, open: string, ready: string, pick: string, sel: string, look: string, cards = look) => {
    await p.mouse('mouseMoved', 5, 790, 0); await sleep(250)
    await click(open)
    if (!await p.waitFor(ready, 8000)) throw new Error(`${name}: ${ready} did not open`)
    await sleep(400); await idle()
    // the page at rest just before the pick: the longest gap between frames over 500 ms (a running skin stage or a live card keeps it busy)
    const at = await restOf()
    const rest = at.gap
    await p.js(`(() => { const P = window.__ts; P.sel = () => ${sel}; P.look = () => ${look}; P.cards = () => ${cards}; P.arm(); return 1 })()`)
    await click(pick)
    await sleep(WINDOW_MS + 400)
    const tr = await p.js<Trace>(`(() => { const P = window.__ts; return { t0: P.t0, selAtClick: !!P.selAtClick, frames: P.frames, ev: P.ev, loaf: P.loaf, vt: P.vt } })()`)
    const visible = (f: Frame) => f.phase !== 'update'
    const fb = tr.frames.find(f => visible(f) && (f.sel || f.busy)), lk = tr.frames.find(f => visible(f) && f.look), cd = tr.frames.find(f => visible(f) && f.cards)
    // the busy dots end: the first frame without them after one with them
    const firstBusy = tr.frames.findIndex(f => f.busy), off = firstBusy < 0 ? undefined : tr.frames.slice(firstBusy).find(f => !f.busy)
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
      board, pick: name, rest, restSkin: at.skin, feedback: fb ? r1(fb.t) : null, paint: click0.length ? Math.max(...click0.map(e => e.dur)) : null, look: lk ? r1(lk.t) : null, cards: cd ? r1(cd.t) : null, dotsEnd: off ? r1(off.t) : null,
      settled: r1(Math.max(0, ...inWin.map(l => l.start + l.dur - tr.t0))), script: Math.round(script), render: Math.round(render), style: Math.round(style),
      longest: Math.round(Math.max(0, ...inWin.map(l => l.dur))), top,
      ...(vt ? { vt: { cb: r1((vt.cbSync ?? 0) - (vt.cb ?? 0)), react: r1((vt.cbReact ?? 0) - (vt.cb ?? 0)), ready: vt.ready ? r1(vt.ready - tr.t0) : null } } : {}),
    }
    rows.push(row)
    // the gate is a painted frame: the first frame that shows the pick, and the click's own next paint (Event Timing)
    const shown = row.feedback === null ? Infinity : Math.max(row.feedback, row.paint ?? 0)
    const calm = rest < CALM_MS, limit = calm ? FEEDBACK_MS : rest + FRAME_MS, known = KNOWN[`${board} ${name}`]
    const ok = shown <= limit || (!calm && !!known)
    if (!calm) busyPicks++
    if (!ok) failures++
    // under a skin the page at rest is gated on its own (#583): CRT and VFD stages must not drop the page's frames, and
    // the stages in view must show the card frames they copy (a page kept calm by stages drawing rarely fails too)
    if (at.skin !== 'oled') {
      const restOk = at.over === 0, shownOk = at.unshown <= at.feeds * UNSHOWN_SHARE
      if (!restOk) failures++
      if (!shownOk) failures++
      const scripts = new Map<string, { n: number; ms: number; forced: number }>()
      for (const l of at.loaf) for (const x of l.scripts) { const k = `${x.inv} ${x.src}`, e = scripts.get(k) ?? { n: 0, ms: 0, forced: 0 }; e.n++; e.ms += x.dur; e.forced += x.forced; scripts.set(k, e) }
      const busiest = [...scripts].sort((a, b) => b[1].ms - a[1].ms).slice(0, 3).map(([k, v]) => `${k} ${Math.round(v.ms)} ms in ${v.n}${v.forced ? ` (forced style ${Math.round(v.forced)})` : ''}`).join('; ')
      console.log(`${restOk && shownOk ? '✓' : '✗'} ${board} at rest under ${at.skin.toUpperCase()} before "${name}": longest frame gap ${rest} ms, ${at.frames} frames in 500 ms, ${at.over} at ${CALM_MS} ms or more (none may be); display stages ${at.renders} renders (${at.renderMs} ms each); `
        + `${shownOk ? '✓' : '✗'} ${at.feeds} card frames copied from cards in view, ${at.unshown} never shown (≤ ${Math.floor(at.feeds * UNSHOWN_SHARE)}); ${at.loaf.length} long frames${at.loaf.length ? `, longest ${Math.round(Math.max(...at.loaf.map(l => l.dur)))} ms` : ''}${busiest ? `: ${busiest}` : ''}`)
    }
    console.log(`${shown <= limit ? '✓' : ok ? '·' : '✗'} ${board} ${name}: feedback ${row.feedback ?? 'never'} ms, paint ${row.paint ?? '-'} ms (both ≤ ${Math.round(limit)}${calm ? '' : `: busy at rest, the page's gap + a frame${known && shown > limit ? `; known slow, ${known}` : ''}`}), chrome look ${row.look ?? 'never'} ms, cards ${row.cards ?? 'never'} ms, busy dots end ${row.dotsEnd ?? '-'} ms, settled ${row.settled} ms; longest frame gap at rest before ${row.rest} ms; script ${row.script} ms, render ${row.render} ms (style+layout+paint ${row.style} ms), longest frame ${row.longest} ms${row.vt ? `; wipe: update ${row.vt.cb} ms (+React ${row.vt.react} ms), ready ${row.vt.ready} ms` : ''}`)
    if (top) console.log(`    script: ${top}`)
    // a slow answer: the long frames around the click, to see what held the first frame
    if ((row.feedback ?? Infinity) > FEEDBACK_MS / 2) for (const l of tr.loaf.filter(l => l.start + l.dur > tr.t0 - 100 && l.start < tr.t0 + (row.feedback ?? 300) + 50)) {
      const at = (n: number) => Math.round(n - tr.t0)
      console.log(`    frame at ${at(l.start)} ms, ${Math.round(l.dur)} ms (render from ${at(l.render)}, style from ${l.style ? at(l.style) : '-'}): ${l.scripts.map(x => `${x.inv} ${x.src} ${Math.round(x.dur)} ms${x.forced ? ` (forced style ${Math.round(x.forced)})` : ''}`).join('; ') || 'no long script'}`)
    }
    await p.key('Escape', 'Escape', 27); await sleep(300)
  }

  /**
   * The last pick wins (#581 review): picks made inside one frame, the way arrow keys in the scheme row and two quick ⌘K
   * "Accent: next" make them. The page starts on dark_signal.
   */
  const ordering = async () => {
    await click(theme)
    if (!await p.waitFor(themePop, 8000)) throw new Error('ordering: THEME did not open')
    await sleep(300)
    const settle = async () => { await sleep(1500); return p.js<{ scheme: string; accent: string; stored: { scheme?: string; accent?: string }; checked: string; busy: boolean; wipe: boolean }>(`(() => ({ scheme: document.documentElement.dataset.scheme, accent: document.documentElement.dataset.accent, stored: JSON.parse(localStorage.getItem('dot480:theme') || '{}'), checked: document.querySelector('.theme-pop .theme-seg [aria-checked="true"]')?.textContent, busy: !!document.querySelector('.switch-busy'), wipe: document.documentElement.classList.contains('theme-wipe') }))()`) }
    const verdict = (name: string, ok: boolean, detail: unknown) => { console.log(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` — ${JSON.stringify(detail)}`}`); if (!ok) failures++ }
    await p.js(`(() => { const r = document.querySelectorAll('.theme-pop .theme-seg [role=radio]'); r[1].click(); r[2].click(); return 1 })()`)
    const back = await settle()
    verdict('ordering: LIGHT then DARK in one frame ends DARK (page, storage, the checked radio), dots gone', back.scheme === 'dark' && back.stored.scheme === 'dark' && back.checked === 'DARK' && !back.busy && !back.wipe, back)
    await p.js(`(() => { const r = document.querySelectorAll('.theme-pop .theme-seg [role=radio]'); r[1].click(); document.querySelector('.theme-pop .theme-swatches [data-accent=amber]').click(); return 1 })()`)
    const both = await settle()
    verdict('ordering: LIGHT then amber in one frame ends light_amber (one pick, merged)', both.scheme === 'light' && both.accent === 'amber' && both.stored.scheme === 'light' && both.stored.accent === 'amber' && !both.busy, both)
    await p.js(`(() => { const r = document.querySelectorAll('.theme-pop .theme-seg [role=radio]'); r[2].click(); window.dot480.switchTheme({ accent: 'signal' }); return 1 })()`)
    const home = await settle()
    await p.js(`(() => { window.dot480.nextAccent(); window.dot480.nextAccent(); return 1 })()`)
    const two = await settle()
    verdict('ordering: ⌘K "Accent: next" twice in one frame moves two accents (signal → phosphor)', home.accent === 'signal' && two.accent === 'phosphor' && two.stored.accent === 'phosphor', { home, two })
    await p.js(`(() => { window.dot480.switchTheme({ accent: 'signal' }); return 1 })()`)
    await settle()
    await p.key('Escape', 'Escape', 27); await sleep(300)
  }

  const theme = '.theme-menu-btn', themePop = '!!document.querySelector(".theme-pop")'
  const skinBtn = '.skin-switch .skin-menu-btn', skinMenu = menuShown('.skin-menu')
  const seg = (i: number) => `.theme-pop .theme-seg [role=radio]:nth-child(${i})`
  const sw = (a: string) => `.theme-pop .theme-swatches [role=option][data-accent=${a}]`
  const skinLabel = (label: string) => `document.querySelector('.skin-switch .skin-menu-btn b')?.textContent === ${JSON.stringify(label)}`
  // every card re-rendered with the theme (DotWidget's `data-look`, set for probes): its new dots commit in that render
  const cardsIn = (name: string) => `[...document.querySelectorAll('.dot-card')].every(c => c.dataset.look === ${JSON.stringify(name)})`
  const allSkin = (s: string) => `(() => { const w = [...document.querySelectorAll('.skin-surface')]; return w.length > 0 && w.every(e => e.dataset.skin === ${JSON.stringify(s)} || e.dataset.leaving !== undefined) })()`
  for (const board of BOARDS) {
    await p.cdp('Page.navigate', { url: `${BASE}${board}/` })
    await p.waitFor('document.readyState === "complete"', 30000)
    if (!await p.waitFor('document.querySelectorAll(".dot-card").length > 3 && !!document.querySelector(".theme-menu-btn") && !!document.querySelector(".pal-dock:not(.dock-ghost)")', 20000)) throw new Error(`${board}: the board did not load`)
    await sleep(3000); await idle()
    const dom = await p.js<{ cards: number; nodes: number; svg: number }>('({ cards: document.querySelectorAll(".dot-card").length, nodes: document.getElementsByTagName("*").length, svg: document.querySelectorAll(".dot-svg *").length })')
    console.log(`\n${board}: ${dom.cards} cards, ${dom.nodes} elements (${dom.svg} in SVG cards)`)
    await measure(board, 'scheme light', theme, themePop, seg(2), `!!document.querySelector('${seg(2)}[aria-checked="true"]')`, `document.documentElement.dataset.scheme === 'light'`, cardsIn('light_signal'))
    await measure(board, 'scheme dark', theme, themePop, seg(3), `!!document.querySelector('${seg(3)}[aria-checked="true"]')`, `document.documentElement.dataset.scheme === 'dark'`, cardsIn('dark_signal'))
    await measure(board, 'accent amber', theme, themePop, sw('amber'), `!!document.querySelector('${sw('amber')}[aria-selected="true"]')`, `document.documentElement.dataset.accent === 'amber'`, cardsIn('dark_amber'))
    await measure(board, 'accent signal', theme, themePop, sw('signal'), `!!document.querySelector('${sw('signal')}[aria-selected="true"]')`, `document.documentElement.dataset.accent === 'signal'`, cardsIn('dark_signal'))
    await measure(board, 'display crt', skinBtn, skinMenu, '.skin-menu [data-skin=crt]', skinLabel('CRT'), allSkin('crt'))
    await measure(board, 'display vfd', skinBtn, skinMenu, '.skin-menu [data-skin=vfd]', skinLabel('VFD'), allSkin('vfd'))
    await measure(board, 'display oled', skinBtn, skinMenu, '.skin-menu [data-skin=oled]', skinLabel('OLED'), allSkin('oled'))
    if (board === BOARDS[0]) await ordering()
  }
  if (p.logs.length) console.log(`page errors:\n  ${p.logs.join('\n  ')}`)
} finally {
  await p.close()
}

mkdirSync('.snapshots/theme-speed', { recursive: true })
writeFileSync('.snapshots/theme-speed/report.json', JSON.stringify(rows, null, 2))
if (process.env.GITHUB_STEP_SUMMARY) {
  const md = ['### Theme and DISPLAY picks (#578)', '', '| board | pick | gap at rest (skin) | feedback | paint | chrome look | cards | dots end | settled | longest frame |', '|---|---|--:|--:|--:|--:|--:|--:|--:|--:|',
    ...rows.map(r => `| ${r.board} | ${r.pick} | ${r.rest}${r.restSkin !== 'oled' ? ` (${r.restSkin})` : ''} | ${r.feedback ?? 'never'} | ${r.paint ?? '-'} | ${r.look ?? 'never'} | ${r.cards ?? 'never'} | ${r.dotsEnd ?? '-'} | ${r.settled} | ${r.longest} |`), '', 'All in ms from the click.', '']
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, md.join('\n'))
}
if (busyPicks > 1) { console.log(`✗ ${busyPicks} picks were made on a page busy at rest: at most one may be (the boards changed, or the calm line is wrong)`); failures++ }
console.log(failures ? `\n${failures} check(s) failed` : `\nevery pick showed within ${FEEDBACK_MS} ms (or its busy page's own frame), and the last pick won`)
process.exit(failures ? 1 : 0)
