/**
 * The site's menu buttons never paint their menu anywhere but under (or above) the button (#598, #605), on a CPU
 * throttled 6×: the widget page's MORE, a card row's MORE (CardRow.tsx) and the header's DISPLAY ▾ (SkinSwitcher.tsx),
 * which share src/hooks/useMenuButton.ts. A recorder reads the menu on every frame from the press on; the first frame
 * it shows must have it placed (the hook keeps it unseen until src/hooks/menuWiring.ts has placed it), and so must
 * the page a second later. It reads each frame after that frame has rendered: a rAF callback runs before the frame's
 * style, layout and ResizeObserver callbacks, so what it reads can be a state that never paints; the message it posts
 * is handled as the next task, after the frame (#598).
 *  - `cold`: the button pressed by script on a fresh page (no pointer over it and no focus, so nothing warmed the
 *    placement module), with every script request held 1.2 s: the menu waits unseen with focus already on an item
 *    (so Escape works before it shows), and Enter on that item runs nothing while it waits (#605); then it shows
 *    placed. DISPLAY then takes Enter once shown (its focused item is the current skin, so the pick only closes it).
 *  - `warm`: the pointer rests on the button first, which loads the module (DISPLAY's resting pointer also opens it by
 *    hover intent: the probe waits for that menu to be placed, so the module has run, and closes it with Escape),
 *    then a real mouse click: the menu shows placed on the very first frame it exists, so a fast load waits for
 *    nothing. A mouse press sinks the widget MORE's pill and DISPLAY's button (touch.css): a pill still easing back
 *    would scale the menu and move its containing block, and a button still easing back would be measured small, so
 *    the menu would land a couple of pixels off its right edge for good.
 *
 *   pnpm exec tsx scripts/site/menu-flash.ts <base URL>
 * Needs the built site behind <base URL> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'

const base = (process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const { assert, done } = checker('menu-flash')
const THROTTLE = 6, HOLD_MS = 1200
/** The placement module's chunk (vite names it after the file). */
const WIRING = /menuWiring/
/** Placement's gap between the button and the menu (menuWiring.ts), and the rounding a transform allows. */
const GAP = 4, EPS = 1.5

/**
 * A menu button: its page, what says the page is ready, the button and its menu. All three are placed by
 * menuWiring.place(): right edges lined up, under the button (above it without room). `hover`: a resting pointer opens
 * it (DISPLAY), and its focused item on open is the current skin, so Enter there only closes it.
 */
interface Target { name: string; page: string; ready: string; btn: string; menu: string; hover?: boolean }
const TARGETS: Target[] = [
  { name: 'widget MORE', page: 'widget/timer/', ready: `!!document.querySelector('.wp-stage canvas, .wp-stage svg')`, btn: '.wp-more-btn', menu: '.wp-more' },
  { name: 'card MORE', page: '', ready: `!!document.querySelector('.dot-card-row')`, btn: '.dot-card-row-more', menu: '.dot-card-menu' },
  { name: 'DISPLAY', page: '', ready: 'true', btn: '.skin-switch > .skin-menu-btn', menu: '.skin-menu', hover: true },
]
const q = (s: string) => JSON.stringify(s)

interface Frame { t: number; shown: boolean; top: number; right: number; bottom: number; left: number; bRight: number; bTop: number; bBottom: number; parent: string }
/** Starts the per-frame recorder in the page (`__menuFrames`), until the menu has shown on 3 frames or 15 s pass;
 * `__menuNow()` reads the menu once. Each frame is read after it renders: rAF, then a posted message (see the header). */
