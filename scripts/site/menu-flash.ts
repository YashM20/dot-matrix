/**
 * The widget page's MORE menu is never painted anywhere but under (or above) its button (#598), on a CPU throttled
 * 6×. A recorder reads the menu on every frame from the press on; the first frame it shows must have it placed
 * (src/hooks/useMenuButton.ts keeps it hidden until src/hooks/menuWiring.ts has placed it), and so must the page a
 * second later. It reads each frame after that frame has rendered: a rAF callback runs before the frame's style,
 * layout and ResizeObserver callbacks, so what it reads can be a state that never paints; the message it posts is
 * handled as the next task, after the frame (#598).
 *  - `cold`: MORE pressed by script on a fresh page (no pointer over it and no focus, so nothing warmed the
 *    placement module), with every script request held 1.2 s: the menu waits unseen with focus already on its first
 *    item (so Escape works before it shows), then shows placed.
 *  - `warm`: the pointer rests on MORE first (which loads the module), then a real mouse click: the menu shows placed
 *    on the very first frame it exists, so a fast load waits for nothing. A mouse press sinks MORE's pill (touch.css),
 *    which holds the menu: a pill still easing back would scale the menu and move its containing block.
 *
 *   pnpm exec tsx scripts/site/menu-flash.ts <base URL>
 * Needs the built site behind <base URL> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'

const base = (process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const { assert, done } = checker('menu-flash')
const PAGE = 'widget/timer/'
const READY = `!!document.querySelector('.wp-stage canvas, .wp-stage svg') && !!document.querySelector('.wp-more-btn')`
const THROTTLE = 6, HOLD_MS = 1200
/** The placement module's chunk (vite names it after the file). */
const WIRING = /menuWiring/
/** Placement's gap between the button and the menu (menuWiring.ts), and the rounding a transform allows. */
const GAP = 4, EPS = 1.5

interface Frame { t: number; shown: boolean; top: number; right: number; bottom: number; left: number; bRight: number; bTop: number; bBottom: number; pill: string }
/** Starts the per-frame recorder in the page (`__menuFrames`), until the menu has shown on 3 frames or 15 s pass;
 * `__menuNow()` reads the menu once. Each frame is read after it renders: rAF, then a posted message (see the header). */
const RECORD = `(() => {
  const btn = document.querySelector('.wp-more-btn'), rec = window.__menuFrames = [], t0 = performance.now()
  const read = window.__menuNow = () => {
    const m = document.querySelector('.wp-more')
    if (!m) return null
    const s = getComputedStyle(m), r = m.getBoundingClientRect(), b = btn.getBoundingClientRect()
    return { t: Math.round(performance.now() - t0), shown: s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' && r.width > 0 && r.height > 0,
      top: r.top, right: r.right, bottom: r.bottom, left: r.left, bRight: b.right, bTop: b.top, bBottom: b.bottom, pill: getComputedStyle(m.parentElement).transform }
  }
  const after = new MessageChannel()
  after.port1.onmessage = () => {
    const f = read()
    if (f) rec.push(f)
    if (rec.filter(f => f.shown).length < 3 && performance.now() - t0 < 15000) requestAnimationFrame(tick)
  }
  const tick = () => after.port2.postMessage(0)
  requestAnimationFrame(tick)
  return 1
})()`
const frames = (p: Page) => p.js<Frame[]>('window.__menuFrames')
/** Under the button with the right edges lined up, or above it. */
const placed = (f: Frame) => Math.abs(f.right - f.bRight) <= EPS && (Math.abs(f.top - (f.bBottom + GAP)) <= EPS || Math.abs(f.bottom - (f.bTop - GAP)) <= EPS)
const at = (f: Frame | null | undefined) => f ? `menu (${Math.round(f.left)}, ${Math.round(f.top)})-(${Math.round(f.right)}, ${Math.round(f.bottom)}), button right ${Math.round(f.bRight)} bottom ${Math.round(f.bBottom)}, pill transform ${f.pill}, at ${f.t} ms` : 'never shown'
/** A second after the first frames: still placed, once any press or pill transition is over. */
async function later(p: Page, name: string) {
  await sleep(1000)
  const f = await p.js<Frame | null>('window.__menuNow()')
  assert(`${name}: a second later the menu is still under its button`, !!f && f.shown && placed(f), at(f))
}

