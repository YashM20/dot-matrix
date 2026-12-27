/**
 * The workshop board's touch policy in headless Chrome (docs/living-matter/M-materials.md §2.4, M3.12), against
 * `vite preview` of `dist/` on port 4391 (build first). Scroll first (docs/UX-PLAN.md §10):
 *  - touch 375×812, `/workshop/?probe=1`: a vertical swipe on each of the five cards never changes data; a held
 *    finger on the ferrofluid switches its magnet on and the lift switches it off; two frost
 *    flakes and three kintsugi breaks hash the same in Chrome as in Node; a swipe leaves the kintsugi plate pristine
 *    and a tap breaks it.
 * Skips with a notice when no Chrome is found; exits non-zero on any ✗. Closes Chrome and the preview server.
 * (It was the materials board's probe until that board was removed, #378.)
 *
 * Every step runs under a deadline (`step`, 20 s, 45 s for the first page): a stalled page or Chrome fails that step
 * with its name instead of holding the CI shard. `WORKSHOP_STALL=<step name>` hangs that step on purpose, to check the
 * deadline (#523): in the page once it is open, in Node before (`launch Chrome`). Read the kintsugi break by polling: a
 * tap stays down until the card drew it (`holdTap`, src/engine/interaction/gesture.ts, up to 500 ms).
 *   npx tsx scripts/workshop-browser.ts
 *   WORKSHOP_STALL='kintsugi: tap' npx tsx scripts/workshop-browser.ts   fails in 20 s, naming the step
 */
import { findChrome, launch, serveDist, sleep, type Page } from './lib/cdp'
import { flakeHash } from '../src/widgets/boards/workshop-frost'
import { breakHash } from '../src/widgets/boards/workshop-kintsugi'

const PORT = 4391, W = 375, H = 812
if (!findChrome()) { console.log('workshop-browser: no Chrome found (set $CHROME): skipped'); process.exit(0) }

let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} workshop-browser: ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
const server = await serveDist(PORT)
// widened on purpose: the steps set it inside closures, which narrowing can't see, so `finally` would read it as always null
let page = null as Page | null

/** A step's deadline (ms): a stall fails the step by name, well inside the probe runner's 5 minutes. */
const STEP_MS = 20_000
class Stall extends Error {}
/** Runs `fn` as the named step; rejects with a `Stall` naming it after `ms`. `WORKSHOP_STALL` hangs one step (in the page, in Node before it opens). */
async function step<T>(name: string, fn: () => Promise<T>, ms = STEP_MS): Promise<T> {
  const t0 = Date.now()
  let timer: ReturnType<typeof setTimeout> | undefined
  const deadline = new Promise<never>((_, fail) => { timer = setTimeout(() => fail(new Stall(`step "${name}" stalled: no answer in ${ms / 1000} s`)), ms) })
  const run = process.env.WORKSHOP_STALL === name ? async () => { await (page ? page.js('new Promise(() => {})') : new Promise(() => {})); return fn() } : fn
  try { return await Promise.race([run(), deadline]) } finally { clearTimeout(timer); if (Date.now() - t0 > ms / 2) console.log(`  slow step "${name}": ${Date.now() - t0} ms`) }
}

const card = (id: string) => `document.querySelector('[data-card-id="${id}"]')`
/** Client point of card cell (cx, cy) on the card's dot surface. */
async function at(p: Page, id: string, cx: number, cy: number): Promise<[number, number]> {
  return p.js<[number, number]>(`(() => { const s = ${card(id)}.querySelector('canvas, svg').getBoundingClientRect(); return [s.left + (${cx} + .5) / 144 * s.width, s.top + (${cy} + .5) / 144 * s.height] })()`)
}
/** Every workshop card's control values (a11y inputs and switches), as one string. */
const dataOf = (p: Page) => p.js<string>(`[...document.querySelectorAll('[data-card-id^="mat-"]')].map(c => c.dataset.cardId + ':' + [...c.querySelectorAll('[aria-valuenow], [aria-checked]')].map(e => e.getAttribute('aria-valuenow') ?? e.getAttribute('aria-checked')).join(',')).join('|')`)
/**
 * The page's pointer and scroll events, newest last (`evlog()` reads them for a failed check). A swipe ends in a fling
 * that keeps scrolling, and the card drops a finger that lands within 120 ms of a scroll (it stops the fling).
 */
