/**
 * The theme picker probe's harness (scripts/site/theme-picker.ts): serves `dist/` on port 4381 with the production CSP
 * and rewrites, starts Chrome, and gives the sections the CDP calls, input, captures and the shared checks. Importing
 * it starts both (and exits early, skipped, when there is no build or no Chrome).
 */
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize } from 'node:path'
import { pageSocket, startChrome } from '../lib/chrome'

export type Box = { x: number; y: number; w: number; h: number }

const DIST = 'dist', PORT = process.env.DOT_EPHEMERAL_PORT === '1' ? 0 : (Number(process.env.PORT) || 4381)
if (!existsSync(join(DIST, 'index.html'))) { console.log('no dist/index.html (run npx vite build first): skipped'); process.exit(0) }
const vercel = JSON.parse(readFileSync('vercel.json', 'utf8')) as { headers: { headers: { key: string; value: string }[] }[]; rewrites?: { source: string; destination: string }[] }
const CSP = vercel.headers.flatMap(h => h.headers).find(h => h.key === 'Content-Security-Policy')!.value
const REWRITES = new Map((vercel.rewrites ?? []).filter(r => !r.source.includes('(')).map(r => [r.source, r.destination]))
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' }
const server = createServer((req, res) => {
  const url = (req.url ?? '/').split('?')[0]
  let file = join(DIST, normalize(decodeURIComponent(REWRITES.get(url) ?? url)).replace(/^([\\/])+/, ''))
  if (!existsSync(file) || statSync(file).isDirectory()) file = existsSync(join(file, 'index.html')) ? join(file, 'index.html') : join(DIST, 'index.html')
  res.writeHead(200, { 'Content-Type': TYPES[extname(file)] ?? 'application/octet-stream', 'Content-Security-Policy': CSP, 'Cache-Control': 'no-store' })
  res.end(readFileSync(file))
})
await new Promise<void>(r => server.listen(PORT, '127.0.0.1', r))
const base = `http://127.0.0.1:${(server.address() as { port: number }).port}`

const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!chrome) { console.log('no Chrome found (set $CHROME): skipped'); server.close(); process.exit(0) }
const { proc, port, profile } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=1280,800', 'about:blank'], 'dot-theme-picker-')
export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
const ws = new WebSocket(await pageSocket(port))
await new Promise(r => ws.addEventListener('open', r, { once: true }))
let seq = 0
const calls = new Map<number, (m: any) => void>()
export const errors: string[] = []
ws.addEventListener('message', e => {
  const m = JSON.parse(String(e.data))
  if (m.id && calls.has(m.id)) { calls.get(m.id)!(m); calls.delete(m.id) }
  if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text)
})
export const cdp = (method: string, params: Record<string, unknown> = {}) => new Promise<any>(r => { const id = ++seq; calls.set(id, r); ws.send(JSON.stringify({ id, method, params })) })
export const js = async (expression: string) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
export const waitFor = async (expr: string, ms = 8000) => { for (let i = 0; i < ms / 50; i++) { if (await js(expr).catch(() => false)) return true; await sleep(50) } return false }
let failures = 0
export const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail && !ok ? ` — ${detail}` : ''}`); if (!ok) failures++ }
/**
 * A raised layer's solid look: the shortest visible row's height, or what is wrong (a blur, a translucent fill). It
 * measures once the layer shows: opaque, laid out and, for a menu button's menu, placed (useMenuButton holds a menu
 * see-through until its placement module has moved it, #598, #605). A layer that never shows is measured as it is.
 */
const shows = (sel: string) => `(() => { const el = document.querySelector(${JSON.stringify(sel)}), r = el?.getBoundingClientRect(); return !!el && getComputedStyle(el).opacity === '1' && r.width > 0 && r.height > 0 && (el.getAttribute('role') !== 'menu' || el.style.transform.startsWith('translate')) })()`
export const solid = async (sel: string, rows: string) => {
  await waitFor(shows(sel), 3000)
  return js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return 'missing'; const cs = getComputedStyle(el), h = Math.min(...[...el.querySelectorAll(${JSON.stringify(rows)})].filter(r => r.offsetParent).map(r => r.getBoundingClientRect().height)); return /^(none)?$/.test(cs.backdropFilter) && cs.backgroundColor.startsWith('rgb(') ? h : 'blur ' + cs.backdropFilter + ' ' + cs.backgroundColor })()`)
}

