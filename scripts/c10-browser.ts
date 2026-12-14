/**
 * C10 (the explorable layer) in headless Chrome over CDP (Node's built-in WebSocket, no deps):
 * X-ray on three boards (hover tooltip, inspector, solo/mute, pixels unchanged once off), per-card X,
 * the time machine (T, scrub, Space; a window blur ends a held T), SHARE on the card page (a cancelled press leaves no PNG), the ⌘K palette (search + open),
 * the `?` help sheet (every registry row, the Pro switch and what it shows in the palette, #35), the dot shell (help, ls, xray,
 * t, open, Tab completion, history across reopening, Ctrl+C / Ctrl+U, did-you-mean, the output log, focus back),
 * remix in DOTS and the Konami boss. Screenshots in `.snapshots/c10/`. X-ray is behind the `xray` flag
 * (src/site/flags.ts, off by default; flags come from localStorage, never the URL), so every page opens with `xray`
 * saved on, except the `flagsoff` section, which
 * checks that with the flag off there is no X-ray control (dock, cards, widget page pill and menu), X does nothing, the
 * palette has no X-ray action, the shell answers `xray` with "command not found", the intro line never names X-ray and
 * the overlay and inspector styles never load.
 *   pnpm dev --port 5201 (or `vite build` + `vite preview`), then `npx tsx scripts/c10-browser.ts [baseUrl]`
 *   "OPEN IN CODE" lands in the editor's CODE inspector (`.dw-code textarea`); "OPEN IN COMPOSE" adds a frame.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beginWait, pageSocket, startChrome } from './lib/chrome'
import { SHELL_KEYS, SHORTCUTS, URL_PARAMS } from '../src/site/shortcuts'

const base = process.argv[2] ?? 'http://localhost:5201/'
const out = join('.snapshots', 'c10')
mkdirSync(out, { recursive: true })
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!chrome) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const { proc, port, profile } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=1440,1100', 'about:blank'], 'dot-c10-')
const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** The widget page's MORE menu is placed under its button within this many ms of a click (#589): the placement module
 * is a small lazy chunk served from localhost, so even a loaded CI runner fetches and runs it well inside 2 s; a
 * slower one means a visitor watches the menu sit in the corner. */
const MORE_PLACED_MS = 2000
const ws = new WebSocket(await pageSocket(port))
{
  const endOpen = beginWait('CDP WebSocket open')
  await new Promise(r => ws.addEventListener('open', r, { once: true }))
  endOpen()
}
let seq = 0
const calls = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>(), logs: string[] = []
let closed: Error | null = null
const drop = (why: string) => { closed ??= new Error(why); for (const c of calls.values()) c.fail(closed); calls.clear() }
ws.addEventListener('close', () => drop('CDP socket closed (Chrome exited or crashed)'))
ws.addEventListener('error', () => drop('CDP socket error'))
proc.on('exit', () => drop('Chrome exited'))
ws.addEventListener('message', e => {
  const m = JSON.parse(String(e.data))
  if (m.id && calls.has(m.id)) { calls.get(m.id)!.done(m); calls.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
  if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`)
})
const brief = (s: string, max = 90) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }
const cdp = (method: string, params: Record<string, unknown> = {}, timeoutMs = 60_000) => new Promise<any>((resolve, reject) => {
  if (closed) { reject(closed); return }
  const id = ++seq
  const label = method === 'Runtime.evaluate' && typeof params.expression === 'string' ? `js(${brief(params.expression)})` : `CDP ${method}`
  const endWait = beginWait(label)
  const timer = setTimeout(() => { calls.delete(id); endWait(); reject(new Error(`CDP ${method} timed out after ${timeoutMs} ms`)) }, timeoutMs)
  calls.set(id, { done: m => { clearTimeout(timer); endWait(); resolve(m) }, fail: e => { clearTimeout(timer); endWait(); reject(e) } })
  ws.send(JSON.stringify({ id, method, params }))
})
const js = async (expression: string, timeoutMs = 60_000) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs)
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
let failures = 0
/** `C10_ONLY=time,shell` runs just those sections. */
const only = process.env.C10_ONLY?.split(',')
const run = (name: string) => !only || only.includes(name)
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
const shot = async (name: string) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64')) }
const waitFor = async (expr: string, ms = 8000) => {
  const endWait = beginWait(`waitFor(${brief(expr)})`)
  try {
    const end = performance.now() + ms
    for (;;) {
      if (await js(expr, Math.max(1000, end - performance.now())).catch(() => false)) return true
      if (closed || performance.now() >= end) return false
      await sleep(100)
    }
  } finally {
    endWait()
  }
}
const count = (sel: string) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`) as Promise<number>
const text = (sel: string) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`) as Promise<string>
const KEYS: Record<string, { code: string; vk: number }> = { ' ': { code: 'Space', vk: 32 }, Enter: { code: 'Enter', vk: 13 }, Escape: { code: 'Escape', vk: 27 }, '`': { code: 'Backquote', vk: 192 }, ArrowUp: { code: 'ArrowUp', vk: 38 }, ArrowDown: { code: 'ArrowDown', vk: 40 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ArrowRight: { code: 'ArrowRight', vk: 39 }, Tab: { code: 'Tab', vk: 9 }, PageUp: { code: 'PageUp', vk: 33 }, PageDown: { code: 'PageDown', vk: 34 }, Home: { code: 'Home', vk: 36 }, '?': { code: 'Slash', vk: 191 } }
/** A real key press (keyDown + keyUp). `mods`: 2 ctrl, 8 shift. */
async function key(k: string, mods = 0, holdMs = 0) {
  const known = KEYS[k], ch = k.length === 1 ? k : ''
  const desc = { key: mods & 8 && ch ? ch.toUpperCase() : k, code: known?.code ?? `Key${k.toUpperCase()}`, windowsVirtualKeyCode: known?.vk ?? k.toUpperCase().charCodeAt(0), modifiers: mods }
  await cdp('Input.dispatchKeyEvent', { type: ch && !(mods & 2) ? 'keyDown' : 'rawKeyDown', ...desc, ...(ch && !(mods & 2) ? { text: desc.key } : {}) })
  if (holdMs) await sleep(holdMs)
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...desc })
  await sleep(120)
}
const typeText = async (s: string) => { await cdp('Input.insertText', { text: s }); await sleep(150) }
const move = (x: number, y: number) => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
/** A real left press and release at (x, y). */
const press = async (x: number, y: number) => {
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
/** Centre of the first element matching `sel`, in page px (after scrolling it into view), or null. */
const centre = (sel: string) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`) as Promise<{ x: number; y: number } | null>
/** Centre (or a fraction inside) of the n-th card's dot surface (the canvas / svg inside the C7 skin wrapper, which is `display: contents` under OLED), in page px (after scrolling it into view). */
const cardPoint = (sel: string, fx = .5, fy = .5) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({ block: 'center' }); const b = el.querySelector('.dot-card-body .skin-surface > :first-child').getBoundingClientRect(); return { x: b.left + b.width * ${fx}, y: b.top + b.height * ${fy} } })()`) as Promise<{ x: number; y: number }>
/** A point outside the card `sel` that is on no link, control or card (a hover there fetches nothing and opens no
 * inspector; #588's speculation rules prefetch a link on hover): the first such point down the left and bottom edges. */