const EVLOG = `(() => { if (window.__evlog) return; const l = window.__evlog = [], at = () => Math.round(performance.now()) + ' f' + window.__frames
  window.__frames = 0; const tick = () => { window.__frames++; requestAnimationFrame(tick) }; requestAnimationFrame(tick)
  const where = e => e.target?.closest?.('[data-card-id]')?.dataset.cardId ?? e.target?.nodeName
  for (const t of ['pointerdown', 'pointerup', 'pointercancel']) addEventListener(t, e => l.push(t.slice(7) + ' ' + at() + ' ' + where(e)), { capture: true })
  const what = e => e.target?.nodeName + '.' + String(e.target?.className?.baseVal ?? e.target?.className ?? '').split(' ')[0]
  for (const t of ['gotpointercapture', 'lostpointercapture', 'click']) addEventListener(t, e => l.push(t.replace('pointercapture', 'cap') + ' ' + at() + ' ' + what(e)), { capture: true })
  addEventListener('scroll', () => { window.__lastScroll = performance.now(); const e = l.at(-1); if (e?.[0] === 'scroll') e[2] = at(); else l.push(['scroll', at(), at()]) }, { capture: true, passive: true })
})()`
const evlog = (p: Page) => p.js<string>(`'now ' + Math.round(performance.now()) + ' f' + window.__frames + ': ' + (window.__evlog ?? []).slice(-10).map(e => Array.isArray(e) ? 'scroll ' + e[1] + '..' + e[2] : e).join(', ')`)
/** The card in the middle of the view, once the page has stopped scrolling (a fling from the last swipe included). */
const center = async (p: Page, id: string) => {
  await p.js(EVLOG)
  await p.js(`${card(id)}.scrollIntoView({ block: 'center' })`)
  await sleep(400)
  await p.waitFor(`performance.now() - (window.__lastScroll ?? 0) > 250`, 4000)
  await p.js(`${card(id)}.scrollIntoView({ block: 'center' })`)
  await sleep(200)
}
/** The page's frame rate over 2 s, printed: a tap or a short drag on a live card needs a few of its frames. */
const fps = async (p: Page, where: string) => console.log(`  ${where}: ${(await p.js<number>(`new Promise(done => { let n = 0; const t0 = performance.now()
  const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else done(n / ((performance.now() - t0) / 1000)) }; requestAnimationFrame(f) })`)).toFixed(1)} frames/s, WebGL2 ${await p.js<boolean>(`!!document.createElement('canvas').getContext('webgl2')`) ? 'on' : 'off'}`)

