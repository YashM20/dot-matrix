/**
 * Browser probe for the pond board (docs/living-matter/L-pond.md L1.9 / L1.10), headless Chrome over CDP:
 *  - desktop 1280: `/pond/?probe=1` paints `pond-koi`; hovering it forks the live world, a click drops pellets, and once
 *    the food is gone idle heals back to pristine; Chrome's pristine state hash at step 1440 = Node's (scripts/life.ts --snapshot);
 *    the card's frame (layers + sample) at 4× CPU throttle ≤ 16 ms;
 *  - touch 375 × 812: a vertical swipe that starts on the card scrolls the page ≥ 150 px and the world stays
 *    pristine; a tap drops pellets; a 300 ms hold engages the card (lure) and the page does not scroll while engaged;
 *  - L2: each ecosystem card (jelly, slime, fireflies, murmur, terrarium, and X-advanced's plankton and Turing skin) paints, a click
 *    forks its live world, and its frame at 4× CPU throttle is ≤ 16 ms (`__pondBoard`, src/widgets/boards/pond/index.ts);
 *    the plankton's pristine state hash at step 2000 = Node's (scripts/life-plankton.ts), the Turing skin's at 1200 (scripts/life-turing.ts);
 *  - L3.5, on all six cards at 375 and 390 px (touch, coarse pointer): each card draws at F0.10's phone tier
 *    (`cardFps(fps, 'phone')`, counted draws over 2 s), a vertical swipe that starts on it scrolls ≥ 150 px with its
 *    world pristine, a tap acts (the world forks live) and a 300 ms hold engages it;
 *  - L3.5 reduced motion (390 px, `prefers-reduced-motion: reduce`, the wall clock pinned at 06:00): no card's pixels
 *    change over 2 s or after a tap, and every world stays pristine;
 *  - X1: `?day=` sets the pond's day (and survives the app's URL sync); nothing is stored without the opt-in, TOOLS ›
 *    POND MEMORY stores one record (an aged record grows fry), and off deletes it; a card's OPEN runs a view
 *    transition to its widget page and Back runs one home, the flying card's canvas hidden in flight; under reduced
 *    motion, or without `document.startViewTransition`, the same swaps are instant;
 *  - screenshots (dark and light_signal) into `<out>` (default .snapshots/l1).
 * Needs dist/: `npx vite build`, then `npx tsx scripts/life-browser.ts [outDir]` (it runs `vite preview` itself).
 * Never hangs: every CDP call has a timeout (scripts/lib/cdp.ts), the pages and the preview server close in `finally`,
 * and a watchdog (`LIFE_BROWSER_TIMEOUT_S`, default 600 s) kills Chrome and the server and fails the run.
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, serveDist, sleep, type Page } from './lib/cdp'
import { pinnedClockScript } from './lib/freeze'
import { lifeSnapshot, pond as pondModule } from './life'
import { planktonSnapshot } from './life-plankton'
import { turingSnapshot } from './life-turing'
import { flowSnapshot } from './life-flow'
import { cardFps } from '../src/widgets/fps'

const argv = process.argv.slice(2), onlyAt = argv.indexOf('--only')
const only = onlyAt >= 0 ? new Set(argv[onlyAt + 1].split(',').map(s => s.trim()).filter(Boolean)) : undefined
const runs = (part: string) => !only || only.has(part)
const out = argv.find((a, i) => !a.startsWith('-') && !(onlyAt >= 0 && i === onlyAt + 1)) ?? join('.snapshots', 'l1')
mkdirSync(out, { recursive: true })
if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
const server = await serveDist(Number(process.env.PREVIEW_PORT) || 4321)
const pages = new Set<Page>()
const open = async (w: number, h: number) => { const p = await launch(w, h); pages.add(p); return p }
const closeAll = async () => { for (const p of pages) await p.close().catch(() => {}); pages.clear(); server.stop() }
const limit = (Number(process.env.LIFE_BROWSER_TIMEOUT_S) || 1200) * 1000
// performance.now(): the Node hashes below freeze `Date` (freezeWallClock), which would stop this clock
const t0 = performance.now()
let step = 'start'
/** Name the step the watchdog would report, with the time it started. */
const at = (name: string) => { step = `${name} (from ${((performance.now() - t0) / 1000).toFixed(0)} s)` }
const watchdog = setTimeout(() => {
  console.log(`✗ life-browser: the probe ran over ${limit / 1000} s (stuck in: ${step}); killing Chrome and the preview server`)
  void closeAll().finally(() => process.exit(1))
}, limit)
const card = `document.querySelector('[data-card-id="pond-koi"]')`
/** Ready waits (ms): a first paint on a starved shared box has taken over 20 s (a load wait, not a budget). */
const READY_MS = 60_000
/** How long a held finger may wait for the card to engage (its 300 ms hold, plus a busy runner's late timer and render). */
const HOLD_WAIT_MS = 1500
/**
 * Scroll pond card `id` to the middle and wait (bounded) for its next draw: DotCanvas sleeps a card off screen, so a
 * draw after the scroll means it is awake on screen. Replaces a fixed 900 ms; a card that never draws fails its own check.
 */