const RECORD = (t: Target) => `(() => {
  const btn = document.querySelector(${q(t.btn)}), rec = window.__menuFrames = [], t0 = performance.now()
  const read = window.__menuNow = () => {
    const m = document.querySelector(${q(t.menu)})
    if (!m) return null
    const s = getComputedStyle(m), r = m.getBoundingClientRect(), b = btn.getBoundingClientRect()
    return { t: Math.round(performance.now() - t0), shown: s.visibility !== 'hidden' && s.display !== 'none' && s.opacity !== '0' && r.width > 0 && r.height > 0,
      top: r.top, right: r.right, bottom: r.bottom, left: r.left, bRight: b.right, bTop: b.top, bBottom: b.bottom, parent: getComputedStyle(m.parentElement).transform }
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
const at = (f: Frame | null | undefined) => f ? `menu (${Math.round(f.left)}, ${Math.round(f.top)})-(${Math.round(f.right)}, ${Math.round(f.bottom)}), button right ${Math.round(f.bRight)} bottom ${Math.round(f.bBottom)}, parent transform ${f.parent}, at ${f.t} ms` : 'never shown'
/** A second after the first frames: still placed, once any press or pill transition is over. */
async function later(p: Page, name: string) {
  await sleep(1000)
  const f = await p.js<Frame | null>('window.__menuNow()')
  assert(`${name}: a second later the menu is still under its button`, !!f && f.shown && placed(f), at(f))
}
/** Enter as a keyboard sends it: the char event is what activates a focused button. */
async function enter(p: Page) {
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
}
/** Focus is on one of the menu's items. */
const onItem = (t: Target) => `!!document.activeElement?.matches(${q(`${t.menu} [role^=menuitem]`)})`

async function open(p: Page, t: Target) {
  await p.cdp('Page.navigate', { url: base + t.page })
  await sleep(300)
  const ok = await p.waitFor(`!!document.querySelector(${q(t.btn)}) && (${t.ready})`, 30000)
  await p.js('document.fonts.ready.then(() => 1)')
  // a card row can sit below the fold: bring it to the middle, then let lazy cards settle
  await p.js(`(document.querySelector(${q(t.btn)})?.scrollIntoView({ block: 'center' }), 1)`)
  await sleep(500)
  return ok
}
/** Waits for the recorder to finish (3 shown frames or its 15 s). */
const settle = (p: Page) => p.waitFor(`(() => { const r = window.__menuFrames; return r.filter(f => f.shown).length >= 3 })()`, 20000)

async function cold(p: Page, t: Target) {
  const n = `${t.name} cold`
  assert(`${n}: the page is ready`, await open(p, t))
  const held: string[] = []
  let holding = true
  p.on('Fetch.requestPaused', e => {
    if (holding) held.push(String(e.request.url).replace(/^.*\//, ''))
    setTimeout(() => { p.cdp('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {}) }, holding ? HOLD_MS : 0)
  })
  await p.cdp('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Script', requestStage: 'Request' }] })
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  try {
    // whether the menu was still unseen when Enter reached it, read in the page at the key itself
    await p.js(`(document.addEventListener('keydown', e => { if (e.key === 'Enter') { const m = document.querySelector(${q(t.menu)}); window.__heldAtEnter = !!m && getComputedStyle(m).opacity === '0' } }, true), 1)`)
    await p.js(RECORD(t))
    await p.js(`(document.querySelector(${q(t.btn)}).click(), 1)`)
    // #605: while it waits unseen, Enter on the focused item must run nothing (every item's action closes the menu)
    if (await p.waitFor(`${onItem(t)} && getComputedStyle(document.querySelector(${q(t.menu)})).opacity === '0'`, 1000)) {
      await enter(p)
      await sleep(150)
      const after = await p.js<{ held: boolean; open: boolean; focus: boolean }>(`({ held: window.__heldAtEnter === true, open: !!document.querySelector(${q(t.menu)}), focus: ${onItem(t)} })`)
      if (after.held) assert(`${n}: Enter on an item of the unseen menu runs nothing (it stays open with focus in it)`, after.open && after.focus, JSON.stringify(after))
      else console.log(`  ${n}: the menu showed before Enter reached it: the held-Enter check was skipped`)
    } else console.log(`  ${n}: the menu never waited unseen with focus in it: the held-Enter check was skipped`)
    await settle(p)
    const fs = await frames(p), first = fs.find(f => f.shown), hidden = fs.filter(f => !f.shown).length
    console.log(`  ${n}: held ${held.length ? held.join(', ') : 'no script'}; ${hidden} hidden frame(s) before it showed`)
    assert(`${n}: the button opens its menu on a throttled CPU`, !!first, `${fs.length} frame(s) recorded`)
    assert(`${n}: the first frame that shows the menu has it under its button, never at its resting place`, !!first && placed(first), at(first))
    // the press reached the menu before the module did: it waited hidden (when the module was already fetched, as a
    // preload would, there is nothing to wait for)
    if (held.some(u => WIRING.test(u))) assert(`${n}: with the placement module held back, the menu waited hidden`, hidden > 0, `${hidden} hidden frame(s), held ${held.join(', ')}`)
    assert(`${n}: the menu has focus on an item`, await p.waitFor(onItem(t), 5000))
    await later(p, n)
    // once shown, Enter picks again: DISPLAY's focused item is the current skin, so the pick only closes the menu
    if (t.hover) {
      await enter(p)
      assert(`${n}: once shown, Enter on an item picks it (the menu closes)`, await p.waitFor(`!document.querySelector(${q(t.menu)})`, 3000))
    }
  } finally {
    holding = false
    await p.cdp('Fetch.disable').catch(() => {})
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
}

async function warm(p: Page, t: Target) {
  const n = `${t.name} warm`
  assert(`${n}: the page is ready`, await open(p, t))
  const r = await p.js<{ x: number; y: number }>(`(() => { const r = document.querySelector(${q(t.btn)}).getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: THROTTLE })
  try {
    // pointing at the button loads the placement module
    await p.mouse('mouseMoved', r.x, r.y, 0)
    if (t.hover) {
      // the resting pointer also opens it: once that menu shows placed the module has run. Escape closes it, and the
      // pointer stays put, so nothing opens it again before the click (a script focus warmed nothing: a page without
      // focus fires no focus event, so the first warm run met an unloaded module). Shown is the menu's real state:
      // the commit that shows it also wires its Escape (useMenuButton's layout effect), so the key can't land between
      // the two (#642: it once came before the listener and the menu stayed open)
      const ran = await p.waitFor(`${menuShown(t.menu)} && /^translate/.test(document.querySelector(${q(t.menu)})?.style.transform ?? '')`, 10000)
      assert(`${n}: the resting pointer opens the menu placed (the module has run)`, ran)
      await p.key('Escape', 'Escape', 27)
      assert(`${n}: Escape closes the hover-opened menu`, await p.waitFor(`!document.querySelector(${q(t.menu)})`, 3000))
    } else {
      // wait until the lazy placement module has finished evaluating and populated useMenuButton's cache:
      // resource timing fires when the fetch completes, before evaluation finishes on a 6x throttled CPU (#700)
      const ran = await p.waitFor('window.__menuWiringReady === true', 8000)
      assert(`${n}: pointing at the button loads the placement module`, ran)
    }
    await p.js(RECORD(t))
    await p.mouse('mousePressed', r.x, r.y); await p.mouse('mouseReleased', r.x, r.y)
    await settle(p)
    const fs = await frames(p), first = fs[0]
    assert(`${n}: the menu shows on the first frame it exists (a warmed menu waits for nothing)`, !!first && first.shown, first ? `${fs.filter(f => !f.shown).length} hidden frame(s)` : 'never opened')
    assert(`${n}: and that frame has it under its button`, !!first && first.shown && placed(first), at(first))
    await later(p, n)
  } finally {
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }
}

if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
for (const t of TARGETS) for (const run of [cold, warm]) {
  const p = await launch(1280, 800, { mouse: true })
  try { await run(p, t) } finally { await p.close() }
}
done('menu-flash: every menu button places its menu on the first frame it shows')
