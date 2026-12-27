/**
 * Card input edge cases in headless Chrome (docs/STATE-MACHINES.md B4), on the components board's first range control:
 *  - a plain mouse drag moves it, and a mouse moving with no button down afterwards does not;
 *  - B4-1: the window loses focus mid drag (another tab comes to the front) and the button comes up outside the page,
 *    so the page never sees the release. When the mouse comes back with no button down, the control must not follow it;
 *  - #524: a held Space on a card button (PILL's ACTION) keeps it down until the key comes up, then lets go at once (no
 *    click follows the key), and a tap then a hold inside the tap's 140 ms stays down;
 *  - #684: dragging the car dashboard gauges (SPEED, RANGE, and POWER driven by SPEED) with fractional touchpad-like
 *    steps moves the value and drawn red indicator only forward and holds still when the pointer stops;
 *  - #892: quick presses on the CALCULATOR's page (see `quickPresses`).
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

  // #684: car dashboard gauges (SPEED, RANGE, and POWER following SPEED) under fractional touchpad-like drags
  await p.cdp('Page.navigate', { url: new URL('dash/', base.replace(/\/?$/, '/')).href })
  const hasDash = await p.waitFor(`!!document.querySelector('[data-card-id="dash-speed"] canvas') && !!document.querySelector('[data-card-id="dash-power"] canvas') && !!document.querySelector('[data-card-id="dash-range"] canvas')`, 60000)
  assert('#684: the dash board shows SPEED, POWER and RANGE canvases', hasDash)
  if (hasDash) {
    await p.js(`document.querySelector('[data-card-id="dash-speed"]').scrollIntoView({ block: 'center' }), 1`)
    // wait for the board's staggered entrance to finish so all three gauges have drawn their red indicators
    await sleep(1200)
    const TAU = Math.PI * 2
    const DIALS = {
      'dash-speed': { cx: 72, cy: 78, r: 52, start: (TAU * 5) / 8, sweep: (TAU * 3) / 4 },
      'dash-power': { cx: 72, cy: 80, r: 52, start: (TAU * 2) / 3, sweep: (TAU * 2) / 3 },
      'dash-range': { cx: 72, cy: 82, r: 54, start: TAU * .7, sweep: TAU * .6 },
    } as const
    type DialId = keyof typeof DIALS
    const rectOf = (id: DialId) => p.js<{ left: number; top: number; width: number; height: number }>(
      `(() => { const r = document.querySelector('[data-card-id="${id}"] .dot-a11y-root').getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height } })()`,
    )
    const valOf = (id: DialId) => p.js<number>(`+document.querySelector('[data-card-id="${id}"] input[type=range]').getAttribute('aria-valuenow')`)
    const drawnOf = (id: DialId) => p.js<number | null>(`(() => {
      const c = document.querySelector('[data-card-id="${id}"] canvas')
      if (!c || !c.width || !c.height) return null
      const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let sx = 0, sy = 0, n = 0
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4
        if (d[i + 3] > 128 && d[i] - Math.max(d[i + 1], d[i + 2]) > 50) {
          sx += ((x + .5) / c.width) * 144 - .5; sy += ((y + .5) / c.height) * 144 - .5; n++
        }
      }
      if (!n) return null
      const dial = ${JSON.stringify(DIALS)}[${JSON.stringify(id)}], T = Math.PI * 2
      const rel = (((Math.atan2(sx / n - dial.cx, -(sy / n - dial.cy)) - dial.start) % T) + T) % T
      return rel / dial.sweep
    })()`)
    const ptOn = (r: { left: number; top: number; width: number; height: number }, id: DialId, f: number, jx = 0, jy = 0): [number, number] => {
      const d = DIALS[id], a = d.start + f * d.sweep
      const x = d.cx + d.r * Math.sin(a), y = d.cy - d.r * Math.cos(a)
      return [r.left + ((x + .5) / 144) * r.width + jx, r.top + ((y + .5) / 144) * r.height + jy]
    }
    const raf2 = () => p.js('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))')
    const dragGauge = async (id: 'dash-speed' | 'dash-range', follow?: 'dash-power') => {
      const r = await rectOf(id)
      const [x0, y0] = ptOn(r, id, .18)
      await hover(x0, y0); await p.mouse('mousePressed', x0, y0); await raf2()
      // let a follower card's spring settle to the new press point before starting the forward drag
      if (follow) { await sleep(700); await raf2() }
      const vals: number[] = [await valOf(id)]
      const drawn: number[] = [], followed: number[] = []
      const d0 = await drawnOf(id); if (d0 !== null) drawn.push(d0)
      if (follow) { const f0 = await drawnOf(follow); if (f0 !== null) followed.push(f0) }
      const steps = 28
      for (let i = 1; i <= steps; i++) {
        const f = .18 + (.68 * i) / steps
        const jx = (i & 1 ? .35 : -.35), jy = (i & 1 ? -.35 : .35)
        await p.mouse('mouseMoved', ...ptOn(r, id, f, jx, jy)); await sleep(24); await raf2()
        vals.push(await valOf(id))
        const di = await drawnOf(id); if (di !== null) drawn.push(di)
        if (follow) { const fi = await drawnOf(follow); if (fi !== null) followed.push(fi) }
      }
      // Hold at the end with sub-pixel touchpad jitter: value and drawn end never flicker back and forth
      const [xe, ye] = ptOn(r, id, .86)
      await p.mouse('mouseMoved', xe, ye); await sleep(24); await raf2()
      const stopVals: number[] = [], stopDrawn: number[] = []
      for (let i = 0; i < 6; i++) {
        await p.mouse('mouseMoved', xe + (i & 1 ? .35 : -.35), ye + (i & 1 ? -.35 : .35)); await sleep(24); await raf2()
        stopVals.push(await valOf(id))
        const di = await drawnOf(id); if (di !== null) stopDrawn.push(di)
      }
      await p.mouse('mouseReleased', xe, ye); await sleep(120)
      const allVals = [...vals, ...stopVals], allDrawn = [...drawn, ...stopDrawn]
      let valBack = 0, drawnBack = 0, followBack = 0
      for (let i = 1; i < allVals.length; i++) if (allVals[i] < allVals[i - 1] - 1e-9) valBack++
      for (let i = 1; i < allDrawn.length; i++) if (allDrawn[i] < allDrawn[i - 1] - .008) drawnBack++
      for (let i = 1; i < followed.length; i++) if (followed[i] < followed[i - 1] - .008) followBack++
      const stopFlips = stopVals.slice(2).filter((v, i) => v !== stopVals[1 + i]).length
      const stopDrift = stopDrawn.length > 2 ? Math.max(...stopDrawn.slice(2).map(d => Math.abs(d - stopDrawn[1]))) : 0
      assert(`#684: ${id} fractional drag moves forward only and stays put when stopped`,
        valBack === 0 && drawnBack === 0 && stopFlips === 0 && stopDrift < .01 && vals[vals.length - 1] > .75 && drawn.length > 10,
        `valBack=${valBack}, drawnBack=${drawnBack}, stopFlips=${stopFlips}, stopDrift=${stopDrift.toFixed(4)}, end=${vals[vals.length - 1].toFixed(3)}`)
      if (follow) {
        assert(`#684: ${follow} follows ${id} drag forward without flickering backwards`,
          followBack === 0 && followed.length > 10 && followed[followed.length - 1] > followed[0] + .15,
          `followBack=${followBack}, ${followed[0]?.toFixed(3)} -> ${followed[followed.length - 1]?.toFixed(3)}`)
      }
    }
    await dragGauge('dash-speed')
    await dragGauge('dash-range')
    // Once handed over (drive = 0 settled), drag SPEED again and check POWER follows forward only
    await sleep(600)
    await dragGauge('dash-speed', 'dash-power')
    // Return to components/ for the #524 PILL check below
    await p.cdp('Page.navigate', { url: new URL('components/', base.replace(/\/?$/, '/')).href })
    await p.waitFor(`!!document.querySelector('[data-card-id="ui-pill"] button[data-dot-focus="action"]')`, 60000)
  }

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
  await quickPresses()
  assert('no console errors or exceptions', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
} finally { await p.close() }

/**
 * #892: a quick press is never lost, however slow the device. On the CALCULATOR's page each digit adds to the entry, and
 * the card's name says what its display shows (read under reduced motion, where the card draws its state as it stands):
 *  - digit keys on the page, each down and up in a few ms: with motion on, between two of the card's frames;
 *  - the same under reduced motion (a still re-sampled per key);
 *  - a mouse click whose down and up land in one frame (dispatched in one task): the button's release used to merge
 *    with its press before the press reached the card;
 *  - Space tapped on a focused key in a frame that runs 300 ms long: the tap's 140 ms ran out before the next frame.
 */
