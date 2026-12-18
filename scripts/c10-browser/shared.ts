/**
 * Shared state and page helpers for the C10 browser probe (scripts/c10-browser.ts and its sections in this folder):
 * the CDP socket and its call plumbing, the check tally, the page helpers (keys, pointer, card points and signatures)
 * and `open`, which loads a page with release flags saved before any page script runs.
 */
import { writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ChildProcess } from 'node:child_process'
import { beginWait, pageSocket } from '../lib/chrome'

export const sleep = (ms: number) => new Promise(r => setTimeout(r, ms))
/** The site under test and the screenshot folder. The entry sets them once, before any section runs. */
export let base = ''
export let out = ''
/** The page's CDP socket, open once `connect` returns. */
export let ws: WebSocket
let seq = 0
const calls = new Map<number, { done: (m: any) => void; fail: (e: Error) => void }>()
export const logs: string[] = []
let closed: Error | null = null
const drop = (why: string) => { closed ??= new Error(why); for (const c of calls.values()) c.fail(closed); calls.clear() }

/** Opens the CDP socket to Chrome's first page and wires the console and exception log. */
export async function connect(url: string, dir: string, proc: ChildProcess, port: string): Promise<void> {
  base = url; out = dir
  ws = new WebSocket(await pageSocket(port))
  {
    const endOpen = beginWait('CDP WebSocket open')
    await new Promise(r => ws.addEventListener('open', r, { once: true }))
    endOpen()
  }
  ws.addEventListener('close', () => drop('CDP socket closed (Chrome exited or crashed)'))
  ws.addEventListener('error', () => drop('CDP socket error'))
  proc.on('exit', () => drop('Chrome exited'))
  ws.addEventListener('message', e => {
    const m = JSON.parse(String(e.data))
    if (m.id && calls.has(m.id)) { calls.get(m.id)!.done(m); calls.delete(m.id) }
    if (m.method === 'Runtime.exceptionThrown') logs.push(`exception: ${m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text}`)
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(`console.error: ${m.params.args.map((a: any) => a.value ?? a.description).join(' ')}`)
  })
}

