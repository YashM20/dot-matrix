/**
 * WALLPAPER probe (#133) in headless Chrome over CDP (scripts/lib/cdp.ts), on a board (HENRY):
 *  - mouse: a card row's MORE has "Make wallpaper"; it opens the maker as a modal dialog with the preview drawn;
 *  - the PNG at a phone preset (Pixel 9) downloads at exactly 1080 × 2424 (its IHDR); Pixel 9 and 1440p, dark and light,
 *    are kept for the PR (`home-<size>-<scheme>.png`);
 *  - DOT GRID (#678) starts OFF: the backdrop above the card is one plain colour in the preview and in the PNG, the
 *    same colour in both; ON, both show the unlit dots there (`home-pixel-dark-grid.png`);
 *  - SIZE AND PLACE, LABEL (#680): LABEL starts OFF and its row is blank on the card's canvas, ON draws it; a mouse drag
 *    moves only the card canvas's transform while the pointer moves (the offset readout, a React render, holds still;
 *    no long task), then commits on release; the arrow keys nudge by a pixel; CENTRE puts it back; on the phone a
 *    finger drags it and a pinch sizes it up (the size range follows);
 *  - a 4K PNG downloads at 3840 × 2160 within its budget (click to file);
 *  - VIDEO on MEDICAL MONITOR (a 2.8 s loop) downloads one whole loop: the file's duration is the loop's frames at
 *    the clip's fps (WebM where Chrome records it, else MP4 or GIF);
 *  - keyboard: MORE, ↓ to the item, Enter opens the maker with focus on CARD; Tab stays inside; Escape closes back on MORE;
 *  - ⌘K: "Make a wallpaper" opens it too, and so does the widget page's MORE, on that page's card;
 *  - reduced motion: the format starts on PNG;
 *  - touch (390 × 844): a tap opens it as a sheet inside the screen, the close and download targets are 44 px.
 * Files go to `.snapshots/wallpaper/` (the CI probe artifact). Needs a build: `npx vite build`, then
 * `npx tsx scripts/site/wallpaper-browser.ts` (it serves dist/).
 */