const offCard = async (sel: string) => {
  const p = await js(`(() => { const card = document.querySelector(${JSON.stringify(sel)})
    const busy = 'a, button, input, select, textarea, summary, [role=link], [role=button], [data-xr-key], [data-card-id]'
    for (const [x, y] of [[2, innerHeight / 2], [2, innerHeight - 2], [innerWidth / 2, innerHeight - 2], [innerWidth - 2, innerHeight / 2], [2, 2]]) {
      const el = document.elementFromPoint(x, y)
      if (el && !card?.contains(el) && !el.closest(busy)) return { x, y }
    }
    return null })()`) as { x: number; y: number } | null
  if (!p) throw new Error(`no point off ${sel} that is clear of links and cards`)
  return p
}
/** Signature of a card's drawn pixels (canvas) or markup (svg). The first readback of a GPU canvas can differ in low bits: read twice. */
const cardSig = (sel: string) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const c = el.querySelector('.dot-card-body canvas:not(.xr-grid)'); if (!c) return 'svg:' + (el.querySelector('.dot-svg')?.innerHTML.length ?? -1); const g = c.getContext('2d'); g.getImageData(0, 0, 1, 1); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, s = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 60) { n++; s = (s * 31 + i + d[i]) % 1000003 } return n + ':' + s })()`) as Promise<string>
let flagScript = ''
/**
 * Opens `query` with `flags` saved (`xray,-worker`: `id` on, `-id` off, '' none) before any page script runs. `make` and
 * `lab` are on unless `flags` turns them off, as in `launch()` (scripts/lib/cdp.ts): remix, compose and `studio` need `make`.
 */
const open = async (query: string, flags = 'xray') => {
  if (flagScript) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: flagScript })
  const saved = Object.fromEntries(['make', 'lab', ...flags.split(',')].filter(Boolean).map(t => t.startsWith('-') ? [t.slice(1), false] : [t, true]))
  flagScript = (await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('dot480:flags',${JSON.stringify(JSON.stringify(saved))})}catch(e){}` })).result.identifier
  await cdp('Page.navigate', { url: `${base}${query}` })
  return waitFor(`document.querySelectorAll('[data-xr-key]').length > 0`, 30000)
}