const brief = (s: string, max = 90) => { const t = s.replace(/\s+/g, ' ').trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t }
export const cdp = (method: string, params: Record<string, unknown> = {}, timeoutMs = 60_000) => new Promise<any>((resolve, reject) => {
  if (closed) { reject(closed); return }
  const id = ++seq
  const label = method === 'Runtime.evaluate' && typeof params.expression === 'string' ? `js(${brief(params.expression)})` : `CDP ${method}`
  const endWait = beginWait(label)
  const timer = setTimeout(() => { calls.delete(id); endWait(); reject(new Error(`CDP ${method} timed out after ${timeoutMs} ms`)) }, timeoutMs)
  calls.set(id, { done: m => { clearTimeout(timer); endWait(); resolve(m) }, fail: e => { clearTimeout(timer); endWait(); reject(e) } })
  ws.send(JSON.stringify({ id, method, params }))
})
export const js = async (expression: string, timeoutMs = 60_000) => {
  const r = await cdp('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true }, timeoutMs)
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? 'eval failed')
  return r.result?.result?.value
}
export let failures = 0
/** Counts a failure `check` didn't print (the run aborted). */
export const addFailure = () => { failures++ }
export const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
export const shot = async (name: string) => { const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(join(out, `${name}.png`), Buffer.from(r.result.data, 'base64')) }
export const waitFor = async (expr: string, ms = 8000) => {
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
export const count = (sel: string) => js(`document.querySelectorAll(${JSON.stringify(sel)}).length`) as Promise<number>
export const text = (sel: string) => js(`document.querySelector(${JSON.stringify(sel)})?.textContent ?? ''`) as Promise<string>
const KEYS: Record<string, { code: string; vk: number }> = { ' ': { code: 'Space', vk: 32 }, Enter: { code: 'Enter', vk: 13 }, Escape: { code: 'Escape', vk: 27 }, '`': { code: 'Backquote', vk: 192 }, ArrowUp: { code: 'ArrowUp', vk: 38 }, ArrowDown: { code: 'ArrowDown', vk: 40 }, ArrowLeft: { code: 'ArrowLeft', vk: 37 }, ArrowRight: { code: 'ArrowRight', vk: 39 }, Tab: { code: 'Tab', vk: 9 }, PageUp: { code: 'PageUp', vk: 33 }, PageDown: { code: 'PageDown', vk: 34 }, Home: { code: 'Home', vk: 36 }, '?': { code: 'Slash', vk: 191 } }
/** A real key press (keyDown + keyUp). `mods`: 2 ctrl, 8 shift. */
export async function key(k: string, mods = 0, holdMs = 0) {
  const known = KEYS[k], ch = k.length === 1 ? k : ''
  const desc = { key: mods & 8 && ch ? ch.toUpperCase() : k, code: known?.code ?? `Key${k.toUpperCase()}`, windowsVirtualKeyCode: known?.vk ?? k.toUpperCase().charCodeAt(0), modifiers: mods }
  await cdp('Input.dispatchKeyEvent', { type: ch && !(mods & 2) ? 'keyDown' : 'rawKeyDown', ...desc, ...(ch && !(mods & 2) ? { text: desc.key } : {}) })
  if (holdMs) await sleep(holdMs)
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...desc })
  await sleep(120)
}
export const typeText = async (s: string) => { await cdp('Input.insertText', { text: s }); await sleep(150) }
export const move = (x: number, y: number) => cdp('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y })
/** A real left press and release at (x, y). */
export const press = async (x: number, y: number) => {
  await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 })
  await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 })
}
/** Centre of the first element matching `sel`, in page px (after scrolling it into view), or null. */
export const centre = (sel: string) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); if (!el) return null; el.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`) as Promise<{ x: number; y: number } | null>
/** Centre (or a fraction inside) of the n-th card's dot surface (the canvas / svg inside the C7 skin wrapper, which is `display: contents` under OLED), in page px (after scrolling it into view). */
export const cardPoint = (sel: string, fx = .5, fy = .5) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); el.scrollIntoView({ block: 'center' }); const b = el.querySelector('.dot-card-body .skin-surface > :first-child').getBoundingClientRect(); return { x: b.left + b.width * ${fx}, y: b.top + b.height * ${fy} } })()`) as Promise<{ x: number; y: number }>
/** A point outside the card `sel` that is on no link, control or card (a hover there fetches nothing and opens no
 * inspector; #588's speculation rules prefetch a link on hover): the first such point down the left and bottom edges. */
export const offCard = async (sel: string) => {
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
export const cardSig = (sel: string) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const c = el.querySelector('.dot-card-body canvas:not(.xr-grid)'); if (!c) return 'svg:' + (el.querySelector('.dot-svg')?.innerHTML.length ?? -1); const g = c.getContext('2d'); g.getImageData(0, 0, 1, 1); const d = g.getImageData(0, 0, c.width, c.height).data; let n = 0, s = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 60) { n++; s = (s * 31 + i + d[i]) % 1000003 } return n + ':' + s })()`) as Promise<string>
let flagScript = ''
/**
 * Opens `query` with `flags` saved (`xray,-worker`: `id` on, `-id` off, '' none) before any page script runs. `make` and
 * `lab` are on unless `flags` turns them off, as in `launch()` (scripts/lib/cdp.ts): remix, compose and `studio` need `make`.
 */
export const open = async (query: string, flags = 'xray') => {
  if (flagScript) await cdp('Page.removeScriptToEvaluateOnNewDocument', { identifier: flagScript })
  const saved = Object.fromEntries(['make', 'lab', ...flags.split(',')].filter(Boolean).map(t => t.startsWith('-') ? [t.slice(1), false] : [t, true]))
  flagScript = (await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `try{localStorage.setItem('dot480:flags',${JSON.stringify(JSON.stringify(saved))})}catch(e){}` })).result.identifier
  await cdp('Page.navigate', { url: `${base}${query}` })
  return waitFor(`document.querySelectorAll('[data-xr-key]').length > 0`, 30000)
}