import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { launch, serveDist, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'
import { readGIF, readMP4, readWebM } from '../lib/decode'

const { assert, done } = checker('wallpaper')
const OUT = resolve('.snapshots', 'wallpaper'), DL = join(OUT, 'downloads')
rmSync(DL, { recursive: true, force: true }); mkdirSync(DL, { recursive: true })
/** The 4K PNG's budget, click to file, on a CI runner. */
const BUDGET_4K_MS = 10_000

type Last = { kind: string; w: number; h: number; ms: number; frames?: number; fps?: number; period?: number; exact?: boolean; durationMs?: number; via?: string }
const last = (p: Page) => p.js<Last | null>('window.__wallLast ?? null')
const centre = (p: Page, sel: string) => p.js<{ x: number; y: number } | null>(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
/** Resolves once the page has drawn two frames (a click's events reach the page on a frame), bounded: a page that
 * draws nothing for 20 s fails here, by name, instead of inside a mouse event's ack (#589). */
async function drawn(p: Page, sel: string) {
  const ok = await p.js<number>('new Promise(r => requestAnimationFrame(() => requestAnimationFrame(() => r(1))))', 20_000).catch(() => 0)
  if (!ok) throw new Error(`the page drew no frame in 20 s before a click on ${sel}`)
}
async function click(p: Page, sel: string, touch = false) {
  await drawn(p, sel)
  const c = await centre(p, sel)
  if (!c) return false
  if (touch) await p.tap(c.x, c.y)
  else { await p.mouse('mouseMoved', c.x, c.y, 0); await p.mouse('mousePressed', c.x, c.y); await p.mouse('mouseReleased', c.x, c.y) }
  return true
}
/** Sets a React-controlled select or input as a person would (the native setter, then the event React listens to),
 * once it is there and enabled; throws with the selector when it never is, so the log names the step. */
async function setValue(p: Page, sel: string, v: string, ev = 'change') {
  const q = JSON.stringify(sel)
  if (!(await p.waitFor(`!!document.querySelector(${q}) && !document.querySelector(${q}).disabled`, 15000))) throw new Error(`setValue: no enabled ${sel}`)
  const now = await p.js<string>(`(() => { const el = document.querySelector(${q}); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(${JSON.stringify(ev)}, { bubbles: true })); return el.value })()`)
  if (now !== v) throw new Error(`setValue: ${sel} is "${now}", not "${v}"`)
  await sleep(150)
}
const radio = (p: Page, group: string, text: string) => p.js<boolean>(`(() => { const b = [...document.querySelectorAll('.wall [role=radiogroup][aria-label=${JSON.stringify(group)}] [role=radio]')].find(x => x.textContent.trim() === ${JSON.stringify(text)}); b?.click(); return !!b })()`)
/** Enter as a keyboard sends it: with its text, which is what makes a focused button click. */
async function enter(p: Page) {
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
  await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  await sleep(150)
}
const OPEN = `!!document.querySelector('dialog.wall-scrim:modal .wall-preview canvas[data-ready="1"]')`
/** The backdrop above the card (the top tenth of the picture, clear of a MEDIUM card, which takes at most 70 % of the
 * height, centred): its first pixel's RGB and how many of its pixels differ from it. */
type Backdrop = { bg: number[]; off: number; n: number }
const BACKDROP = `(img => { const c = document.createElement('canvas'); c.width = img.width; c.height = Math.max(1, Math.floor(img.height / 10))
  const x = c.getContext('2d'); x.drawImage(img, 0, 0); const d = x.getImageData(0, 0, c.width, c.height).data; let off = 0
  for (let i = 0; i < d.length; i += 4) if (d[i] !== d[0] || d[i + 1] !== d[1] || d[i + 2] !== d[2]) off++
  return { bg: [d[0], d[1], d[2]], off, n: d.length / 4 } })`
const previewBackdrop = (p: Page) => p.js<Backdrop>(`${BACKDROP}(document.querySelector('.wall-preview canvas'))`)
/** The same, read off a downloaded PNG (decoded by the page, as a browser shows it). */
const fileBackdrop = (p: Page, file: string) => p.js<Backdrop>(`(async () => { const i = new Image(); i.src = ${JSON.stringify(`data:image/png;base64,${readFileSync(file).toString('base64')}`)}
  await i.decode(); return ${BACKDROP}(i) })()`, 20_000)
/** The card canvas's lit pixels on its label row (rows 0 to 6) and the offset readout under POSITION. */
const labelInk = (p: Page) => p.js<number>(`(() => { const c = document.querySelector('.wall-card'), [y0, y1] = (c?.dataset.labelRow ?? '0,0').split(',').map(Number)
  if (!c || y1 <= y0) return -1; const d = c.getContext('2d').getImageData(0, y0, c.width, y1 - y0).data; let n = 0
  for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n })()`)
const readout = (p: Page) => p.js<string>(`document.querySelector('.wall-place .wall-dims')?.textContent ?? ''`)
/** Long tasks and the longest frame gap while `act` runs (a PerformanceObserver and a rAF loop in the page). */
async function frameRead(p: Page, act: () => Promise<void>) {
  await p.js(`(() => { const w = window; w.__lt = 0; w.__gap = 0; w.__go = true; let last = performance.now()
    w.__obs = new PerformanceObserver(l => { w.__lt += l.getEntries().length }); try { w.__obs.observe({ type: 'longtask' }) } catch {}
    const f = now => { w.__gap = Math.max(w.__gap, now - last); last = now; if (w.__go) requestAnimationFrame(f) }; requestAnimationFrame(f); return 1 })()`)
  await act()
  return p.js<{ longTasks: number; maxGap: number }>(`(() => { const w = window; w.__go = false; w.__obs.disconnect(); return { longTasks: w.__lt, maxGap: Math.round(w.__gap) } })()`)
}
const checked = (p: Page, group: string) => p.js<string>(`[...document.querySelectorAll('.wall [role=radiogroup][aria-label=${JSON.stringify(group)}] [role=radio]')].find(b => b.getAttribute('aria-checked') === 'true')?.textContent ?? ''`)
/** The newest file Chrome finished in the download folder (it names them by guid). */
function newest(after: number): string | undefined {
  const files = readdirSync(DL).filter(f => !f.endsWith('.crdownload')).map(f => ({ f, t: statSync(join(DL, f)).mtimeMs })).filter(x => x.t >= after).sort((a, b) => b.t - a.t)
  return files[0] && join(DL, files[0].f)
}
const ihdr = (file: string) => { const b = readFileSync(file); return { png: b.readUInt32BE(12) === 0x49484452, w: b.readUInt32BE(16), h: b.readUInt32BE(20) } }
/** Clicks DOWNLOAD and waits for the file; the time is the page's own (click to blob, `__wallLast`). */
async function download(p: Page, before: number, ms = 60_000) {
  const n = p.downloads.length
  await p.js(`window.__wallLast = null, 1`)
  await click(p, '.wall-go')
  const got = await p.waitFor(`!!window.__wallLast`, ms)
  // Chrome's "completed" event, counted from when the page had the blob (a long video encode must not eat the wait)
  const t1 = Date.now()
  while (got && p.downloads.length === n && Date.now() - t1 < 15_000) await sleep(100)
  // The file on disk can trail that event on a busy runner: wait until the newest file has the bytes Chrome reported,
  // so the checks below never read a half-written or an older file (a probes flake on main, #544)
  const want = p.downloads.length > n ? p.downloads[p.downloads.length - 1].bytes : -1
  const size = (f?: string) => { try { return f ? statSync(f).size : -1 } catch { return -1 } }
  let file = newest(before)
  for (const t2 = Date.now(); want > 0 && size(file) !== want && Date.now() - t2 < 5_000; file = newest(before)) await sleep(100)
  return { info: await last(p), file }
}

const server = await serveDist(4327)
const base = server.url
let page: Page | undefined
try {
  // ── desktop, a mouse ──
  page = await launch(1280, 800, { mouse: true })
  const p = page
  await p.allowDownloads(DL)
  await p.cdp('Page.navigate', { url: `${base}henry/` })
  const ready = await p.waitFor(`!!document.querySelector('.dot-card-row-more') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000)
  await click(p, '.dot-card-row-more')
  // a held menu (not placed yet) runs no item and lets presses through (#605): wait for it to show
  const item = await p.waitFor(`!!document.querySelector('.dot-card-menu [data-act="wallpaper"]') && ${menuShown('.dot-card-menu')}`, 10000)
  const label = await p.js<string>(`document.querySelector('.dot-card-menu [data-act="wallpaper"]')?.textContent ?? ''`)
  await click(p, '.dot-card-menu [data-act="wallpaper"]')
  const opened = await p.waitFor(OPEN, 20000)
  assert('wallpaper: a card row\'s MORE has "Make wallpaper", which opens the maker as a modal with its preview drawn', ready && item && label === 'Make wallpaper' && opened, `${ready} ${item} "${label}" ${opened} ${p.logs.join(' | ')}`)

  // a phone preset, as a PNG
  await radio(p, 'Format', 'PNG')
  await setValue(p, '.wall-row select:not([data-autofocus])', 'pixel')
  await sleep(400)
  let t = Date.now() - 1000
  const phone = await download(p, t)
  const phoneDims = phone.file ? ihdr(phone.file) : undefined
  assert('wallpaper: the Pixel 9 PNG downloads at exactly 1080 × 2424', !!phoneDims?.png && phoneDims.w === 1080 && phoneDims.h === 2424 && phone.info?.kind === 'png',
    JSON.stringify({ phoneDims, info: phone.info, downloads: p.downloads }))

  // DOT GRID: off by default, a plain backdrop in the preview and the PNG alike; on, the unlit dots in both
  {
    const startsOff = await checked(p, 'Dot grid')
    const plainPreview = await previewBackdrop(p), plainFile = phone.file ? await fileBackdrop(p, phone.file) : undefined
    await radio(p, 'Dot grid', 'ON')
    await sleep(400)
    const gridPreview = await previewBackdrop(p), grid = await download(p, Date.now() - 1000), gridFile = grid.file ? await fileBackdrop(p, grid.file) : undefined
    if (grid.file) copyFileSync(grid.file, join(OUT, 'home-pixel-dark-grid.png'))
    await radio(p, 'Dot grid', 'OFF')
    await sleep(400)
    assert('wallpaper: DOT GRID starts OFF: the backdrop is one plain colour in the preview and the PNG, the same in both; ON, both show the unlit dots',
      startsOff === 'OFF' && plainPreview.off === 0 && plainFile?.off === 0 && plainPreview.bg.join() === plainFile.bg.join()
      && gridPreview.off > 0 && !!gridFile && gridFile.off > 0 && (await checked(p, 'Dot grid')) === 'OFF',
      JSON.stringify({ startsOff, plainPreview, plainFile, gridPreview, gridFile }))
  }
  // LABEL, drag, keys, CENTRE (#680)
  {
    const startsOff = await checked(p, 'Label'), inkOff = await labelInk(p)
    await radio(p, 'Label', 'ON'); await sleep(400)
    const inkOn = await labelInk(p)
    await p.shot(join(OUT, 'label-on.png'))
    await radio(p, 'Label', 'OFF'); await sleep(400)
    assert('wallpaper: LABEL starts OFF with the label row blank on the card, and ON draws it', startsOff === 'OFF' && inkOff === 0 && inkOn > 0, JSON.stringify({ startsOff, inkOff, inkOn }))

    const c = await centre(p, '.wall-card'), before = await readout(p)
    let mid = { transform: '', text: '' }
    const read = await frameRead(p, async () => {
      await p.mouse('mouseMoved', c!.x, c!.y, 0); await p.mouse('mousePressed', c!.x, c!.y)
      for (let i = 1; i <= 12; i++) { await p.mouse('mouseMoved', c!.x + 3 * i, c!.y + 2 * i); await sleep(16) }
      mid = await p.js<{ transform: string; text: string }>(`({ transform: document.querySelector('.wall-card').style.transform, text: document.querySelector('.wall-place .wall-dims').textContent })`)
      await p.mouse('mouseReleased', c!.x + 36, c!.y + 24)
    })
    await sleep(300)
    const after = await readout(p), cleared = await p.js<string>(`document.querySelector('.wall-card').style.transform`)
    assert('wallpaper: a drag moves the card canvas by a transform only (the readout holds still while the pointer moves, no long task), then commits once on release',
      before === '0, 0 px' && /translate\(/.test(mid.transform) && mid.text === before && after !== before && !/^0, /.test(after) && cleared === '' && read.longTasks === 0,
      JSON.stringify({ before, mid, after, cleared, read }))

    await click(p, '.wall-centre'); await sleep(200)
    const centred = await readout(p)
    await p.js(`document.querySelector('.wall-stage').focus(), 1`)
    for (let i = 0; i < 3; i++) await p.key('ArrowRight', 'ArrowRight', 39)
    await p.key('ArrowUp', 'ArrowUp', 38)
    const nudged = await readout(p)
    await click(p, '.wall-centre'); await sleep(200)
    assert('wallpaper: CENTRE puts the card back; the arrow keys nudge it a pixel at a time', centred === '0, 0 px' && nudged === '3, -1 px' && (await readout(p)) === '0, 0 px',
      JSON.stringify({ centred, nudged }))
  }
  // the PR's downloads: a phone and a screen, dark and light, on the plain backdrop
  for (const scheme of ['DARK', 'LIGHT']) for (const size of ['pixel', '1440p']) {
    await radio(p, 'Scheme', scheme)
    await setValue(p, '.wall-row select:not([data-autofocus])', size)
    await sleep(400)
    const got = await download(p, Date.now() - 1000)
    if (got.file) copyFileSync(got.file, join(OUT, `home-${size}-${scheme.toLowerCase()}.png`))
  }

  // 4K, in budget
  await setValue(p, '.wall-row select:not([data-autofocus])', '4k')
  await sleep(400)
  t = Date.now() - 1000
  const k4 = await download(p, t)
  const k4Dims = k4.file ? ihdr(k4.file) : undefined
  assert('wallpaper: the 4K PNG downloads at 3840 × 2160', !!k4Dims?.png && k4Dims.w === 3840 && k4Dims.h === 2160, JSON.stringify({ k4Dims, info: k4.info }))
  assert(`wallpaper: the 4K PNG draws within ${BUDGET_4K_MS / 1000} s, click to file`, !!k4.info && k4.info.ms <= BUDGET_4K_MS, `${Math.round(k4.info?.ms ?? -1)} ms`)

  // VIDEO on a card with a known loop, small so it records fast
  await setValue(p, '.wall-row select[data-autofocus]', 'medical-monitor')
  await setValue(p, '.wall-row select:not([data-autofocus])', 'custom')
  await sleep(300)
  await setValue(p, '.wall-custom input[aria-label="Width in pixels"]', '480', 'input')
  await setValue(p, '.wall-custom input[aria-label="Height in pixels"]', '270', 'input')
  await p.waitFor(`document.querySelector('.wall [aria-label="Card"], .wall-preview canvas')?.getAttribute('aria-label')?.includes('Medical')`, 15000)
  await radio(p, 'Format', 'VIDEO')
  const looped = await p.waitFor(`/One loop|loops of/.test(document.querySelector('.wall-note[role=status]')?.textContent ?? '')`, 20000)
  t = Date.now() - 1000
  const vid = await download(p, t, 120_000)
  let fileMs = -1, kind = vid.info?.kind ?? '?'
  try {
    const b = new Uint8Array(readFileSync(vid.file!))
    fileMs = kind === 'webm' ? readWebM(b).durationMs : kind === 'mp4' ? readMP4(b).durationMs : readGIF(b).durationMs
    copyFileSync(vid.file!, join(OUT, `medical-monitor-loop.${kind}`))
  } catch { /* reported below */ }
  const v = vid.info, loopMs = v?.frames && v.fps ? (v.frames / v.fps) * 1000 : NaN
  assert('wallpaper: MEDICAL MONITOR\'s video is whole loops (frames a multiple of the period) and the file lasts exactly that long',
    looped && !!v && v.exact === true && v.period === 84 && v.frames! % v.period! === 0 && Math.abs(fileMs - loopMs) <= 1000 / (v.fps ?? 30) + 1,
    JSON.stringify({ looped, v, fileMs, kind }))

  // keyboard: Escape closes back on MORE; then MORE → ↓ → Enter, focus on CARD, Tab stays inside
  await p.key('Escape', 'Escape', 27)
  const closed = await p.waitFor(`!document.querySelector('dialog.wall-scrim') && !!document.activeElement?.classList.contains('dot-card-row-more')`, 5000)
  await enter(p)
  await p.waitFor(`document.activeElement?.matches('.dot-card-menu [role^=menuitem]') && ${menuShown('.dot-card-menu')}`, 10000)
  await p.key('ArrowDown', 'ArrowDown', 40)
  const onItem = await p.js<boolean>(`document.activeElement?.getAttribute('data-act') === 'wallpaper'`)
  await enter(p)
  const keyOpen = await p.waitFor(`${OPEN} && document.activeElement?.matches('.wall select[data-autofocus]')`, 15000)
  for (let i = 0; i < 5; i++) await p.key('Tab', 'Tab', 9)
  const inside = await p.js<boolean>(`!!document.activeElement?.closest('.wall')`)
  const ring = await p.js<boolean>(`document.activeElement?.matches(':focus-visible') ?? false`)
  await p.key('Escape', 'Escape', 27)
  const back = await p.waitFor(`!document.querySelector('dialog.wall-scrim') && !!document.activeElement?.classList.contains('dot-card-row-more')`, 5000)
  assert('wallpaper: keyboard: Escape closes onto MORE; MORE, ↓, Enter opens it on CARD; Tab stays inside with a ring; Escape returns to MORE',
    closed && onItem && keyOpen && inside && ring && back, JSON.stringify({ closed, onItem, keyOpen, inside, ring, back }))

  // ⌘K
  await p.key('k', 'KeyK', 75, 2)
  await p.waitFor(`!!document.querySelector('.pal-input')`, 8000)
  await p.cdp('Input.insertText', { text: 'make a wallpaper' })
  await sleep(300)
  const row = await p.js<string>(`document.querySelector('.pal-item--sel .pal-text')?.textContent ?? ''`)
  await p.key('Enter', 'Enter', 13)
  const fromPalette = await p.waitFor(OPEN, 15000)
  assert('wallpaper: ⌘K "Make a wallpaper" opens the maker', /^Make a wallpaper/.test(row) && fromPalette, `"${row}" ${fromPalette}`)
  await p.shot(join(OUT, 'desktop-1280.png'))
  await p.key('Escape', 'Escape', 27)

  // the widget page's MORE: "Make wallpaper" opens the maker on that page's card
  await p.cdp('Page.navigate', { url: `${base}widget/timer/` })
  const wpReady = await p.waitFor(`!!document.querySelector('.wp-more-btn') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000)
  // under a full CI run the button can be there before the page hydrates, so a first click may do nothing: click again
  // until the menu shows, up to three times (failed twice on main after #499, passed alone)
  const hasItem = `[...document.querySelectorAll('.wp-more [role=menuitem]')].some(b => b.textContent === 'Make wallpaper')`
  let wpItem = false
  for (let t = 0; t < 3 && !wpItem; t++) {
    if (!(await p.js<boolean>(`!!document.querySelector('.wp-more')`))) await click(p, '.wp-more-btn')
    wpItem = await p.waitFor(hasItem, 4000)
  }
  wpItem &&= await p.waitFor(menuShown('.wp-more'), 10000)
  await p.js(`[...document.querySelectorAll('.wp-more [role=menuitem]')].find(b => b.textContent === 'Make wallpaper')?.click(), 1`)
  const wpOpen = await p.waitFor(OPEN, 20000)
  const wpCard = await p.js<string>(`document.querySelector('.wall-row select[data-autofocus]')?.value ?? ''`)
  assert('wallpaper: the widget page MORE has "Make wallpaper", which opens the maker on the page card', wpReady && wpItem && wpOpen && wpCard === 'timer', JSON.stringify({ wpReady, wpItem, wpOpen, wpCard }))
  await p.key('Escape', 'Escape', 27)
  await p.close(); page = undefined

  // ── reduced motion: PNG first ──
  page = await launch(1280, 800, { mouse: true })
  await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await page.cdp('Page.navigate', { url: `${base}henry/` })
  await page.waitFor(`!!document.querySelector('.dot-card-row-more') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000)
  await click(page, '.dot-card-row-more'); await page.waitFor(`!!document.querySelector('.dot-card-menu [data-act="wallpaper"]') && ${menuShown('.dot-card-menu')}`, 10000)
  await click(page, '.dot-card-menu [data-act="wallpaper"]')
  const rmOpen = await page.waitFor(OPEN, 20000)
  const fmt = await page.js<string>(`[...document.querySelectorAll('.wall [aria-label="Format"] [role=radio]')].find(b => b.getAttribute('aria-checked') === 'true')?.textContent ?? ''`)
  assert('wallpaper: under reduced motion the format starts on PNG', rmOpen && fmt === 'PNG', `${rmOpen} "${fmt}"`)
  await page.close(); page = undefined

  // ── touch ──
  page = await launch(390, 844)
  const q = page
  await q.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await q.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await q.cdp('Page.navigate', { url: `${base}henry/` })
  await q.waitFor(`!!document.querySelector('.dot-card-row-more') && !!document.querySelector('.pal-dock')`, 30000)
  await sleep(1500)
  await click(q, '.dot-card-row-more', true)
  await q.waitFor(`!!document.querySelector('.dot-card-menu [data-act="wallpaper"]') && ${menuShown('.dot-card-menu')}`, 10000)
  await click(q, '.dot-card-menu [data-act="wallpaper"]', true)
  const tOpen = await q.waitFor(OPEN, 20000)
  const fit = await q.js<{ panel: number[]; close: number[]; go: number[]; overflow: boolean }>(`(() => { const r = s => { const b = document.querySelector(s).getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.width), Math.round(b.height)] }
    const w = document.querySelector('.wall'); return { panel: r('.wall'), close: r('.wall-close'), go: r('.wall-go'), overflow: w.scrollWidth > w.clientWidth + 1 } })()`)
  await q.shot(join(OUT, 'phone-390.png'))
  // a finger drags the card; two fingers spread size it up (#680)
  {
    const c = (await centre(q, '.wall-card'))!, before = await readout(q)
    const read = await frameRead(q, () => q.touch(Array.from({ length: 10 }, (_, i): [number, number][] => [[c.x + 2 * i, c.y + 3 * i]])))
    await sleep(300)
    const dragged = await readout(q), size0 = await q.js<number>(`+(document.querySelector('.wall-range')?.value ?? 0)`)
    await click(q, '.wall-centre', true); await sleep(200)
    const c2 = (await centre(q, '.wall-card'))!
    await q.touch(Array.from({ length: 10 }, (_, i): [number, number][] => [[c2.x - 10 - 4 * i, c2.y], [c2.x + 10 + 4 * i, c2.y]]))
    await sleep(400)
    const size1 = await q.js<number>(`+(document.querySelector('.wall-range')?.value ?? 0)`)
    await q.shot(join(OUT, 'phone-390-pinched.png'))
    assert('wallpaper: touch: a finger drags the card (no long task) and a pinch sizes it up',
      before === '0, 0 px' && dragged !== before && read.longTasks === 0 && size1 > size0, JSON.stringify({ before, dragged, read, size0, size1 }))
  }
  assert('wallpaper: touch: a tap opens it as a sheet inside the screen, close and download are 44 px targets',
    tOpen && fit.panel[0] >= 0 && fit.panel[1] <= 390 && !fit.overflow && fit.close[2] >= 44 && fit.close[3] >= 44 && fit.go[3] >= 44, JSON.stringify(fit))
  assert('wallpaper: no uncaught errors', !q.logs.some(l => l.startsWith('exception')), q.logs.join(' | '))
} finally {
  await page?.close()
  server.stop()
}
done('wallpaper probe passed')