try {
  // ── workshop: a swipe on every card; the frost and kintsugi runs through their probe globals (`?probe=1`) ──
  const workshop = async () => {
    const q = page = await step('launch Chrome', () => launch(W, H), 45_000)
    const opened = await step('open /workshop/', async () => {
      await q.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: true })
      await q.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
      await q.cdp('Page.navigate', { url: `${server.url}workshop/?probe=1` })
      return q.waitFor(`!!${card('mat-frost')}?.querySelector('canvas, svg')`, 30000)
    }, 45_000)
    check('touch: /workshop/ opens with the frost', opened)
    await sleep(1500)
    await step('frost: frame rate', async () => { await center(q, 'mat-frost'); await fps(q, 'workshop (touch, the frost in view)') })
    {
      let same = true, detail = ''
      for (const id of ['mat-frost', 'mat-ice', 'mat-kintsugi', 'mat-fold', 'mat-ferro']) await step(`${id}: swipe`, async () => {
        await center(q, id)
        const d0 = await dataOf(q), [x, y] = await at(q, id, 72, 100)
        await q.touch(Array.from({ length: 14 }, (_, i) => [[x, y - i * 14]] as [number, number][]))
        await sleep(500)
        if (await dataOf(q) !== d0) { same = false; detail = id }
      })
      check('every workshop card (touch): a vertical swipe never changes data', same, detail)
    }
    // ── the frost window: two pristine flakes, bit for bit across engines ──
    {
      const ready = await step('frost: probe hooks', () => q.waitFor('!!globalThis.__frost', 15000))
      const node = [flakeHash(2), flakeHash(9)]
      const chrome = ready ? await step('frost: hashes', () => q.js<number[]>('[__frost.hash(2), __frost.hash(9)]')) : []
      check('frost: two snowflakes hash the same in Chrome and Node (pristine runs, bit for bit)', ready && chrome.join() === node.join(), `node ${node.map(h => h.toString(16)).join(' ')}, chrome ${chrome.map(h => h.toString(16)).join(' ')}`)
    }
    // ── the kintsugi plate: pristine breaks bit for bit; the plate's tap ──
    {
      const ready = await step('kintsugi: probe hooks', () => q.waitFor('!!globalThis.__kintsugi', 15000))
      const node = [breakHash(0, 0), breakHash(0, 2), breakHash(5, 1)]
      const chrome = ready ? await step('kintsugi: hashes', () => q.js<number[]>('[__kintsugi.hash(0, 0), __kintsugi.hash(0, 2), __kintsugi.hash(5, 1)]')) : []
      check('kintsugi: three pristine breaks hash the same in Chrome and Node (bit for bit)', ready && chrome.join() === node.join(), `node ${node.map(h => h.toString(16)).join(' ')}, chrome ${chrome.map(h => h.toString(16)).join(' ')}`)
      // the swipe must not break the plate. Its world may still go live: the moves a touch makes after it turned into a
      // scroll, and before the browser cancels it, track a finger that is not down, and a moving pointer forks the
      // world (the #500 flake). A live world with no tap draws the pristine plate, so count breaks, not the mode
      const swiped = await step('kintsugi: swipe', async () => {
        await center(q, 'mat-kintsugi')
        const [x, y] = await at(q, 'mat-kintsugi', 72, 30)
        await q.touch(Array.from({ length: 14 }, (_, i) => [[x, y + i * 14]] as [number, number][]))
        await sleep(500)
        return q.js<[number, string]>('[__kintsugi.taps(), __kintsugi.mode()]')
      })
      const tapped = await step('kintsugi: tap', async () => {
        await center(q, 'mat-kintsugi')
        const [tx, ty] = await at(q, 'mat-kintsugi', 90, 60), f0 = await q.js<number>('__kintsugi.frames()')
        await q.tap(tx, ty)
        // the press stays down until the card drew it (holdTap); poll for the break rather than read once
        await q.waitFor('__kintsugi.taps() >= 1', 4000)
        return [...await q.js<[number, string, number]>('[__kintsugi.taps(), __kintsugi.mode(), __kintsugi.frames()]'), f0] as const
      })
      const ok = swiped[0] === 0 && tapped[0] >= 1
      // on a miss: the card's own frames from the tap to the read (none: the card was paused), and the page's events
      check('mat-kintsugi: a vertical swipe leaves the plate unbroken; a tap breaks it (a live break)', ok, `after the swipe ${swiped[0]} taps (${swiped[1]}), after the tap ${tapped[0]} (${tapped[1]})${ok ? '' : `; the card drew ${tapped[2] - tapped[3]} frames since the tap; ${await step('kintsugi: event log', () => evlog(q))}`}`)
    }
    // ── the ferrofluid: a held finger switches the magnet on under it; letting go switches it off ──
    {
      const ready = await step('ferro: probe hooks', () => q.waitFor('!!globalThis.__ferro', 15000))
      const held = ready ? await step('ferro: hold', async () => {
        await center(q, 'mat-ferro')
        const [x, y] = await at(q, 'mat-ferro', 60, 64), pt = [{ x, y, id: 0, radiusX: 2, radiusY: 2, force: 1 }]
        await q.cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt })
        for (let i = 0; i < 40; i++) { await sleep(16); await q.cdp('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt }) }
        const on = await q.waitFor('__ferro.on() && __ferro.field() > .3', 4000)
        await q.cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        const off = await q.waitFor('!__ferro.on()', 4000)
        return [on, off] as const
      }) : [false, false] as const
      check('mat-ferro: a held finger switches the magnet on and the field rises; letting go switches it off', held[0] && held[1], `on ${held[0]}, off after the lift ${held[1]}`)
    }
    check('workshop touch: no console errors', q.logs.length === 0, q.logs.slice(0, 3).join(' | '))
    await q.close(); page = null
  }
  await workshop()
} catch (e) {
  if (!(e instanceof Stall)) throw e
  check('every step answers in time', false, e.message)
} finally {
  if (page) await page.close()
  server.stop()
}
console.log(failures ? `workshop-browser: ${failures} check(s) failed` : 'workshop-browser: all checks passed')
process.exit(failures ? 1 : 0)