const showCard = async (p: Page, id: string, ms = 5000) => {
  const d = `globalThis.__pondBoard?.draws('${id}') ?? 0`
  const d0 = await p.js<number>(`document.querySelector('[data-card-id="${id}"]')?.scrollIntoView({ block: 'center' }), ${d}`)
  return p.waitFor(`${d} > ${d0}`, ms)
}
const rectOf = `(() => { const r = ${card}.querySelector('canvas,svg').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`
try {
  // ── desktop ──
  if (runs('desktop')) {
    at('desktop: load')
    const page = await open(1280, 900)
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__POND_PROBE__ = true' })
    // day 0 (X1): the canonical pond, so Chrome's pristine run is the one Node hashes
    await page.cdp('Page.navigate', { url: `${server.url}pond/?probe=1&day=2025-10-27` })
    const ready = await page.waitFor(`!!globalThis.__pond && !!${card}?.querySelector('canvas,svg')`, READY_MS)
    check('life-browser: /pond/ paints pond-koi (desktop)', ready, page.logs.join('; '))
    await page.js(`${card}.scrollIntoView({ block: 'center' })`); await sleep(1500)
    await page.shot(join(out, 'pond-desktop.png'))
    const node = (await lifeSnapshot())['pond@1440'], chromeHash = await page.js<string>('__pond.hash(1440)')
    check('life-browser: Chrome state hash at step 1440 = Node hash', chromeHash === node, `${chromeHash} vs ${node}`)
    const [x, y, w, h] = await page.js<number[]>(rectOf)
    for (let i = 0; i <= 12; i++) { await page.mouse('mouseMoved', x + w * (.3 + .03 * i), y + h * .55, 0); await sleep(40) }
    check('life-browser: hover forks the live world', await page.waitFor(`__pond.mode() !== 'pristine'`, 2000), await page.js('__pond.mode()'))
    at('desktop: a click drops pellets')
    await page.mouse('mouseMoved', x + w * .5, y + h * .5, 0); await page.mouse('mousePressed', x + w * .5, y + h * .5); await sleep(80); await page.mouse('mouseReleased', x + w * .5, y + h * .5)
    check('life-browser: a click drops pellets', await page.waitFor('__pond.pellets() > 0', 2000), `${await page.js('__pond.pellets()')} pellets`)
    await page.shot(join(out, 'pond-desktop-fed.png'))
    await page.mouse('mouseMoved', 5, 5, 0)
    at('desktop: idle heals')
    // the heal waits for the meal (#90): a pellet floats up to 14 s, then 4 s idle, up to 9 s clear of the loop seam, a 6 s heal
    const fed = await page.waitFor(`__pond.pellets() === 0`, 20000)
    check('life-browser: once the food is gone, idle heals back to pristine', fed && await page.waitFor(`__pond.mode() === 'pristine'`, 22000), `${await page.js('__pond.pellets()')} pellets, ${await page.js('__pond.mode()')}`)
    at('desktop: bench at 4× throttle')
    await page.cdp('Emulation.setCPUThrottlingRate', { rate: 4 })
    // bounded: a starved box at 4× throttle must fail this check, not hang the run
    // best of three medians: one median on a crowded box catches other agents' bursts (9.8–16.4 ms across runs)
    const ms = await page.js<number>('Math.min(__pond.bench(24), __pond.bench(24), __pond.bench(24))', 150_000).catch((e: Error) => { console.log(`  bench: ${e.message}`); return Infinity })
    await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    check('life-browser: pond-koi median card draw ≤ 16 ms at 4× throttle (best of 3 medians)', ms <= 16, `${ms.toFixed(2)} ms`)
    // ── L2 smoke: every ecosystem card paints, a click forks its live world, and it draws in budget at 4× throttle ──
    for (const id of ['pond-jelly', 'pond-slime', 'pond-fireflies', 'pond-murmur', 'pond-terrarium', 'pond-plankton', 'pond-turing', 'pond-flow']) {
      at(`desktop: ${id}`)
      const el = `document.querySelector('[data-card-id="${id}"]')`
      await showCard(page, id)
      const painted = await page.waitFor(`!!globalThis.__pondBoard && !!${el}?.querySelector('canvas,svg')`, 15000)
      const [cx, cy, cw, ch] = await page.js<number[]>(`(() => { const r = ${el}.querySelector('canvas,svg').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`)
      await page.mouse('mouseMoved', cx + cw * .5, cy + ch * .55, 0); await page.mouse('mousePressed', cx + cw * .5, cy + ch * .55); await sleep(80); await page.mouse('mouseReleased', cx + cw * .5, cy + ch * .55)
      const live = await page.waitFor(`__pondBoard.mode('${id}') !== 'pristine'`, 2000)
      await page.mouse('mouseMoved', 5, 5, 0)
      check(`life-browser: ${id} paints and a click forks its live world`, painted && live, `${await page.js(`__pondBoard.mode('${id}')`)}`)
      await page.cdp('Emulation.setCPUThrottlingRate', { rate: 4 })
      const bms = await page.js<number>(`Math.min(__pondBoard.bench('${id}', 16), __pondBoard.bench('${id}', 16))`, 120_000).catch((e: Error) => { console.log(`  bench: ${e.message}`); return Infinity })
      await page.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
      check(`life-browser: ${id} median card draw ≤ 16 ms at 4× throttle (best of 2 medians)`, bms <= 16, `${bms.toFixed(2)} ms`)
    }
    await page.shot(join(out, 'pond-desktop-l2.png'))
    at('desktop: plankton hash')
    const pNode = (await planktonSnapshot(pondModule))['plankton@2000'], pChrome = await page.js<string>('__pondBoard.planktonHash(2000)', 60_000)
    check('life-browser: pond-plankton Chrome state hash at step 2000 = Node hash', pChrome === pNode, `${pChrome} vs ${pNode}`)
    at('desktop: turing hash')
    const tNode = (await turingSnapshot(pondModule))['turing@1200'], tChrome = await page.js<string>('__pondBoard.turingHash(1200)', 60_000)
    check('life-browser: pond-turing Chrome state hash at step 1200 = Node hash', tChrome === tNode, `${tChrome} vs ${tNode}`)
    at('desktop: flow hash')
    const fNode = (await flowSnapshot(pondModule))['flow@1000'], fChrome = await page.js<string>('__pondBoard.flowHash(1000)', 60_000)
    check('life-browser: pond-flow Chrome state hash at step 1000 = Node hash', fChrome === fNode, `${fChrome} vs ${fNode}`)
    at('desktop: light theme')
    await page.cdp('Page.navigate', { url: `${server.url}pond/?theme=light_signal` })
    await page.waitFor(`!!${card}?.querySelector('canvas,svg')`, READY_MS)
    await page.js(`${card}.scrollIntoView({ block: 'center' })`); await sleep(1500)
    await page.shot(join(out, 'pond-light.png'))
    check('life-browser: no uncaught errors (desktop)', !page.logs.filter(l => !/main thread/.test(l)).length, page.logs.join('; '))
    await page.close(); pages.delete(page)
  }
  // ── touch ──
  if (runs('touch')) {
    at('touch: load')
    const page = await open(375, 812)
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__POND_PROBE__ = true' })
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    await page.cdp('Emulation.setDeviceMetricsOverride', { width: 375, height: 812, deviceScaleFactor: 2, mobile: true })
    const load = () => page.cdp('Page.navigate', { url: `${server.url}pond/?probe=1` }).then(() => page.waitFor(`!!globalThis.__pond && !!${card}?.querySelector('canvas,svg')`, READY_MS))
    check('life-browser: /pond/ paints pond-koi (touch 375)', await load(), page.logs.join('; '))
    // The swipe. Two things made it flaky on a loaded box:
    //  - room: the pond board is one card, and since the density grids (T3) the page has only ~100 px to scroll below
    //    it, so the check had fallen back to "or to the end of the page". A spacer after the app (outside its
    //    layout) gives the page room, so the swipe must scroll the full 150 px again.
    //  - pacing: CDP sends the finger's moves one round trip apart. When the box is starved, the first move can land
    //    more than TOUCH.hold (300 ms) after the touch started; by the touch policy that is a hold, which grabs the
    //    card and blocks the scroll (0 px). The page timestamps the first touchstart and touchmove itself; a try
    //    whose first move came that late was not a swipe, so it is retried on a fresh page (at most 3 tries).
    let [x, y, w, h] = [0, 0, 0, 0]
    let swipe = { scrolled: 0, room: 0, gap: Infinity, mode: '' }, tries = 0
    for (; tries < 3; tries++) {
      at(`touch: swipe try ${tries + 1}`)
      if (tries) await load()
      await page.js(`(() => {
        const room = document.createElement('div'); room.id = 'probe-room'; room.style.height = innerHeight + 'px'; document.body.append(room)
        globalThis.__swipe = {}
        addEventListener('touchstart', () => { __swipe.start ??= performance.now() }, { capture: true, passive: true })
        addEventListener('touchmove', () => { __swipe.move ??= performance.now() }, { capture: true, passive: true })
      })()`)
      await page.js(`${card}.scrollIntoView({ block: 'start' }); window.scrollBy(0, -40)`); await sleep(800)
      if (!tries) await page.shot(join(out, 'pond-touch.png'));
      [x, y, w, h] = await page.js<number[]>(rectOf)
      const y0 = await page.js<number>('scrollY'), room = (await page.js<number>('document.documentElement.scrollHeight - innerHeight')) - y0
      // a long, steady swipe that starts low on the card and stays on screen: 24 moves of 14 px (headless Chrome has
      // no fling, so the scroll is the finger's travel, 322 px less the touch slop)
      await page.touch(Array.from({ length: 24 }, (_, i) => [[x + w * .5, y + h * .85 - i * 14]]))
      await sleep(600)
      const t = await page.js<{ start?: number; move?: number }>('__swipe')
      swipe = { scrolled: (await page.js<number>('scrollY')) - y0, room, gap: (t.move ?? Infinity) - (t.start ?? 0), mode: await page.js<string>('__pond.mode()') }
      if (swipe.gap < 300) break
      console.log(`  swipe try ${tries + 1}: the first move came ${swipe.gap.toFixed(0)} ms after the touch started (a hold by the policy: the box is starved); retrying`)
    }
    check('life-browser: a vertical swipe on the card scrolls ≥ 150 px and the world stays pristine', swipe.gap < 300 && swipe.scrolled >= 150 && swipe.mode === 'pristine',
      `${swipe.scrolled.toFixed(0)} px of ${swipe.room.toFixed(0)} px room, ${swipe.mode}; first move ${swipe.gap.toFixed(0)} ms after the start (try ${Math.min(tries + 1, 3)} of 3)`)
    at('touch: tap and hold')
    await page.js(`${card}.scrollIntoView({ block: 'center' })`); await sleep(800);
    [x, y, w, h] = await page.js<number[]>(rectOf)
    await page.tap(x + w * .5, y + h * .55)
    check('life-browser: a tap drops pellets (touch)', await page.waitFor('__pond.pellets() > 0', 2000), `${await page.js('__pond.pellets()')} pellets`)
    await sleep(7500)
    const yHold = await page.js<number>('scrollY'), hx = x + w * .5, hy = y + h * .5
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: hx, y: hy }] })
    // the hold's 300 ms timer and the render it sets off can run late on a busy runner: wait for the engaged state while
    // the finger stays down, rather than reading once at 450 ms (#642)
    await sleep(300)
    const engaged = await page.waitFor(`${card}.classList.contains('dot-card--engaged') || !!${card}.closest('[data-engaged]')`, HOLD_WAIT_MS)
    for (let i = 1; i <= 8; i++) { await page.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: hx, y: hy - i * 12 }] }); await sleep(40) }
    const lure = await page.js<number>('__pond.lure()'), still = Math.abs((await page.js<number>('scrollY')) - yHold)
    await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    check('life-browser: a 300 ms hold engages the card (lure) and the page does not scroll during the engaged drag', engaged && lure === 1 && still < 2, `engaged ${engaged}, lure ${lure}, scrolled ${still.toFixed(0)} px`)
    check('life-browser: no uncaught errors (touch)', !page.logs.filter(l => !/main thread/.test(l)).length, page.logs.join('; '))
    await page.close(); pages.delete(page)
  }
  // ── X1: ?day=, the opt-in pond memory, view transitions ──
  if (runs('x1')) {
    at('X1: ?day= and storage')
    const page = await open(1280, 900)
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__POND_PROBE__ = true' })
    const mcard = `document.querySelector('[data-card-id="pond-marble"]')`
    const go = async (q: string) => { await page.cdp('Page.navigate', { url: `${server.url}pond/${q}` }); return page.waitFor(`!!globalThis.__pondBoard && !!${mcard}?.querySelector('canvas,svg')`, READY_MS) }
    const ok = await go('?probe=1&day=2026-10-31')
    await sleep(3000) // past the idle read
    const d = await page.js<{ day: number; age: number }>('__pondBoard.day()'), search = await page.js<string>('location.search')
    const stored = await page.js<string[]>('Object.keys(localStorage)')
    check('life-browser: X1 ?day=2026-10-31 sets day 369 (age 0) and stays in the address bar', ok && d.day === 369 && d.age === 0 && /day=2026-10-31/.test(search), `${JSON.stringify(d)}, ${search}`)
    check('life-browser: X1 nothing is stored for the pond without the opt-in (after load and the idle read)', !stored.some(k => /pond/.test(k)), stored.join(', '))
    // an aged record (as if POND MEMORY had been on for 25 visits): 2 fry hatch
    await page.js(`localStorage.setItem('dot480:pond', JSON.stringify({ v: 1, born: '2026-09-01', last: '2026-10-30', visits: 25 }))`)
    await go('?probe=1&day=2026-10-31'); await sleep(3000)
    await page.js(`${card}.scrollIntoView({ block: 'center' })`); await sleep(1200)
    const aged = await page.js<{ day: number; age: number }>('__pondBoard.day()'), koi = await page.js<number>('__pond.koi()'), rec = await page.js<string>(`localStorage.getItem('dot480:pond')`)
    check('life-browser: X1 an opted-in record ages the pond: a visit counted once (25 → 26 visits, age 25), 2 fry hatch (8 koi)', aged.age === 25 && koi === 8 && /"visits":26/.test(rec), `${JSON.stringify(aged)}, ${koi} koi, ${rec}`)
    await page.shot(join(out, 'x1-pond-aged.png'))
    await page.js(`localStorage.removeItem('dot480:pond')`)
    await page.close(); pages.delete(page)

    at('X1: TOOLS › POND MEMORY')
    const ph = await open(390, 844)
    await ph.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__POND_PROBE__ = true' })
    await ph.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    await ph.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await ph.cdp('Page.navigate', { url: `${server.url}pond/?probe=1` })
    await ph.waitFor(`!!globalThis.__pondBoard && !!${card}?.querySelector('canvas,svg')`, READY_MS)
    const tools = `[...document.querySelectorAll('nav.tabbar button')].find(b => /TOOLS/.test(b.textContent))`
    await ph.js(`${tools}.click()`)
    const shown = await ph.waitFor(`!!document.querySelector('.tools-sheet .tool-pond')`, 15000)
    const before = await ph.js<string | null>(`localStorage.getItem('dot480:pond')`)
    await ph.js(`document.querySelector('.tools-sheet .tool-pond').click()`); await ph.waitFor(`localStorage.getItem('dot480:pond') !== null`, 5000)
    const on = await ph.js<string | null>(`localStorage.getItem('dot480:pond')`)
    await ph.js(`${tools}.click()`); await ph.waitFor(`!!document.querySelector('.tools-sheet .tool-pond')`, 15000)
    const pressed = await ph.js<string | null>(`document.querySelector('.tools-sheet .tool-pond').getAttribute('aria-checked')`)
    await ph.js(`document.querySelector('.tools-sheet .tool-pond').click()`); await ph.waitFor(`localStorage.getItem('dot480:pond') === null`, 5000)
    const off = await ph.js<string | null>(`localStorage.getItem('dot480:pond')`)
    check('life-browser: X1 TOOLS › POND MEMORY (on /pond/): off at first; on writes one small record; it shows pressed; off deletes it',
      shown && before === null && !!on && on.length <= 200 && /"visits":1/.test(on) && pressed === 'true' && off === null, `before ${before}, on ${on}, pressed ${pressed}, off ${off}`)
    check('life-browser: X1 no uncaught errors (TOOLS)', !ph.logs.filter(l => !/main thread/.test(l)).length, ph.logs.join('; '))
    await ph.close(); pages.delete(ph)

    // view transitions: OPEN on a card, Back home; with and without reduced motion, and without the API
    /** Every view transition the hook saw has finished (none ran: true at once). */
    const settled = '!globalThis.__vt || __vt.done === __vt.n'
    /** No card carries the flight's name or class. */
    const unnamed = `![...document.querySelectorAll('[data-card-id]')].some(e => e.style.viewTransitionName || e.classList.contains('vt-fly'))`
    const vtRun = async (mode: 'vt' | 'reduce' | 'none') => {
      at(`X1: view transition (${mode})`)
      const p = await open(1280, 900)
      await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `globalThis.__POND_PROBE__ = true; globalThis.__vt = { n: 0, done: 0, named: [], hidden: [] };
        ${mode === 'none' ? 'delete Document.prototype.startViewTransition; delete document.startViewTransition;' : `
        // in its own scope: other scripts injected into the page share the global one (a second top-level const throws)
        ;(() => {
          const o = Document.prototype.startViewTransition
          if (o) Document.prototype.startViewTransition = function (cb) {
            __vt.n++
            const seen = () => { for (const e of document.querySelectorAll('[data-card-id]')) if (e.style.viewTransitionName) { __vt.named.push(e.closest('.wp') ? 'page' : 'board'); const c = e.querySelector('canvas'); if (c) __vt.hidden.push(getComputedStyle(c).visibility) } }
            seen()
            const t = o.call(this, async () => { await cb(); seen() })
            // the site clears the name when finished settles; this handler runs just before the site's
            const end = () => { __vt.done++ }
            t.finished.then(end, end)
            return t
          }
        })()`}` })
      if (mode === 'reduce') await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      await p.cdp('Page.navigate', { url: `${server.url}pond/?probe=1` })
      const ready = await p.waitFor(`!!globalThis.__pondBoard && !!${mcard}?.querySelector('canvas,svg')`, READY_MS)
      await p.js(`${mcard}.scrollIntoView({ block: 'center' })`); await sleep(800)
      // OPEN → sits in the row under the card
      await p.js(`${mcard}.parentElement.querySelector('.dot-card-row-open').click()`)
      const opened = await p.waitFor(`location.pathname === '/widget/pond-marble/' && !!document.querySelector('.wp [data-card-id="pond-marble"] canvas')`, 20000)
      await p.waitFor(settled, 10000)
      if (mode === 'vt') await p.shot(join(out, 'x1-vt-widget.png'))
      // read safely: a missing hook fails the check with where the page went, not the whole run
      const n1 = await p.js<number>('globalThis.__vt?.n ?? -1')
      await p.js('history.back()')
      // the canvas is back inside the transition's update, before it animates: wait for every transition to finish
      // (bounded) and the site's cleanup, then read the names (a fixed 900 ms raced a busy runner, #489)
      const back = await p.waitFor(`location.pathname === '/pond/' && !!${mcard}?.querySelector('canvas')`, 20000)
      await p.waitFor(`(${settled}) && ${unnamed}`, 10000)
      const vt = await p.js<{ n: number; done: number; named: string[]; hidden: string[]; lost?: string }>(`globalThis.__vt ?? { n: -1, done: -1, named: [], hidden: [], lost: location.href + ' after ' + performance.getEntriesByType('navigation').length + ' load(s), probe ' + !!globalThis.__POND_PROBE__ }`)
      const clean = await p.js<boolean>(unnamed)
      const errs = p.logs.filter(l => !/main thread/.test(l))
      await p.close(); pages.delete(p)
      return { ready, opened, back, n1, vt, clean, errs }
    }
    const a = await vtRun('vt')
    check('life-browser: X1 OPEN flies the card to its widget page and Back flies it home (2 view transitions; the card named on both sides, its canvas hidden in flight; names cleared after)',
      a.ready && a.opened && a.back && a.n1 === 1 && a.vt.n === 2 && a.vt.named.includes('board') && a.vt.named.includes('page') && a.vt.hidden.every(v => v === 'hidden') && a.clean && !a.errs.length,
      `${JSON.stringify(a.vt)}, opened ${a.opened}, back ${a.back}, clean ${a.clean}${a.errs.length ? `, errors ${a.errs.join('; ')}` : ''}`)
    const r = await vtRun('reduce')
    check('life-browser: X1 under reduced motion OPEN and Back are instant swaps (no view transition)', r.ready && r.opened && r.back && r.vt.n === 0 && r.clean && !r.errs.length, `${JSON.stringify(r.vt)}, opened ${r.opened}, back ${r.back}`)
    const z = await vtRun('none')
    check('life-browser: X1 without document.startViewTransition OPEN and Back work as before (instant)', z.ready && z.opened && z.back && z.clean && !z.errs.length, `opened ${z.opened}, back ${z.back}${z.errs.length ? `, errors ${z.errs.join('; ')}` : ''}`)
  }
  // ── L3.5: all six cards on a phone, at 375 and 390 px ──
  const IDS = ['pond-koi', 'pond-jelly', 'pond-slime', 'pond-fireflies', 'pond-murmur', 'pond-terrarium']
  const elOf = (id: string) => `document.querySelector('[data-card-id="${id}"]')`
  const rectOfEl = (id: string) => `(() => { const r = ${elOf(id)}.querySelector('canvas,svg').getBoundingClientRect(); return [r.x, r.y, r.width, r.height] })()`
  const phone = async (width: number, reduce = false) => {
    const page = await open(width, 844)
    await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__POND_PROBE__ = true' })
    // reduced motion compares frames, so pin the wall clock: koi, fireflies and terrarium draw the hour (the dawn
    // dither, the hour's creeper, the moon), and a tap's redraw a minute later showed new pixels (#28). 06:00 is mid-dawn
    if (reduce) await page.cdp('Page.addScriptToEvaluateOnNewDocument', { source: pinnedClockScript(2026, 10, 16, 6, 0) })
    await page.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 })
    await page.cdp('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 2, mobile: true })
    if (reduce) await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await page.cdp('Page.navigate', { url: `${server.url}pond/?probe=1` })
    const ok = await page.waitFor(`!!globalThis.__pondBoard && !!${card}?.querySelector('canvas,svg')`, READY_MS)
    await page.js(`(() => {
      const room = document.createElement('div'); room.style.height = innerHeight + 'px'; document.body.append(room)
      globalThis.__swipe = {}
      addEventListener('touchstart', () => { __swipe.start ??= performance.now() }, { capture: true, passive: true })
      addEventListener('touchmove', () => { __swipe.move ??= performance.now() }, { capture: true, passive: true })
    })()`)
    return { page, ok }
  }
  for (const width of [375, 390].filter(w => runs(`phone${w}`))) {
    at(`phone ${width}: load`)
    const { page, ok } = await phone(width)
    const coarse = await page.js<boolean>(`matchMedia('(pointer: coarse)').matches`)
    check(`life-browser: /pond/ paints at ${width} px (coarse pointer ${coarse})`, ok, page.logs.join('; '))
    const swipeBad: string[] = [], tapBad: string[] = [], holdBad: string[] = [], fpsBad: string[] = [], rates: string[] = []
    // the phone tier first, on the untouched page: draws counted over 2 s with each card on screen (input makes a
    // card draw on the next animation frame as well, so this runs before any card is touched); one re-count if over
    for (const id of IDS) {
      at(`phone ${width}: ${id} fps`)
      const want = cardFps((await page.js<number>(`__pondBoard.fps('${id}')`)) ?? 12, 'phone')
      await showCard(page, id)
      let rate = Infinity
      for (let k = 0; k < 2 && !(rate <= want * 1.15 + 1); k++) {
        const d0 = await page.js<number>(`__pondBoard.draws('${id}')`); await sleep(2000)
        rate = Math.min(rate, ((await page.js<number>(`__pondBoard.draws('${id}')`)) - d0) / 2)
      }
      rates.push(`${id.slice(5)} ${rate.toFixed(1)}/${want}`)
      if (!(rate <= want * 1.15 + 1 && rate >= 3)) fpsBad.push(`${id} ${rate.toFixed(1)} fps (tier ${want})`)
    }
    for (const id of IDS) {
      at(`phone ${width}: ${id}`)
      const el = elOf(id)
      // the swipe (a try whose first move came after the hold time was a hold by the policy: retried, as above)
      let res = { scrolled: 0, gap: Infinity, mode: '' }
      for (let tries = 0; tries < 3; tries++) {
        await page.js(`__swipe.start = undefined; __swipe.move = undefined; ${el}.scrollIntoView({ block: 'start' }); window.scrollBy(0, -40)`); await sleep(700)
        const [x, y, w, h] = await page.js<number[]>(rectOfEl(id)), y0 = await page.js<number>('scrollY')
        await page.touch(Array.from({ length: 24 }, (_, i) => [[x + w * .5, Math.min(y + h * .85, 830) - i * 14]]))
        await sleep(500)
        const tm = await page.js<{ start?: number; move?: number }>('__swipe')
        res = { scrolled: (await page.js<number>('scrollY')) - y0, gap: (tm.move ?? Infinity) - (tm.start ?? 0), mode: await page.js<string>(`__pondBoard.mode('${id}')`) }
        if (res.gap < 300) break
      }
      if (!(res.gap < 300 && res.scrolled >= 150 && res.mode === 'pristine')) swipeBad.push(`${id} ${res.scrolled.toFixed(0)} px ${res.mode} (first move ${res.gap.toFixed(0)} ms)`)
      // a tap acts
      await page.js(`${el}.scrollIntoView({ block: 'center' })`); await sleep(600)
      const [x, y, w, h] = await page.js<number[]>(rectOfEl(id))
      await page.tap(x + w * .5, y + h * .55)
      if (!(await page.waitFor(`__pondBoard.mode('${id}') !== 'pristine'`, 2500))) tapBad.push(id)
      // a 300 ms hold engages
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x + w * .4, y: y + h * .5 }] })
      await sleep(300)
      // waited for, as above: a lone read at 450 ms missed pond-terrarium's engage on a busy runner (#642)
      if (!(await page.waitFor(`${el}.classList.contains('dot-card--engaged') || !!${el}.closest('[data-engaged]')`, HOLD_WAIT_MS))) holdBad.push(id)
      await page.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await sleep(200)
    }
    check(`life-browser: ${width} px: each pond card draws at F0.10's phone tier (draws/s / tier)`, !fpsBad.length, fpsBad.join('; ') || rates.join(', '))
    check(`life-browser: ${width} px: on all 6 cards a vertical swipe scrolls ≥ 150 px with the world pristine`, !swipeBad.length, swipeBad.join('; '))
    check(`life-browser: ${width} px: on all 6 cards a tap acts (the world forks live)`, !tapBad.length, tapBad.join(', '))
    check(`life-browser: ${width} px: on all 6 cards a 300 ms hold engages the card`, !holdBad.length, holdBad.join(', '))
    check(`life-browser: no uncaught errors (${width} px)`, !page.logs.filter(l => !/main thread/.test(l)).length, page.logs.join('; '))
    await page.close(); pages.delete(page)
  }
  // ── L3.5 reduced motion: nothing moves, a tap reaches no world ──
  if (runs('reduced')) {
    at('reduced motion')
    const { page, ok } = await phone(390, true)
    const pixels = (id: string) => page.js<string>(`(() => {
      const c = ${elOf(id)}.querySelector('canvas'); if (!c) return ${elOf(id)}.querySelector('svg').innerHTML
      const s = c.toDataURL(); let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0 } return h.toString(16)
    })()`)
    const bad: string[] = []
    for (const id of IDS) {
      await page.js(`${elOf(id)}.scrollIntoView({ block: 'center' })`); await sleep(900)
      const a = await pixels(id); await sleep(2000)
      const b = await pixels(id)
      const [x, y, w, h] = await page.js<number[]>(rectOfEl(id))
      await page.tap(x + w * .5, y + h * .55); await sleep(1000)
      const c = await pixels(id), mode = await page.js<string>(`__pondBoard.mode('${id}')`)
      if (a !== b || b !== c || mode !== 'pristine') bad.push(`${id}${a !== b ? ' moved' : ''}${b !== c ? ' tap changed it' : ''}${mode !== 'pristine' ? ` ${mode}` : ''}`)
    }
    check('life-browser: reduced motion: no pond card changes over 2 s or after a tap, every world pristine (390 px)', ok && !bad.length, bad.join('; '))
    await page.close(); pages.delete(page)
  }
} catch (e) {
  check('life-browser: the probe ran to the end', false, (e as Error).message)
} finally { clearTimeout(watchdog); await closeAll() }
if (failures) { console.log(`\n${failures} probe check(s) failed`); process.exit(1) }
