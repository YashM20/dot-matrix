/**
 * DEPARTURES' LIFT on its own page under reduced motion, in headless Chrome (#534, the #545 review). The card is a
 * still until the visitor calls the car; a call runs the host's clock (`WidgetPreset.playing`, #495):
 *  - the page's digit keys (`WidgetPreset.keys`, held keys that reach the card as data) start it, not only a press on
 *    the card itself, and also when the main thread is busy for 400 ms right after the key (a slow device, #892);
 *  - Enter on the focused doors button opens the doors, so the clock runs again;
 *  - Enter on the page's own links still works (the card's keys leave Enter alone): the back link opens the board.
 * A frame is read as a hash of the card's canvas. PNGs in `.snapshots/lift/`.
 *
 *   npx vite build && npx vite preview --port 4173 & npx tsx scripts/lift-browser.ts http://localhost:4173/
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, sleep } from './lib/cdp'
import { checker } from './lib/check'

if (!findChrome()) { console.log('no Chrome found (set $CHROME)'); process.exit(0) }
const base = process.argv[2] ?? 'http://localhost:4173/'
const OUT = join(import.meta.dirname, '../.snapshots/lift')
mkdirSync(OUT, { recursive: true })
const { assert, done } = checker('lift browser')
const p = await launch(1280, 900)

const CARD = JSON.stringify('[data-card-id="lift"]')
/** A hash of what the card's canvas shows now. */
const hash = () => p.js<number>(`(() => { const c = document.querySelector(${CARD} + ' canvas'); if (!c) return 0; const d = c.toDataURL(); let h = 0; for (let i = 0; i < d.length; i += 3) h = (h * 31 + d.charCodeAt(i)) | 0; return h })()`)
/** Distinct frames the card shows over `n` reads `gap` ms apart. */
async function frames(n = 5, gap = 300): Promise<number> {
  const seen = new Set<number>()
  for (let i = 0; i < n; i++) { seen.add(await hash()); await sleep(gap) }
  return seen.size
}
/** What the card holds when a check fails: each canvas (class, size, shown or not) and its hash over `n` reads, so a
 *  frozen read can be told from a car that didn't move (#885: the screenshot showed the car moving on a 1-frame run). */
async function canvases(n = 4, gap = 250): Promise<string> {
  const read = () => p.js<string[]>(`[...document.querySelectorAll(${CARD} + ' canvas')].map(c => { let h = 0; try { const d = c.toDataURL(); for (let i = 0; i < d.length; i += 3) h = (h * 31 + d.charCodeAt(i)) | 0 } catch (e) { h = -1 } const s = getComputedStyle(c); return (c.className || 'canvas') + ' ' + c.width + 'x' + c.height + ' ' + s.visibility + '/' + s.display + ' #' + h })`)
  const rows: string[][] = []
  for (let i = 0; i < n; i++) { rows.push(await read()); await sleep(gap) }
  return rows[0].map((_, k) => `${rows[0][k].replace(/ #-?\d+$/, '')}: ${new Set(rows.map(r => r[k]?.split(' #')[1])).size} distinct`).join('; ')
}
/** Enter as a keyboard sends it (with its text, so a focused button or link is activated). */
async function enter() {
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: String.fromCharCode(13) })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await sleep(120)
}
/** Wait (up to `ms`) until the card holds a still again: 3 s unchanged, longer than a stop's dwell (1.3 s, the doors
 *  open and nothing moving), so a car standing at a stop mid-run is not taken for the end of the run. */
async function still(ms = 45000): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end;) if ((await frames(7, 500)) === 1) return true
  return false
}

try {
  await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await p.cdp('Page.navigate', { url: new URL('widget/lift/', base.replace(/\/?$/, '/')).href })
  const found = await p.waitFor(`!!document.querySelector(${CARD} + ' canvas') && !!document.querySelector(${CARD} + ' [data-dot-focus="doors"]')`, 60000)
  assert('the LIFT page shows the card with its controls', found)
  if (!found) throw new Error('no lift card')
  assert('reduced motion is on in the page', await p.js<boolean>(`matchMedia('(prefers-reduced-motion: reduce)').matches`))
  await sleep(1500)
  assert('LIFT holds a still before any input', (await frames(4)) === 1)

  // a page key: 9 calls the car to the top floor, and the call runs the clock
  await p.js(`(document.activeElement?.blur?.(), 1)`)
  const focused = await p.js<string>(`(e => e ? e.tagName + (e.className ? '.' + String(e.className).split(' ')[0] : '') + (e.dataset?.dotFocus ? '[' + e.dataset.dotFocus + ']' : '') : 'none')(document.activeElement)`)
  await p.key('9', 'Digit9', 57)
  await sleep(300)
  const keyed = await frames(6, 250)
  await p.shot(join(OUT, 'digit-call.png'))
  assert('a digit key on the page runs the clock under reduced motion (the car steps to your floor)', keyed >= 2, `${keyed} distinct frames in 1.5 s${keyed < 2 ? `; focus was ${focused}; then ${await canvases()}` : ''}`)
  assert('after the call, LIFT is a still again', await still())

  // #892: the same on a slow device. Right as the key goes down, other work takes the main thread for 400 ms (a task
  // queued ahead of the card's next render), so the still the key re-samples lands well past the 250 ms a press used
  // to have to start a game; the press itself must start it
  await p.js(`(() => {
    if (!window.__busyKey) {
      window.__busyKey = 1
      const ch = new MessageChannel()
      ch.port1.onmessage = () => { const t = performance.now(); while (performance.now() - t < 400); window.__busyRan = 1 }
      addEventListener('keydown', () => { if (window.__busyOnce) { window.__busyOnce = 0; ch.port2.postMessage(0) } }, { capture: true })
    }
    window.__busyOnce = 1; window.__busyRan = 0; return 1 })()`)
  await p.key('0', 'Digit0', 48)
  await sleep(800)
  const slow = await frames(6, 250), busy = await p.js<number>('window.__busyRan')
  await p.shot(join(OUT, 'digit-call-slow.png'))
  assert('#892: a digit key runs the clock under reduced motion when the main thread is busy right after it (a slow device)', slow >= 2 && busy === 1, `${slow} distinct frames in 1.5 s${busy ? '' : '; the busy task never ran'}`)
  assert('after that call, LIFT is a still again', await still())

  // Enter on the focused doors button opens the doors
  await p.js(`(document.querySelector(${CARD} + ' [data-dot-focus="doors"]').focus(), 1)`)
  await enter()
  await sleep(200)
  const doors = await frames(6, 250)
  await p.shot(join(OUT, 'doors-enter.png'))
  assert('Enter on the focused doors button opens the doors (the clock runs)', doors >= 2, `${doors} distinct frames in 1.5 s`)
  assert('after the doors, LIFT is a still again', await still())

  // Enter on the page's back link still follows it
  await p.js(`(document.querySelector('.wp-top a[href="/departures/"]').focus(), 1)`)
  await enter()
  const left = await p.waitFor(`location.pathname === '/departures/'`, 10000)
  assert('Enter on the back link opens the board (the card\'s keys leave Enter to the page)', left, await p.js<string>('location.pathname'))
  assert('no console errors or exceptions', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
} finally { await p.close() }
done('All lift browser checks passed')