try {
  await cdp('Page.enable'); await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
  await cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(base).origin }).catch(() => null)

  // ── X-ray on three boards
  if (run('xray')) {
  for (const [i, board, card] of [[1, 'henry', 'settings'], [2, 'levels', 'lv-queen'], [3, 'components', '']] as const) {
    const ok = await open(`?board=${board}`)
    check(`${board}: board opens`, ok, ok ? '' : logs.join(' | '))
    await sleep(1600)
    const cards = await count('.board-view [data-xr-key]')
    const target = card ? `.board-view [data-card-id="${card}"]` : '.board-view [data-xr-key]'
    const before = await cardSig(target)
    await key('x', 8)
    await waitFor(`document.querySelectorAll('.xr-overlay').length >= ${cards}`, 4000)
    check(`${board}: ⇧X x-rays every card`, (await count('.xr-overlay')) === cards, `${await count('.xr-overlay')}/${cards}`)
    // hover a lit dot: walk a few points until the tooltip names a layer
    let tip = ''
    // aim at a lit dot first (the brightest pixel row nearest the middle of the card's canvas), then wander
    const lp = await js(`(() => { const el = document.querySelector(${JSON.stringify(target)}); el.scrollIntoView({ block: 'center' }); const c = el.querySelector('.dot-card-body canvas:not(.xr-grid)'); if (!c) return null; const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let best = null, bd = 1e9; for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] + d[i+1] + d[i+2] > 400) { const dd = Math.hypot(x - c.width / 2, y - c.height / 2); if (dd < bd) { bd = dd; best = [x / c.width, y / c.height] } } } if (!best) return null; const b = c.getBoundingClientRect(); return { x: b.left + best[0] * b.width, y: b.top + best[1] * b.height } })()`) as { x: number; y: number } | null
    if (lp) { await move(lp.x, lp.y); await sleep(300); tip = await text(`${target} .xr-tip`) }
    if (!/layer \d/.test(tip)) for (const [fx, fy] of [[.5, .5], [.3, .3], [.5, .2], [.2, .7], [.7, .6], [.1, .05], [.4, .8], [.08, .04], [.15, .05], [.25, .05], [.12, .3], [.12, .5], [.6, .3]]) {
      const p = await cardPoint(target, fx, fy)
      await move(p.x, p.y); await sleep(250)
      tip = await text(`${target} .xr-tip`)
      if (/layer \d/.test(tip)) break
    }
    check(`${board}: hover explains the dot (value → size step, tone, layer)`, /value .*(step|unquantized).*tone .* layer \d/.test(tip), tip.slice(0, 120))
    const hud = await text(`${target} .xr-hud`)
    check(`${board}: HUD shows renderer, fps, dots`, /(SVG|CANVAS|WEBGL)/.test(hud) && /DOTS/.test(hud) && !/^.*\b0 DOTS/.test(hud), hud)
    // U2: the inspector opens on SUMMARY (plain words); LAYERS is one tab behind it
    await waitFor(`!!document.querySelector('.xr-panel .xr-summary')`, 3000)
    check(`${board}: inspector opens on SUMMARY (dots, glossary words)`, /\d dots? on a/.test(await text('.xr-panel .xr-summary')) && (await count('.xr-panel .xr-summary .xr-term')) >= 5)
    // #352: the tabs take arrow keys (→ picks LAYERS, Home goes back), the selected one is the only tab stop, and the
    // panel is named by it
    await js(`document.querySelector('.xr-tabs [role=tab][aria-selected=true]')?.focus(); 1`)
    await key('ArrowRight')
    const tabs = await js(`(() => { const a = document.activeElement, p = document.querySelector('.xr-tabpanel'); return { on: a?.textContent === 'LAYERS' && a.getAttribute('aria-selected') === 'true', stop: document.querySelectorAll('.xr-tabs [tabindex="0"]').length === 1 && a.tabIndex === 0, named: !!a?.id && p?.getAttribute('aria-labelledby') === a.id } })()`) as { on: boolean; stop: boolean; named: boolean }
    await key('Home')
    check(`${board}: inspector tabs: arrows, Home, one tab stop, a named panel`, tabs.on && tabs.stop && tabs.named && (await js(`document.activeElement?.textContent === 'SUMMARY'`)) as boolean, JSON.stringify(tabs))
    await js(`[...document.querySelectorAll('.xr-tabs button')].find(b => b.textContent === 'LAYERS').click()`)
    await waitFor(`!!document.querySelector('.xr-panel .xr-layers li')`, 3000)
    const panel = await text('.xr-panel')
    check(`${board}: inspector lists layers + runtime`, /RENDERER/.test(panel) && (await count('.xr-panel .xr-layers li')) > 0, `${await count('.xr-panel .xr-layers li')} layers${/RENDERER/.test(panel) ? '' : '; no RENDERER in: ' + panel.slice(0, 120)}`)
    await shot(`0${i}-xray-${board}`)
    if (board === 'henry') {
      // solo / mute change the card; un-muting brings the exact frame back
      const muteSig0 = await cardSig(target)
      await js(`document.querySelector('.xr-panel .xr-layers li:last-child button[aria-label^="Solo"]').click()`); await sleep(700)
      const soloSig = await cardSig(target)
      check('solo a layer changes the card', soloSig !== muteSig0, `${muteSig0} → ${soloSig}`)
      await js(`document.querySelector('.xr-panel .xr-layers li:last-child button[aria-label^="Solo"]').click()`); await sleep(900)
      for (const tab of ['DATA', 'DESCRIBE', 'SPEC']) {
        await js(`[...document.querySelectorAll('.xr-tabs button')].find(b => b.textContent === '${tab}').click()`); await sleep(tab === 'SPEC' ? 900 : 200)
        const body = await text('.xr-tabpanel')
        // DATA is a key/value table (a card with two short keys, like settings' bluetooth/sound, is under 20 characters) or the "no data keys" note
        const ok = tab === 'DATA' ? (await count('.xr-tabpanel .xr-data tr')) > 0 || /No data keys/.test(body) : body.length > 20
        check(`inspector ${tab.toLowerCase()} tab has content`, ok, body.slice(0, 80).replace(/\s+/g, ' '))
      }
      await shot('01b-xray-spec')
    }
    await key('x', 8)
    await waitFor(`document.querySelectorAll('.xr-overlay').length === 0`, 3000)
    await sleep(900)
    const after = await cardSig(target)
    check(`${board}: x-ray off leaves no overlay${board === 'henry' ? ' and the same pixels' : ''}`, (await count('.xr-overlay')) === 0 && (board !== 'henry' || after === before), board === 'henry' ? `${before} vs ${after}` : '')
  }

  }
  // ── per-card X while hovering
  if (run('card')) {
  await open('?board=metro'); await sleep(1500)
  const p = await cardPoint('.board-view .dot-slot:nth-child(2) > [data-xr-key]')
  await move(p.x, p.y); await sleep(150)
  await key('x')
  // the overlay is a lazy chunk on a fresh page: wait for it
  await waitFor(`document.querySelectorAll('.xr-overlay').length > 0`, 4000)
  check('X on a hovered card x-rays only that card', (await count('.xr-overlay')) === 1 && (await count('.board-view .dot-slot:nth-child(2) > [data-xr-key] .xr-overlay')) === 1, `${await count('.xr-overlay')} overlays`)
  await key('x')
  check('X again turns it off', (await count('.xr-overlay')) === 0)

  }
  // ── time machine
  if (run('time')) {
  // main-thread sampling: a seek redraws in the same animation frame (a loaded worker can answer seconds late)
  await open('?board=levels', 'xray,-worker'); await sleep(1500)
  await key('t', 0, 200)
  check('T freezes the clock and shows the time machine', await waitFor(`!!document.querySelector('.xr-time')`, 2000))
  await js(`(() => { const el = document.querySelector('.xr-time input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 5); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  // the seeked frame can land a few hundred ms late on a loaded machine (worker round trip): wait until it settles
  const settled = async (sel: string) => { let prev = await cardSig(sel); for (let i = 0; i < 15; i++) { await sleep(300); const s = await cardSig(sel); if (s === prev) return s; prev = s } return prev }
  const sigA = await settled('.board-view [data-card-id="lv-corridor"]')
  await sleep(1000)
  const sigB = await cardSig('.board-view [data-card-id="lv-corridor"]')
  const tShown = await text('.xr-time-t')
  check('scrubbing sets board time and the frame holds still', /T = 5\.00s/.test(tShown) && sigA === sigB, `${tShown}; frame ${sigA === sigB ? 'still' : 'moving'} ${sigA} ${sigB}`)
  await js(`(() => { const el = document.querySelector('.xr-time input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 9.5); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const sigC = await settled('.board-view [data-card-id="lv-corridor"]')
  check('scrubbing to another t redraws animated cards', sigC !== sigB, `${sigB} → ${sigC}`)
  await shot('04-time-machine')
  await js(`document.activeElement?.blur()`)
  await key(' ')
  check('Space resumes', !(await js(`!!document.querySelector('.xr-time')`)))

  }
  // ── hold T, then the window loses focus (docs/STATE-MACHINES.md A8.1): T let go in another window sends no keyup
  // here, so the blur has to end the hold, or every pointer move keeps scrubbing the frozen clock
  if (run('holdt')) {
  await open('?board=levels', 'xray,-worker'); await sleep(1200)
  const tKey = { key: 't', code: 'KeyT', windowsVirtualKeyCode: 84 }
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...tKey, text: 't' })
  await waitFor(`!!document.querySelector('.xr-time')`, 2000)
  await move(600, 500); await sleep(120)
  const t0 = await text('.xr-time-t')
  await move(800, 500); await sleep(250)
  const held = await text('.xr-time-t')
  check('hold T and move the pointer: it scrubs the clock', held !== t0, `${t0} → ${held}`)
  await js(`(dispatchEvent(new Event('blur')), 1)`)
  await move(600, 500); await sleep(120); await move(1100, 500); await sleep(250)
  const after = await text('.xr-time-t')
  check('hold T, the window loses focus: the pointer no longer scrubs', after === held, `${held} → ${after}`)
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...tKey })
  await js(`document.activeElement?.blur()`)
  await key(' ')
  }
  // ── SHARE on the card page (A9.1): a press that ends off the button (no click) leaves no PNG for a later keyboard SHARE
  if (run('share')) {
  // a Web Share stand-in (headless Linux Chrome has none): it records each shared PNG as `bytes:hash` and keeps the last
  // one as a data URL, saved as `share-card.png` (the card export's frame, for before/after shots)
  const stub = (await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `window.__shared=[];navigator.canShare=()=>true;navigator.share=async d=>{const f=d.files&&d.files[0];if(!f){window.__shared.push('link');return}const fr=new FileReader();fr.onload=()=>{window.__sharedPng=fr.result};fr.readAsDataURL(f);const b=new Uint8Array(await f.arrayBuffer());let h=0;for(let i=0;i<b.length;i++)h=(h*31+b[i])>>>0;window.__shared.push(b.length+':'+h)}` })).result.identifier
  // SHARE shows on touch only (a coarse pointer, read when the page mounts): load the page as a touch device, then
  // drive it with the mouse
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await open('widget/settings/'); await sleep(1200)
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: false })
  const btn = await js(`(() => { const b = document.querySelector('.wp-actions button[aria-label="Share"]'); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`) as { x: number; y: number } | null
  check('card page: SHARE shows where Web Share exists', !!btn)
  if (btn) {
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x: btn.x, y: btn.y, button: 'left', clickCount: 1 })
    await move(btn.x, btn.y + 240)
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x: btn.x, y: btn.y + 240, button: 'left', clickCount: 1 })
    await sleep(300)
    await js(`(window.dot480.setTheme({ accent: 'cobalt' }), 1)`)
    await waitFor(`document.documentElement.dataset.accent === 'cobalt'`, 3000); await sleep(400)
    await js(`(document.querySelector('.wp-actions button[aria-label="Share"]').focus(), 1)`)
    await key(' ')
    await waitFor(`window.__shared.length === 1`, 8000)
    await key(' ')
    await waitFor(`window.__shared.length === 2`, 8000)
    const shared = await js(`window.__shared`) as string[]
    const png = await js(`window.__sharedPng ?? null`) as string | null
    if (png?.startsWith('data:image/png;base64,')) writeFileSync(join(out, 'share-card.png'), Buffer.from(png.slice(22), 'base64'))
    check('card page: a keyboard SHARE after a cancelled press shares the card as it is now (theme changed in between)',
      shared.length === 2 && shared[0] !== 'link' && shared[0] === shared[1], shared.join(' vs '))
    await js(`(window.dot480.setTheme({ accent: 'signal' }), 1)`)
  }
  await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: stub })
  }
  // ── ⌘K palette
  if (run('palette')) {
  if (!(await js(`!!document.querySelector('.shell')`))) { await open('?board=henry'); await sleep(800) }
  const reopen = async () => { await key('Escape'); await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 2000) }
  const rows = () => js(`[...document.querySelectorAll('.pal-item .pal-text')].map(t => t.textContent)`) as Promise<string[]>
  await key('k', 2)
  check('Ctrl-K opens the palette, focus in the combobox', await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 2000))
  check('palette opens in the top layer and locks page scroll without making the page inert (#706)',
    await waitFor(`!!document.querySelector('.top-layer:popover-open dialog.pal-backdrop[open][aria-modal="true"]') && !document.querySelector('dialog.pal-backdrop:modal') && document.documentElement.hasAttribute('data-scroll-lock')`, 2000))
  // #41: boards and places come first on a mouse too; renderer, worker and fps rows only in Pro; one label for the essay;
  // the dock has no shell button, so the palette must still offer the shell
  // #724: the categories head the list, the boards follow
  const heads0 = await js(`[...document.querySelectorAll('.pal-head')].slice(0, 2).map(h => h.textContent).join(' / ')`) as string
  check('palette opens on the categories, then the boards (every pointer)', heads0 === 'Categories / Boards', heads0)
  // #682: a heading names each group (the empty query lists 60 rows: the boards, then the pages), each option has one name (its visitor label), counts are quiet text, no grab
  // handle on a desktop, and the arrows still move the active row across the groups
  const shape = await js(`(() => {
    const out = [], list = document.querySelector('.pal [role=listbox]'), groups = [...list.querySelectorAll('[role=group]')]
    const heads = groups.map(g => document.getElementById(g.getAttribute('aria-labelledby'))?.textContent ?? '')
    if (groups.length < 2 || heads.some(h => !h) || new Set(heads).size !== heads.length) out.push('groups ' + heads.join('/'))
    for (const o of list.querySelectorAll('[role=option]:not(.pal-empty)')) {
      const names = o.querySelectorAll('.pal-text'), name = names[0]?.textContent ?? ''
      // the name is the row's text: everything else in it is aria-hidden (and describes it)
      const extra = [...o.children].flatMap(c => c.classList.contains('pal-main') ? [...c.children] : [c]).filter(c => c !== names[0] && c.getAttribute('aria-hidden') !== 'true')
      if (names.length !== 1 || extra.length || !o.closest('[role=group]')) out.push('name ' + o.id)
      else if (/ · /.test(name) && o.closest('[role=group]') === groups[0]) out.push('two names: ' + name)
    }
    if (list.querySelector('.pal-group, .pal-meta kbd, kbd.pal-meta')) out.push('a type column or a count keycap')
    if (getComputedStyle(document.querySelector('.pal-grab')).display !== 'none') out.push('grab handle shown')
    return out.join('; ')
  })()`) as string
  check('palette: a heading per group, one name per option, no type column, no desktop grab handle (#682)', !shape, shape)
  const active = () => js(`(() => { const id = document.activeElement?.getAttribute('aria-activedescendant'); const o = id && document.getElementById(id); return o?.getAttribute('aria-selected') === 'true' && o.classList.contains('pal-item--sel') ? [...document.querySelectorAll('.pal [role=option]')].indexOf(o) : -1 })()`) as Promise<number>
  const a0 = await active(); await key('ArrowDown'); const a1 = await active(); await key('ArrowUp'); const a2 = await active()
  check('palette: ↓ and ↑ move the active row (aria-activedescendant, aria-selected)', a0 === 0 && a1 === 1 && a2 === 0, `${a0} → ${a1} → ${a2}`)
  // past the boards into the next group: the active row crosses the heading
  await key('PageDown'); for (let i = 0; i < 6 && (await js(`document.querySelector('.pal-item--sel')?.closest('[role=group]') === document.querySelector('.pal [role=group]')`)); i++) await key('PageDown')
  check('palette: the arrows cross from one group into the next', !(await js(`document.querySelector('.pal-item--sel')?.closest('[role=group]') === document.querySelector('.pal [role=group]')`)), await text('.pal-item--sel .pal-text'))
  // axe on the open palette only (the page behind is inert): serious or critical findings fail
  await cdp('Runtime.evaluate', { expression: readFileSync('node_modules/axe-core/axe.min.js', 'utf8') })
  const axe = await js(`axe.run(document.querySelector('.pal-backdrop'), { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
    .then(r => r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id + ' (' + v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ') + ')').join('; '))`) as string
  check('palette: axe finds nothing serious or critical in the open menu', !axe, axe)
  await shot('05-palette-groups')
  // #726: an arrow pressed before the full list has mounted (the first frame shows one row) still moves the active row.
  // Ctrl K and the arrow go in one page turn, so the arrow lands while only that first row is in
  await key('Escape')
  const early = await js(`(async () => {
    const down = (key, mods = {}) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))
    down('k', { ctrlKey: true })
    for (let i = 0; i < 4; i++) await Promise.resolve()
    if (document.activeElement !== document.querySelector('.pal input')) return 'the input has no focus'
    const firstFrame = !document.querySelector('.pal-foot')
    down('ArrowDown')
    return firstFrame ? 'first frame' : 'the full list was already in'
  })()`) as string
  await sleep(300)
  const earlyRow = await active()
  check('palette: ArrowDown pressed before the full list mounts moves to the second row (#726)', early === 'first frame' && earlyRow === 1, `${early}, active row ${earlyRow}`)
  await reopen()
  await typeText('renderer')
  check('palette lists no renderer, worker or fps rows outside Pro', !(await rows()).some(t => /^Renderer:|fps meter/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await reopen(); await typeText('essay')
  check('palette: "essay" ranks HOW IT WORKS first', (await text('.pal-item--sel .pal-text')) === 'HOW IT WORKS', await text('.pal-item--sel .pal-text'))
  await reopen(); await typeText('shell')
  check('palette offers the dot shell; the dock has no shell button', /Open the dot shell/.test(await text('.pal-item--sel')) && !(await js(`[...document.querySelectorAll('.pal-dock button')].some(b => b.textContent === '>_')`)), await text('.pal-item--sel'))
  await reopen()
  await typeText('queen')
  // cards join the search once the lazy board chunks load
  // the raw id is searchable, but the row shows it only in Pro (#35): the queen is Level 07 on LEVELS
  await waitFor(`(document.querySelector('.pal-item--sel')?.textContent ?? '').includes('Level 07')`, 8000)
  const first = await text('.pal-item--sel'), aria = await js(`(() => { const i = document.activeElement; return i.getAttribute('aria-activedescendant') === document.querySelector('[role=option][aria-selected=true]')?.id && i.getAttribute('aria-expanded') === 'true' && !!document.getElementById(i.getAttribute('aria-controls')) })()`)
  check('palette fuzzy-finds a card by its id, shown without the id outside Pro; ARIA combobox wiring holds', /Level 07/.test(first) && !/lv-queen/.test(first) && aria, first)
  await shot('05-palette')
  await open('?board=henry'); await sleep(1200)
  // a fresh page: wait for the palette input to take focus before typing (the layer and its panels load lazily)
  await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('levels')
  await key('ArrowDown'); await key('ArrowUp')
  const pick = `${await text('.pal-item--sel')} (query "${await js(`document.querySelector('.pal input')?.value ?? ''`)}")`
  await key('Enter')
  const opened = await waitFor(`document.querySelector('.board-tabs .selected')?.textContent === 'LEVELS'`, 4000)
  check('palette search + Enter opens a board', opened && (await count('.pal')) === 0, pick)
  await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('xray every')
  await waitFor(`/x-ray/i.test(document.querySelector('.pal-item--sel')?.textContent ?? '')`, 4000)
  await key('Enter')
  check('palette action toggles x-ray', await waitFor(`document.querySelectorAll('.xr-overlay').length > 0`, 5000))
  await key('x', 8); await waitFor(`document.querySelectorAll('.xr-overlay').length === 0`, 4000)

  // #726: the command button keeps the hovered card, as Ctrl K does: its copy-link row is listed
  const hoverId = await js(`document.querySelector('.board-view [data-card-id]')?.dataset.cardId ?? ''`) as string
  const over = await cardPoint(`.board-view [data-card-id="${hoverId}"]`)
  await move(over.x, over.y); await sleep(150)
  const cmdBtn = await centre('.pal-dock button[aria-keyshortcuts^="Meta+K"]')
  if (cmdBtn) { await move(cmdBtn.x, cmdBtn.y); await press(cmdBtn.x, cmdBtn.y) }
  await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('copy deep link')
  const linkRows = await rows()
  check('palette: opened from the command button, it lists the hovered card\'s own actions (#726)', !!hoverId && linkRows.includes(`Copy deep link to ${hoverId}`), `${hoverId}: ${linkRows.slice(0, 4).join(' | ')}`)
  await key('Escape')

  // #726: a palette opened before its chunk has loaded keeps the typed query when the layer renders again (a toast,
  // TIME). The palette's chunk is held at the network until Ctrl K has opened the menu, so the open is truly cold
  const paused: string[] = []
  const onPause = (e: { data: unknown }) => { const m = JSON.parse(String(e.data)); if (m.method === 'Fetch.requestPaused') paused.push(m.params.requestId) }
  ws.addEventListener('message', onPause)
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/assets/Palette-*' }] })
  await open('?board=henry')
  await waitFor(`!!document.querySelector('.pal-dock:not(.dock-ghost)')`, 10000)
  await key('k', 2)
  for (let i = 0; i < 30 && !paused.length; i++) await sleep(100)
  const cold = paused.length > 0 && !(await js(`!!document.querySelector('.pal input')`))
  for (const id of paused.splice(0)) await cdp('Fetch.continueRequest', { requestId: id })
  await cdp('Fetch.disable'); await cdp('Network.setCacheDisabled', { cacheDisabled: false })
  ws.removeEventListener('message', onPause)
  await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 6000); await typeText('lev')
  await js(`(document.querySelector('.pal-dock [aria-keyshortcuts="T"]').click(), 1)`); await sleep(400)
  const kept = await js(`document.querySelector('.pal input')?.value ?? null`) as string | null
  check('palette: typing in a cold-opened palette survives the layer rendering again (#726)', cold && kept === 'lev', `cold=${cold} query=${JSON.stringify(kept)}`)
  await js(`(document.querySelector('.pal-dock [aria-keyshortcuts="T"]').click(), 1)`)
  await key('Escape')
  }
  // ── the ? help sheet and the Pro switch (#35)
  if (run('help')) {
  await open('?board=henry'); await sleep(1200)
  await js(`(localStorage.removeItem('dot480:pro'), 1)`)
  const sheet = 'dialog.help-sheet', sw = `${sheet} .tool-pro[role=switch]`
  await key('?', 8)
  check('? opens the help sheet, focus inside it', await waitFor(`!!document.querySelector('${sheet}[open]') && document.querySelector('${sheet}').contains(document.activeElement)`, 4000))
  const helpTop = await waitFor(`!!document.querySelector('.top-layer:popover-open ${sheet}[open][aria-modal="true"]') && !document.querySelector('${sheet}:modal')`, 2000)
  await key('Tab', 8)
  const helpWrapped = await js(`document.querySelector('${sheet}')?.contains(document.activeElement) ?? false`) as boolean
  check('help sheet opens in the top layer and traps Shift+Tab inside (#706)', helpTop && helpWrapped, `top=${helpTop} wrapped=${helpWrapped}`)
  const listed = await js(`[...document.querySelectorAll('${sheet} .about-keys dd')].map(d => d.textContent)`) as string[]
  const missing = [...SHORTCUTS, ...SHELL_KEYS, ...URL_PARAMS].filter(r => !listed.includes(r.does)).map(r => r.keys)
  check('the help sheet lists every key and URL in the registry (src/site/shortcuts.ts)', listed.length > 0 && !missing.length, missing.length ? `missing ${missing.join(', ')}` : `${listed.length} rows`)
  check('the Pro switch starts off', (await js(`document.querySelector('${sw}')?.getAttribute('aria-checked')`)) === 'false')
  await js(`(document.querySelector('${sw}').focus(), 1)`); await key(' ')
  check('Space on the Pro switch turns Pro on and stores it; the sheet stays open',
    await waitFor(`document.querySelector('${sw}')?.getAttribute('aria-checked') === 'true' && localStorage.getItem('dot480:pro') === 'on'`, 2000), String(await js(`localStorage.getItem('dot480:pro')`)))
  await shot('07-help-pro')
  await key('Escape')
  check('Escape closes the help sheet', await waitFor(`!document.querySelector('${sheet}')`, 2000))
  const rows = () => js(`[...document.querySelectorAll('.pal-item .pal-text')].map(t => t.textContent)`) as Promise<string[]>
  const search = async (q: string) => { await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText(q) }
  await search('renderer')
  check('Pro: the palette lists the renderer rows', (await rows()).some(t => /^Renderer:/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await key('Escape'); await search('queen')
  check('Pro: a card row shows its raw id', await waitFor(`(document.querySelector('.pal-item--sel')?.textContent ?? '').includes('lv-queen')`, 8000), await text('.pal-item--sel'))
  await key('Escape')
  // the dock's help button opens the same sheet; the switch turns Pro back off
  await js(`(document.querySelector('.pal-dock .dock-help').click(), 1)`)
  check('the dock help button opens the help sheet', await waitFor(`!!document.querySelector('${sheet}[open]')`, 4000))
  await js(`(document.querySelector('${sw}').click(), 1)`)
  check('the Pro switch turns Pro off', await waitFor(`document.querySelector('${sw}')?.getAttribute('aria-checked') === 'false' && localStorage.getItem('dot480:pro') === null`, 2000))
  await key('Escape'); await search('renderer')
  check('Pro off: the palette hides the renderer rows again', !(await rows()).some(t => /^Renderer:/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await key('Escape')
  // #726: a tap on the empty space above the panel closes the sheet
  await js(`(document.querySelector('.pal-dock .dock-help').click(), 1)`)
  await waitFor(`(() => { const d = document.querySelector('${sheet}.sheet--ready'); return !!d && d.scrollTop >= d.scrollHeight - d.clientHeight - 2 })()`, 4000)
  const restAt = await js(`(() => { const r = document.querySelector('${sheet} .sheet-panel').getBoundingClientRect(); return { x: Math.round(innerWidth / 2), y: Math.max(4, Math.round(r.top / 2)) } })()`) as { x: number; y: number }
  const restHit = await js(`document.elementFromPoint(${restAt.x}, ${restAt.y})?.className ?? ''`) as string
  await press(restAt.x, restAt.y)
  check('a tap above the help panel closes the sheet (#726)', await waitFor(`!document.querySelector('${sheet}')`, 2000), `tapped ${restHit} at ${restAt.x},${restAt.y}`)
  // #726: Back pressed while help is still opening closes it, and the page stays. Back goes in once React has rendered
  // the sheet (its microtask) but before the first frame, the window where a deferred history entry was still missing
  await sleep(300)
  const opening = await js(`(async () => {
    window.__c10Stay = 1
    document.querySelector('.pal-dock .dock-help').click()
    // one timer turn: after React's render and effects, still ahead of the timer a deferred entry queues in the first frame
    await new Promise(r => setTimeout(r, 0))
    const shown = !!document.querySelector('${sheet}')
    history.back()
    return shown
  })()`).catch(() => false)
  await sleep(600)
  const stayed = await js(`window.__c10Stay === 1 && !document.querySelector('${sheet}')`).catch(() => false)
  check('Back right after opening help closes it and stays on the page (#726)', opening === true && stayed === true, `sheet rendered before Back: ${opening}, ${String(await js('location.href').catch(() => '?'))}`)
  }
  // ── dot shell
  if (run('shell')) {
  await key('`')
  check('` opens the dot shell', await waitFor(`!!document.querySelector('.pal-shell') && document.activeElement?.classList.contains('pal-shell-input')`, 2000))
  for (const c of ['help', 'ls', 'ls levels']) { await typeText(c); await key('Enter') }
  await sleep(500)
  await shot('06-shell')
  const live = await text('.pal-shell [aria-live]')
  check('shell prints ls output', /\d+ boards|lv-|LEVEL/i.test(live), live.slice(0, 100))
  await typeText('xray'); await key('Enter')
  check('shell xray turns x-ray on', await waitFor(`document.querySelectorAll('.xr-overlay').length > 0`, 5000))
  await typeText('xray off'); await key('Enter'); await waitFor(`document.querySelectorAll('.xr-overlay').length === 0`, 4000)
  await typeText('t 3'); await key('Enter')
  check('shell t 3 freezes at t = 3', await waitFor(`/T = 3\\.00s/.test(document.querySelector('.xr-time-t')?.textContent ?? '')`, 4000), await text('.xr-time-t'))
  await typeText('fps'); await key('Enter'); await sleep(1200)
  check('shell fps measures', /page \d+ fps/.test(await text('.pal-shell [aria-live]')), await text('.pal-shell [aria-live]'))
  await typeText('open metro'); await key('Enter')
  check('shell open <board> switches board (and resumes the clock)', await waitFor(`document.querySelector('.board-tabs .selected')?.textContent === 'METRO' && !document.querySelector('.xr-time')`, 4000))
  await shot('06b-shell-open')
  await key('Escape')
  check('Esc closes the shell', (await count('.pal-shell')) === 0)
  // #152: help, Tab completion, Ctrl+U / Ctrl+C, did-you-mean, the output log, history across reopening, focus back
  const val = () => js(`document.querySelector('.pal-shell-input')?.value ?? ''`) as Promise<string>
  const log = () => text('.pal-shell [role=log]')
  // the dock has no shell button (#41): open it with ` from the dock's ⌘K button, which takes focus back on close
  await js(`document.querySelector('.pal-dock button[aria-keyshortcuts^="Meta+K"]').focus()`)
  await key('`'); await waitFor(`document.activeElement?.classList.contains('pal-shell-input')`, 2000)
  await typeText('help'); await key('Enter'); await sleep(400)
  check('shell help is the command table', /describe <card>/.test(await log()) && /theme <system\|light\|dark>/.test(await log()))
  await shot('06c-shell-help')
  await typeText('op'); await key('Tab'); await sleep(150)
  const t1 = await val()
  // `metr` names one place (`lev` would stop at `level`: the levels board and the level-03 card share it)
  await typeText('metr'); await key('Tab')
  const t2 = await waitFor(`document.querySelector('.pal-shell-input')?.value === 'open metro '`, 4000)
  check('shell Tab completes a command, then a board', t1 === 'open ' && t2, `${t1} | ${await val()}`)
  await key('u', 2)
  check('shell Ctrl+U clears the line', (await val()) === '')
  await typeText('s'); await key('Tab'); await sleep(300)
  check('shell Tab lists the matches', /studio/.test(await log()) && (await val()) === 's')
  await shot('06d-shell-complete')
  await key('u', 2); await typeText('half typed'); await key('c', 2); await sleep(150)
  check('shell Ctrl+C cancels the line', (await val()) === '' && /half typed\^C/.test(await log()), await val())
  await typeText('opne metro'); await key('Enter'); await typeText('accent ambr'); await key('Enter'); await sleep(300)
  check('shell errors print in the shell, with did-you-mean', /opne: command not found\. did you mean open\?/.test(await log()) && /did you mean amber\?/.test(await log()), (await log()).slice(-120))
  await shot('06e-shell-didyoumean')
  await typeText('link'); await key('Enter'); await sleep(300)
  check('shell output is a log, a line per item, URLs as links', await js(`(() => { const l = document.querySelector('.pal-shell [role=log]'); return l.tagName === 'UL' && l.children.length > 20 && !!l.querySelector('a[href^="http"]') && getComputedStyle(l).userSelect !== 'none' })()`))
  const st = await js(`document.querySelector('.pal-shell [role=log]').scrollTop`) as number
  await key('PageUp'); await sleep(300)
  check('shell PgUp scrolls back', (await js(`document.querySelector('.pal-shell [role=log]').scrollTop`) as number) < st)
  await typeText('fps'); await key('Enter'); await sleep(150); await key('c', 2); await sleep(900)
  check('shell Ctrl+C stops a running command', (await js(`document.querySelector('.pal-shell [role=log]').lastElementChild?.textContent`)) === '^C', await js(`document.querySelector('.pal-shell [role=log]').lastElementChild?.textContent`))
  await typeText('dra'); await key('ArrowUp'); const up = await val(); await key('ArrowDown')
  check('shell ↑ recalls history, ↓ brings the half-typed line back', up === 'fps' && (await val()) === 'dra', `${up} | ${await val()}`)
  await key('Escape')
  check('closing the shell puts focus back on what opened it', await js(`!!document.activeElement?.getAttribute('aria-keyshortcuts')?.startsWith('Meta+K')`))
  await key('`'); await waitFor(`document.activeElement?.classList.contains('pal-shell-input')`, 2000)
  await key('ArrowUp')
  check('shell history survives reopening', (await val()) === 'fps', await val())
  await key('Escape')

  }
  // ── remix in DOTS
  if (run('remix')) {
  // MAKE asks before it adds a frame from a link (#143): press KEEP, as a visitor would
  const keepLink = async () => { if (await waitFor(`!!document.querySelector('.ed-confirm .ed-confirm-keep')`, 15000)) { await js(`document.querySelector('.ed-confirm .ed-confirm-keep').click()`); await sleep(300) } }
  // Turn X-ray on, hover `cardSel`, wait for the lazy inspector panel button to mount, then click it (no fixed sleep).
  // The inspector follows the card the pointer *enters* (XRayOverlay's pointerenter on the card body, wired once that
  // card's lazy overlay mounts). So wait for this card's own overlay, not any card's, and on each try leave the card
  // before coming back: a second move to the same point inside it fires no new pointerenter (a c10-pal flake, #589)
  // `cardSel` names one card (the first match, as cardPoint takes it), so the overlay wait looks inside that card only
  const clickXrayPanelButton = async (cardSel: string, label: string) => {
    await key('x', 8)
    const overlay = await waitFor(`!!document.querySelector(${JSON.stringify(cardSel)})?.querySelector('.xr-overlay')`, 10000)
    const hasBtn = `[...document.querySelectorAll('.xr-panel button')].some(b => b.textContent === ${JSON.stringify(label)})`
    for (let tries = 0; tries < 3; tries++) {
      const pt = await cardPoint(cardSel), off = await offCard(cardSel)
      await move(off.x, off.y)
      await move(pt.x, pt.y)
      if (await waitFor(hasBtn, 5000)) break
    }
    await js(`(() => { const b = [...document.querySelectorAll('.xr-panel button')].find(b => b.textContent === ${JSON.stringify(label)}); if (!b) throw new Error('X-ray panel button missing: ' + ${JSON.stringify(label)} + ' (card overlay ${overlay ? 'mounted' : 'never mounted'}, panel: ' + (document.querySelector('.xr-panel')?.getAttribute('aria-label') ?? 'none') + ')'); b.click() })()`)
  }
  await open('?board=ir'); await sleep(1500)
  await clickXrayPanelButton('.board-view [data-xr-key]', 'OPEN IN CODE')
  await keepLink()
  const dots = await waitFor(`!!document.querySelector('.dw-code textarea') && document.querySelector('.dw-code textarea').value.length > 10`, 15000)
  const src = await js(`document.querySelector('.dw-code textarea')?.value ?? ''`) as string
  check('remix an IR card opens DOTS with its program', dots && !/remix of/.test(src), src.slice(0, 60).replace(/\n/g, ' '))
  await shot('07-remix-ir')
  await open('?board=henry'); await sleep(1500)
  await clickXrayPanelButton('.board-view [data-xr-key]', 'OPEN IN CODE')
  await keepLink()
  await waitFor(`(document.querySelector('.dw-code textarea')?.value ?? '').includes('remix of')`, 8000)
  const stub = await js(`document.querySelector('.dw-code textarea')?.value ?? ''`) as string
  const stubErr = await text('.dw-status')
  check('remix a non-IR card opens a describe() stub that runs', /remix of/.test(stub) && !/error/i.test(stubErr), stubErr.slice(0, 80))
  await shot('07b-remix-stub')
  await open('?board=levels'); await sleep(1500)
  await clickXrayPanelButton('.board-view [data-card-id="lv-queen"]', 'OPEN IN COMPOSE')
  const studio = await waitFor(`!!document.querySelector('.ed-root') && [...document.querySelectorAll('.ed-tree-frame.within .ed-row-name')].some(b => b.textContent.includes('lv-queen'))`, 15000)
  check('Open in compose adds the card to the editor as a frame (a layer stack)', studio)
  await sleep(800)
  await shot('07c-remix-studio')

  }
  // ── the xray flag off (the default): no control anywhere, X does nothing, no palette action, no shell command
  if (run('flagsoff')) {
  await open('?board=henry', ''); await sleep(1500)
  const dock = await waitFor(`document.querySelectorAll('.pal-dock:not(.dock-ghost) button').length > 0`, 8000)
  check('flag off: no X-RAY in the dock and no ⓘ on any card', dock && await js(`![...document.querySelectorAll('.pal-dock:not(.dock-ghost) button')].some(b => b.textContent === 'X-RAY') && !document.querySelector('button[aria-label="How it works"]')`))
  const fp = await cardPoint('.board-view [data-xr-key]')
  await move(fp.x, fp.y); await sleep(150)
  await key('x'); await key('x', 8); await sleep(500)
  check('flag off: X and ⇧X do nothing', (await count('.xr-overlay')) === 0 && (await count('.xr-panel')) === 0)
  await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('xray every'); await sleep(300)
  check('flag off: the palette has no X-ray action', !(await js(`[...document.querySelectorAll('.pal-item')].some(li => /x-ray/i.test(li.textContent))`)))
  await key('Escape')
  await key('`'); await waitFor(`document.activeElement?.classList.contains('pal-shell-input')`, 2000)
  await typeText('xray'); await key('Enter'); await sleep(300)
  const said = await text('.pal-shell [aria-live]')
  check('flag off: the shell says xray: command not found', /xray: command not found/i.test(said) && (await count('.xr-overlay')) === 0, said.slice(-80))
  await key('Escape')
  // the intro line and the styles: no X-ray words, and the overlay / inspector CSS (their lazy chunks) never loads.
  // Match selectors only src/components/xray/{overlay,inspector}.css define: first-load tap.css and sheet.css name .xr-panel too
  const xrStyles = `[...document.styleSheets].some(s => { try { return [...s.cssRules].some(r => /\\.xr-(overlay|hud|tip|summary|layers|tabs)\\b/.test(r.cssText)) } catch { return false } })`
  const intro = await text('.intro-line .intro-long')
  check('flag off: the intro names no X-ray and no X-ray styles load', !!intro && !/x-ray/i.test(intro) && !(await js(xrStyles)), intro.slice(0, 120))
  // the widget page: no X-RAY pill, no X-ray item in MORE
  const slug = await js(`document.querySelector('.board-view [data-card-id]')?.dataset.cardId ?? ''`) as string
  const wpXray = `[...document.querySelectorAll('.wp-actions button, .wp-more [role=menuitem]')].some(b => /x-ray/i.test(b.textContent))`
  // the click also starts a page-side clock that stops when the menu is placed under its button (see below)
  const openMore = async () => {
    await js(`(() => { window.__morePlacedMs = undefined; const t0 = performance.now()
      const poll = () => { const m = document.querySelector('.wp-more'); if (m && /^translate/.test(m.style.transform)) window.__morePlacedMs = performance.now() - t0; else if (performance.now() - t0 < 10000) setTimeout(poll, 5) }
      document.querySelector('.wp-more-btn').click(); poll(); return 1 })()`)
    return waitFor(`!!document.querySelector('.wp-more [role=menuitem]')`, 2000)
  }
  await open(`widget/${slug}/`, ''); await waitFor(`!!document.querySelector('.wp-more-btn')`, 8000)
  check(`flag off: the widget page (${slug}) has no X-RAY pill or menu item`, await openMore() && !(await js(wpXray)) && !(await js(xrStyles)))
  // the toolbar and its menu (owner feedback on the pills): one row of 28 px buttons with no blur; MORE opens an opaque
  // menu right-aligned under its button, on screen, each row one line.
  // The menu renders at its CSS resting place (0, 0) and moves under its button once the lazy placement module
  // (src/hooks/menuWiring.ts, #539) arrives: a script click warms nothing, so on a busy runner the box was read first
  // (dx -1146, #589). Until then a visitor sees the menu in the corner, so the time from click to placed is part of the
  // check: under MORE_PLACED_MS, read only once placed (waiting up to 8 s, so a slow one prints its time)
  await waitFor(`window.__morePlacedMs !== undefined`, 8000)
  const placedMs = Math.round(await js(`window.__morePlacedMs ?? -1`) as number)
  const bar = await js(`(() => {
    const b = document.querySelector('.wp-more-btn').getBoundingClientRect(), m = document.querySelector('.wp-more'), r = m.getBoundingClientRect()
    const groups = [...document.querySelectorAll('.wp-actions .pill')], blur = el => !/^(none)?$/.test(getComputedStyle(el).backdropFilter)
    const rows = [...m.querySelectorAll('[role=menuitem]')].filter(x => x.offsetParent).map(x => Math.round(x.getBoundingClientRect().height))
    return { h: Math.round(b.height), tops: new Set(groups.map(g => Math.round(g.getBoundingClientRect().top))).size, dx: Math.round(r.right - b.right), below: r.top >= b.bottom,
      on: r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, blur: [m, ...groups].some(blur), rows: Math.max(...rows) }
  })()`) as { h: number; tops: number; dx: number; below: boolean; on: boolean; blur: boolean; rows: number }
  check('the widget toolbar is one row of 28 px buttons, no blur; MORE opens under it, right edges lined up, on screen, one line a row',
    placedMs >= 0 && placedMs <= MORE_PLACED_MS && bar.h <= 30 && bar.tops === 1 && Math.abs(bar.dx) <= 1 && bar.below && bar.on && !bar.blur && bar.rows <= 34, JSON.stringify({ placedMs, ...bar }))
  await shot('09-flagsoff-widget')
  // and with the xray flag on both come back
  await open(`widget/${slug}/`); await waitFor(`!!document.querySelector('.wp-more-btn')`, 8000)
  check('flag on: the widget page has its X-RAY pill and menu item', await openMore() && await js(`[...document.querySelectorAll('.wp-actions button')].some(b => b.textContent.includes('X-RAY')) && [...document.querySelectorAll('.wp-more [role=menuitem]')].some(b => /x-ray/i.test(b.textContent))`))
  // at 1280 with X-RAY on, the panel's toolbar is still one row, and SHARE stays off a mouse even where Web Share exists
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false })
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'navigator.share = navigator.share || (async () => {})' })
  await open(`widget/${slug}/`); await waitFor(`!!document.querySelector('.wp-more-btn')`, 8000)
  const row = await js(`(() => { const g = [...document.querySelectorAll('.wp-actions .pill')]; return { tops: new Set(g.map(x => Math.round(x.getBoundingClientRect().top))).size, xray: [...document.querySelectorAll('.wp-actions button')].some(b => b.textContent.includes('X-RAY')), share: !!document.querySelector('.wp-actions [aria-label="Share"]') } })()`) as { tops: number; xray: boolean; share: boolean }
  check('flag on, 1280: the widget toolbar is one row with X-RAY, and no SHARE on a mouse', row.tops === 1 && row.xray && !row.share, JSON.stringify(row))
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
  await open('?board=henry'); await sleep(600)
  check('flag on: the intro says press X-RAY', /X-RAY/.test(await text('.intro-line .intro-long')))
  }
  // ── Konami
  if (run('konami')) {
  await open('?board=metro'); await sleep(1200)
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) await key(k)
  check('Konami code opens the boss card', await waitFor(`!!document.querySelector('.pal-boss [data-card-id="lv-queen"]')`, 3000))
  await sleep(1400)
  await shot('08-boss')
  await key('Escape')
  check('Esc flees the boss', (await count('.pal-boss')) === 0)

  }
  const errs = logs.filter(l => !/favicon|ERR_|net::|403|font/i.test(l))
  check('no console errors or exceptions', !errs.length, errs.slice(0, 3).join(' | '))
} catch (e) {
  failures++
  console.log('✗ run aborted:', (e as Error).message)
  await shot('99-aborted').catch(() => null)
} finally {
  ws.close(); proc.kill()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* chrome may still hold it */ }
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall C10 browser checks pass')
process.exit(failures ? 1 : 0)