async function quickPresses() {
  const motion = (v: string) => p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: v }] })
  const card = `document.querySelector('[data-card-id="desk-calc"]')`
  await motion('no-preference')
  await p.cdp('Page.navigate', { url: new URL('widget/desk-calc/', base.replace(/\/?$/, '/')).href })
  const found = await p.waitFor(`!!${card}?.querySelector('canvas') && !!${card}.querySelector('[data-dot-focus="c5"]')`, 60000)
  assert('#892: the CALCULATOR page shows the card with its keys', found)
  if (!found) return
  await sleep(1500)
  const digit = (d: number) => p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: String(d), code: `Digit${d}`, windowsVirtualKeyCode: 48 + d })
    .then(() => p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: String(d), code: `Digit${d}`, windowsVirtualKeyCode: 48 + d }))
  const type = async (ds: number[]) => { for (const d of ds) { await digit(d); await sleep(150) } }
  const clear = async () => { await p.js(`(document.activeElement?.blur?.(), 1)`); await p.key('Backspace', 'Backspace', 8); await sleep(300) }
  const label = () => p.js<string>(`${card}.getAttribute('aria-label') || ''`)
  /** Does the card's name come to show `entry` (as the display groups it) within 3 s? */
  const shows = async (entry: string) => {
    const want = new RegExp(`(^|[^\\d,])${entry.replace(/,/g, '\\,')}([^\\d,]|$)`)
    for (const end = Date.now() + 3000; Date.now() < end; await sleep(100)) if (want.test(await label())) return true
    return false
  }
  // digit keys with motion on: the card is live, and each key is down for a few ms only
  await p.js(`(document.activeElement?.blur?.(), 1)`)
  await type([1, 2, 3])
  await motion('reduce')
  assert('#892: quick digit keys on the page all reach a live card (motion on)', await shows('123'), await label())
  // the same under reduced motion
  await clear(); await type([4, 5, 6])
  assert('#892: quick digit keys on the page all reach the card under reduced motion', await shows('456'), await label())
  // a mouse click with its down and up in one frame, on 7 then 8
  const click = (id: string) => p.js(`(() => {
    const r = ${card}.querySelector('[data-dot-focus="${id}"]').getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2
    const el = document.elementFromPoint(x, y), o = { bubbles: true, cancelable: true, composed: true, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y, button: 0 }
    el.dispatchEvent(new PointerEvent('pointerdown', { ...o, buttons: 1 })); el.dispatchEvent(new PointerEvent('pointerup', { ...o, buttons: 0 }))
    return el.tagName })()`)
  await clear(); await click('c7'); await sleep(200); await click('c8'); await sleep(200)
  assert('#892: a mouse click whose down and up land in one frame presses the key', await shows('78'), await label())
  // Space tapped on a focused key inside a frame that then runs 300 ms long: the tap's 140 ms run out before the next
  // frame commits the press (key events dispatched in the page, so the key goes down and up inside that one frame)
  const space = async (id: string) => {
    await p.js(`new Promise(done => requestAnimationFrame(() => {
      const b = ${card}.querySelector('[data-dot-focus="${id}"]'), o = { key: ' ', code: 'Space', bubbles: true, cancelable: true }
      b.focus({ focusVisible: false }); b.dispatchEvent(new KeyboardEvent('keydown', o)); b.dispatchEvent(new KeyboardEvent('keyup', o))
      const t = performance.now(); while (performance.now() - t < 300); done(1) }))`)
    await sleep(300)
  }
  await clear(); await space('c9'); await space('c1')
  assert('#892: Space on a focused key presses it when the page is busy right after the key went down', await shows('91'), await label())
  await motion('no-preference')
}
done('All input browser checks passed')