// before any page script: record view transitions (and where the wipe starts) and copied text
await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `(() => {
  window.__vt = []; window.__copied = []; window.__ev = []
  // boundary events, to explain a popover that closes on its own
  for (const t of ['pointerout', 'pointerover', 'pointerdown', 'focusout']) document.addEventListener(t, e => window.__ev.push([Math.round(performance.now()), t, e.target?.className?.baseVal ?? e.target?.className ?? e.target?.nodeName, document.documentElement.classList.contains('theme-wipe')].join(' ')), true)
  const real = document.startViewTransition && document.startViewTransition.bind(document)
  if (real) document.startViewTransition = cb => {
    const s = document.documentElement.style, e = { x: parseFloat(s.getPropertyValue('--wipe-x')), y: parseFloat(s.getPropertyValue('--wipe-y')), wipe: document.documentElement.classList.contains('theme-wipe'), ran: '' }
    window.__vt.push(e)
    const t = real(cb)
    // 'ran': the pseudo-elements were built and the mask animation ran (not skipped)
    // with window.__hold set, the wipe is paused on its first frame (window.__held), so the probe can step through it
    t.ready.then(() => { const a = document.getAnimations().find(a => a.animationName === 'theme-wipe'); e.ran = a ? 'wipe' : 'no-wipe-animation'; if (a && window.__hold) { a.pause(); window.__held = a } }, err => { e.ran = 'skipped: ' + err.name })
    return t
  }
  if (navigator.clipboard) navigator.clipboard.writeText = t => { window.__copied.push(t); return Promise.resolve() }
})()` })
await cdp('Page.enable'); await cdp('Runtime.enable')