async function open(p: Page) {
  await p.cdp('Page.navigate', { url: base + PAGE })
  await sleep(300)
  const ok = await p.waitFor(READY, 30000)
  await p.js('document.fonts.ready.then(() => 1)')
  await sleep(500)
  return ok
}
/** Waits for the recorder to finish (3 shown frames or its 15 s). */
const settle = (p: Page) => p.waitFor(`(() => { const r = window.__menuFrames; return r.filter(f => f.shown).length >= 3 })()`, 20000)

async function cold(p: Page) {
  assert('cold: the widget page is ready', await open(p))
  const held: string[] = []
  let holding = true
  p.on('Fetch.requestPaused', e => {
    if (holding) held.push(String(e.request.url).replace(/^.*\//, ''))
    setTimeout(() => { p.cdp('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}) }, holding ? HOLD_MS : 0)
  })
  await p.cdp('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Script', requestStage: 'Request' }] })
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  try {
    await p.js(RECORD)
    await p.js(`(document.querySelector('.wp-more-btn').click(), 1)`)
    await settle(p)
    const fs = await frames(p), first = fs.find(f => f.shown), hidden = fs.filter(f => !f.shown).length
    console.log(`  cold: held ${held.length ? held.join(', ') : 'no script'}; ${hidden} hidden frame(s) before it showed`)
    assert('cold: MORE opens its menu on a throttled CPU', !!first, `${fs.length} frame(s) recorded`)
    assert('cold: the first frame that shows the menu has it under its button, never at its resting place', !!first && placed(first), at(first))
    // the press reached the menu before the module did: it waited hidden (when the module was already fetched, as a
    // preload would, there is nothing to wait for)
    if (held.some(u => WIRING.test(u))) assert('cold: with the placement module held back, the menu waited hidden', hidden > 0, `${hidden} hidden frame(s), held ${held.join(', ')}`)
    assert('cold: the menu has focus on its first item', await p.waitFor(`!!document.activeElement && document.activeElement === document.querySelector('.wp-more [role=menuitem]')`, 5000))
    await later(p, 'cold')
  } finally {
    holding = false
    await p.cdp('Fetch.disable').catch(() => {})
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
}

async function warm(p: Page) {
  assert('warm: the widget page is ready', await open(p))
  const r = await p.js<{ x: number; y: number }>(`(() => { const r = document.querySelector('.wp-more-btn').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  try {
    // pointing at MORE loads the placement module: wait for its chunk, then a little for it to run on the slow CPU
    await p.mouse('mouseMoved', r.x, r.y, 0)
    const got = await p.waitFor(`performance.getEntriesByType('resource').some(e => ${WIRING}.test(e.name))`, 8000)
    if (!got) console.log('  warm: no menuWiring chunk seen in resource timing (renamed or preloaded?): waiting 2 s')
    await sleep(got ? 600 : 2000)
    await p.js(RECORD)
    await p.mouse('mousePressed', r.x, r.y); await p.mouse('mouseReleased', r.x, r.y)
    await settle(p)
    const fs = await frames(p), first = fs[0]
    assert('warm: the menu shows on the first frame it exists (a warmed menu waits for nothing)', !!first && first.shown, first ? `${fs.filter(f => !f.shown).length} hidden frame(s)` : 'never opened')
    assert('warm: and that frame has it under its button', !!first && first.shown && placed(first), at(first))
    await later(p, 'warm')
  } finally {
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
}

if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
for (const run of [cold, warm]) {
  const p = await launch(1280, 800, { mouse: true })
  try { await run(p) } finally { await p.close() }
}
done('menu-flash: MORE is placed on the first frame it shows')
