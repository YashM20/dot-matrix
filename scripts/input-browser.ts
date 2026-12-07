/**
 * Card input edge cases in headless Chrome (docs/STATE-MACHINES.md B4), on the components board's first range control:
 *  - a plain mouse drag moves it, and a mouse moving with no button down afterwards does not;
 *  - B4-1: the window loses focus mid drag (another tab comes to the front) and the button comes up outside the page,
 *    so the page never sees the release. When the mouse comes back with no button down, the control must not follow it;
 *  - #524: a held Space on a card button (PILL's ACTION) keeps it down until the key comes up, then lets go at once (no
 *    click follows the key), and a tap then a hold inside the tap's 140 ms stays down.
 * PNGs in `.snapshots/input/`.
 *
 *   npx vite build && npx vite preview --port 4173 & npx tsx scripts/input-browser.ts http://localhost:4173/
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, sleep } from './lib/cdp'
import { checker } from './lib/check'

if (!findChrome()) { console.log('no Chrome found (set $CHROME)'); process.exit(0) }
const base = process.argv[2] ?? 'http://localhost:4173/'
const OUT = join(import.meta.dirname, '../.snapshots/input')
mkdirSync(OUT, { recursive: true })
const { assert, done } = checker('input browser')
const p = await launch(1280, 900)

try {
  await p.cdp('Page.navigate', { url: new URL('components/', base.replace(/\/?$/, '/')).href })
  const found = await p.waitFor(`!!document.querySelector('.dot-card input[type=range][data-dot-focus]')`, 60000)
  assert('the components board shows a card with a range control', found)
  if (!found) throw new Error('no range control')
  await p.js(`document.querySelector('.dot-card input[type=range][data-dot-focus]').closest('.dot-card').scrollIntoView({ block: 'center' }), 1`)
  await sleep(800)
  const box = await p.js<{ x: number; y: number; w: number; h: number; key: string }>(`(() => {
    const e = document.querySelector('.dot-card input[type=range][data-dot-focus]'), r = e.getBoundingClientRect()
    window.__ctl = e; return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, key: e.getAttribute('aria-label') } })()`)
  const value = () => p.js<number>(`+window.__ctl.getAttribute('aria-valuenow')`)
  /** A mouse move with no button down: what Chrome sees when the button came up somewhere else. */
  const hover = (x: number, y: number) => p.cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 })
  // drag along the control's long axis (a knob: up), far enough to cross many steps
  const wide = box.w >= box.h * 1.5, d = Math.max(40, (wide ? box.w : box.h) * .4)
  const path = (k: number) => (wide ? [box.x + d * k, box.y] : [box.x, box.y - d * k]) as [number, number]
  const press = async () => { await hover(box.x, box.y); await p.mouse('mousePressed', box.x, box.y) }

  // a plain drag, then a hover: the control follows only while the button is down
  const v0 = await value()
  await press()
  for (let k = 1; k <= 8; k++) { await p.mouse('mouseMoved', ...path(k / 8)); await sleep(30) }
  await p.mouse('mouseReleased', ...path(1)); await sleep(200)
  const v1 = await value()
  for (let k = 1; k <= 8; k++) { await hover(...path(1 - k / 8)); await sleep(30) }
  await sleep(200)
  const v2 = await value()
  assert('a mouse drag on a card control moves it', v1 !== v0, `${box.key} (${wide ? 'across' : 'up'} ${Math.round(d)} px): ${v0} → ${v1}`)
  assert('after the release, a mouse moving with no button down leaves it alone', v2 === v1, `${v1} → ${v2}`)

  // B4-1: press and drag the other way, the window loses focus, the button comes up elsewhere (the page never sees the
  // release), the mouse comes back with no button down and moves back across the control
  await press()
  for (let k = 1; k <= 8; k++) { await p.mouse('mouseMoved', ...path(-k / 8)); await sleep(30) }
  await sleep(200)
  const v3 = await value()
  assert('B4-1 precondition: the second drag is live before the blur (the control moved)', v3 !== v1, `${v1} → ${v3}`)
  let blurred = 'none'
  try {
    const { result } = await p.cdp('Target.createTarget', { url: 'about:blank' })
    await p.cdp('Target.activateTarget', { targetId: result.targetId }); await sleep(300)
    blurred = `another tab in front, page focus ${await p.js('document.hasFocus()')}`
    await p.cdp('Page.bringToFront'); await sleep(300)
    await p.cdp('Target.closeTarget', { targetId: result.targetId })
  } catch (e) { blurred = `no second tab (${(e as Error).message}); window blur event only`; await p.js(`window.dispatchEvent(new Event('blur')), 1`) }
  for (let k = 1; k <= 8; k++) { await hover(...path(-1 + 2 * k / 8)); await sleep(30) }
  await sleep(250)
  const v4 = await value()
  await p.shot(join(OUT, 'after-blur.png'))
  assert('B4-1: a drag whose release happened outside the page (window blurred mid drag) lets go: the control does not follow a mouse with no button down',
    v4 === v3, `${blurred}; ${v3} → ${v4}`)
  await p.mouse('mouseReleased', ...path(0)) // tidy up either way

  // #524: a held Space on a card button keeps it down until the key comes up, as a held pointer does (LOCK-ON's hold to
  // lock). PILL's ACTION drops while pressed; read as a hash of what the card draws, under reduced motion
  await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  const pill = `document.querySelector('[data-card-id="ui-pill"]')`
  const hasPill = await p.js<boolean>(`!!${pill}?.querySelector('button[data-dot-focus="action"]')`)
  assert('the components board shows PILL with its ACTION button', hasPill)
  if (hasPill) {
    // focus with no ring (its dashes follow the frame time), so only the press changes the drawing; the hash drops the
    // SVG renderer's per-render id prefix (`d<n>-`)
    await p.js(`${pill}.scrollIntoView({ block: 'center' }), ${pill}.querySelector('button[data-dot-focus="action"]').focus({ focusVisible: false }), 1`)
    const space = (type: 'keyDown' | 'keyUp', autoRepeat = false) => p.cdp('Input.dispatchKeyEvent', { type, key: ' ', code: 'Space', windowsVirtualKeyCode: 32, autoRepeat })
    const drawn = () => p.js<number>(`(() => { const s = ${pill}.querySelector('.dot-svg'), c = ${pill}.querySelector('canvas'), d = s ? s.innerHTML.replace(/(id="|#)d[0-9a-z]+-/g, '$1') : c ? c.toDataURL() : ''; let h = 0; for (let i = 0; i < d.length; i += 3) h = (h * 31 + d.charCodeAt(i)) | 0; return h })()`)
    /** ms until the drawing passes `want` (polled), or Infinity after `ms`. */
    const until = async (want: (h: number) => boolean, ms = 1500) => {
      const t = Date.now()
      while (Date.now() - t < ms) { if (want(await drawn())) return Date.now() - t; await sleep(5) }
      return Infinity
    }
    // a click on the button counts here: Space and Enter must not click it as well (that would press it again)
    await p.js(`(window.__clicks = 0, ${pill}.querySelector('button[data-dot-focus="action"]').addEventListener('click', () => window.__clicks++), 1)`)
    await sleep(500)
    const idle = await drawn()
    await space('keyDown')
    const tDown = await until(h => h !== idle)
    await sleep(700)
    const down = await drawn()
    await space('keyDown', true); await sleep(600) // the key's auto-repeat changes nothing
    const still = await drawn()
    await p.shot(join(OUT, 'held-key-down.png'))
    await space('keyUp')
    // read inside the 140 ms a tap stays down: a stray click after the key would hold the drop that long again
    const tUp = await until(h => h === idle)
    await sleep(600)
    const after = await drawn(), clicks = await p.js<number>('window.__clicks')
    await p.shot(join(OUT, 'held-key-up.png'))
    assert('#524: a held Space presses a card button (PILL drops)', down !== idle && tDown < Infinity, `shown after ${tDown} ms`)
    assert('#524: the button stays down while Space is held (1.3 s, through an auto-repeat)', still === down)
    assert('#524: the button comes up as soon as Space comes up (inside a tap\'s 140 ms) and stays up; no click follows the key',
      tUp <= tDown + 100 && after === idle && clicks === 0, `up after ${tUp} ms (the press showed after ${tDown} ms), ${clicks} click(s)`)

    // a tap, then the key goes down again inside the tap's 140 ms and stays: the tap's release must not let go of the hold
    await space('keyDown'); await sleep(40); await space('keyUp'); await sleep(40); await space('keyDown')
    await sleep(600)
    const rehold = await drawn()
    await space('keyUp')
    const tUp2 = await until(h => h === idle)
    assert('#524: Space tapped, then held again inside the tap\'s 140 ms, stays down', rehold === down, `drawing ${rehold === idle ? 'up' : rehold === down ? 'down' : 'other'} 600 ms into the hold`)
    assert('#524: ...and comes up when that hold ends', tUp2 < Infinity, `up after ${tUp2} ms`)
  }
  assert('no console errors or exceptions', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
} finally { await p.close() }
done('All input browser checks passed')