export const html = (k: 'scheme' | 'accent') => js(`document.documentElement.dataset.${k}`) as Promise<string>
export const centreOf = async (sel: string) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height } })()`) as Promise<{ x: number; y: number; w: number; h: number } | null>
export const move = (x: number, y: number) => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, pointerType: 'mouse' })
/** The mouse along a straight line in 12 moves, 16 ms apart. */
export const glide = async (x0: number, y0: number, x1: number, y1: number) => { for (let i = 1; i <= 12; i++) { await move(x0 + (x1 - x0) * i / 12, y0 + (y1 - y0) * i / 12); await sleep(16) } }
export const click = async (x: number, y: number) => { await move(x, y); await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 }); await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 }) }
export const tap = async (x: number, y: number) => { await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(30); await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }) }
// Enter carries its text, so a focused button activates as with a real key
export const key = (k: string, code: string, vk: number, modifiers = 0) => cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: k, code, windowsVirtualKeyCode: vk, modifiers, ...(k === 'Enter' ? { text: String.fromCharCode(13) } : {}) }).then(() => cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: k, code, windowsVirtualKeyCode: vk, modifiers }))
export const stored = () => js(`localStorage.getItem('dot480:theme')`) as Promise<string | null>
export const open = async (path: string, { os = 'dark', reduce = false, phone = false, keep = false, more = false } = {}) => {
  await cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: os }, { name: 'prefers-reduced-motion', value: reduce ? 'reduce' : 'no-preference' }, { name: 'prefers-contrast', value: more ? 'more' : 'no-preference' }] })
  await cdp('Emulation.setDeviceMetricsOverride', phone ? { width: 390, height: 844, deviceScaleFactor: 1, mobile: true } : { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false })
  await cdp('Emulation.setTouchEmulationEnabled', phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
  if (!keep) { await cdp('Page.navigate', { url: base + '/' }); await waitFor('document.readyState === "complete"'); await js(`localStorage.removeItem('dot480:theme'); localStorage.removeItem('dot480:share-theme'); localStorage.removeItem('dot480:cards'); localStorage.removeItem('dot480:motion'); localStorage.setItem('dot480:intro', 'off')`) }
  await cdp('Page.navigate', { url: base + path })
  await waitFor('document.readyState === "complete"')
  // the command layer (dock, sheets, ⌘K) mounts once the page is idle
  await waitFor(phone ? '!!document.querySelector(".tabbar")' : '!!document.querySelector(".pal-dock:not(.dock-ghost)") && !!document.querySelector(".theme-menu-btn")', 10000)
  await move(5, 790)
}
/** A viewport capture to look at: `.snapshots/t5/<name>.png`. */
export const shot = async (name: string) => {
  const r = await cdp('Page.captureScreenshot', { format: 'png' })
  if (r.result?.data) { mkdirSync(join('.snapshots', 't5'), { recursive: true }); writeFileSync(join('.snapshots', 't5', `${name}.png`), Buffer.from(r.result.data, 'base64')) }
}
/** Holds the running wipe at 20% and 45% of its time and captures each (`<name>-20.png`, `<name>-45.png`), then lets it finish. */
// (arm it with `window.__hold = true` before the pick)
export const holdWipe = async (name: string) => {
  check(`${name}: the wipe was held on its first frame`, await waitFor('!!window.__held', 3000))
  for (const f of [0.2, 0.45]) {
    await js(`(() => { const a = window.__held; if (a) a.currentTime = a.effect.getTiming().duration * ${f} })()`)
    await sleep(120); await shot(`${name}-${Math.round(f * 100)}`)
    const m = await js(`(() => { const c = getComputedStyle(document.documentElement, '::view-transition-new(root)'); return { layers: (c.maskImage.match(/radial-gradient/g) || []).length, wipe: c.getPropertyValue('--wipe'), f: c.getPropertyValue('--wipe-f'), mask: c.maskImage.slice(0, 160), vt: window.__vt.length, last: window.__vt.at(-1), cls: document.documentElement.className, anims: document.getAnimations().map(a => a.animationName + ':' + a.playState) } })()`) as { layers: number; wipe: string; f: string; mask: string }
    check(`${name} at ${f * 100}%: the mask resolves (7 layers, the front part-way)`, m.layers === 7 && +m.wipe > 0 && +m.wipe < 1, JSON.stringify(m))
  }
  await js(`window.__hold = false; window.__held?.play(); window.__held = null`)
}
export const vts = () => js('window.__vt.length') as Promise<number>

/**
 * ⌘K, then `text` in its input; waits for the filter to land (the input holds `text`, the highlighted row matches
 * `first`) instead of a fixed pause, so a busy runner can't press Enter on the unfiltered list (#224).
 */
export const palette = async (text: string, first: RegExp) => {
  await key('k', 'KeyK', 75, 2)
  if (!await waitFor('document.activeElement === document.querySelector(".pal input")', 4000)) return false
  await cdp('Input.insertText', { text })
  return waitFor(`document.querySelector('.pal input')?.value === ${JSON.stringify(text)} && ${first}.test(document.querySelector('.pal-item--sel')?.textContent ?? '')`, 4000)
}
/** The link ⌘K "Copy deep link" copies: waits for the clipboard write, not a fixed time. */
export const copyLink = async () => {
  const n = await js('window.__copied.length') as number
  const ready = await palette('copy deep link to this view', /Copy deep link to this view/)
  await key('Enter', 'Enter', 13)
  if (!await waitFor(`window.__copied.length > ${n}`, 4000)) console.log(`  copyLink: nothing copied (palette ready ${ready}, open ${await js('!!document.querySelector(".pal")')})`)
  return js('window.__copied.length > ' + n + ' ? window.__copied.at(-1) : undefined') as Promise<string | undefined>
}
/** How many cards the first row of the board grid holds. */
export const firstRow = `(() => { const ys = [...document.querySelectorAll('.board-grid > .dot-slot > .dot-card')].map(c => Math.round(c.getBoundingClientRect().top)); return ys.filter(y => y === ys[0]).length })()`

/** Closes the page, Chrome and the server, and removes the profile. */
export const close = async () => {
  ws.close(); proc.kill(); server.close()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* Chrome may still hold files */ }
}
/** Prints the tally and exits 1 when a check failed. */
export const report = () => {
  console.log(failures ? `${failures} check(s) failed` : 'all checks passed')
  process.exit(failures ? 1 : 0)
}
