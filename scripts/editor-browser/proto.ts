/**
 * #18 prototype mode on a phone (390×844, touch, notch and home bar insets when Chrome can fake them): a v3 document
 * (saved before bindings had waves) opens as v4; PROTOTYPE in the ANIMATE sheet starts it and the sheet steps down;
 * the bar and its STOP sit inside the screen, under the top bar and above the dock, clear of the insets, with no
 * overflow; the selection bar and the editing tools step aside; a tap fires the press edge and the transition draws
 * between the two states; an after edge fires on its own; the next tap goes on; STOP gives the editor back. The v3
 * LFO binding animates its frame. `scripts/editor-browser.ts --only phone-proto` (CI probe `editor-phone-proto`).
 */
import { join } from 'node:path'
import { addFrame, blankCard, EDITOR_KEY, type EditorDoc } from '../../src/components/editor/doc'
import { irLayer, type MachineEdge } from '../../src/components/studio/doc'
import { launch, sleep } from '../lib/cdp'
import { E6_STUBS } from './e6'
import { HINT_OFF } from './first'
import { base, check, helpers, mid, out } from './shared'

const W = 390, H = 844, INSET = { top: 47, bottom: 34 }
const edge = (from: string, to: string, on: string, o: Partial<MachineEdge> = {}): MachineEdge => ({ from, to, on, mask: 'radial', ease: 'linear', ms: 900, ...o })

/** Two 40×40 frames as a v3 document: a lamp (off → on on a press, on → dim after 400 ms, dim → off on a press) and a pulse (a bare v3 LFO). */
function v3Doc(): EditorDoc {
  const lamp = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'lamp')
  lamp.layers = [irLayer('data.k', { name: 'lamp' })]
  lamp.data = { k: 0 }
  lamp.states = [{ name: 'off', data: { k: 0 } }, { name: 'on', data: { k: 1 } }, { name: 'dim', data: { k: .35 } }]
  lamp.machine = [edge('off', 'on', 'press'), edge('on', 'dim', 'after', { after: 400, ms: 300 }), edge('dim', 'off', 'press', { ms: 0 })]
  const pulse = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'pulse')
  pulse.layers = [irLayer('data.k', { name: 'pulse' })]
  pulse.data = { k: 0 }
  pulse.bindings = [{ key: 'k', kind: 'source', min: 0, max: 1, step: .01, source: 'lfo' }]
  let d: EditorDoc = { kind: 'dot480.editor', v: 3, name: 'prototype', frames: [] }
  d = addFrame(d, lamp, { at: { x: 0, y: 0 } }).doc
  d = addFrame(d, pulse, { at: { x: 200, y: 0 } }).doc
  return { ...d, v: 3 }
}

export async function phoneProto() {
  console.log('\n── phone 390×844, touch: prototype mode (#18)')
  const p = await launch(W, H), h = helpers(p)
  const tapEl = async (s: string) => { const r = await h.rect(s); if (!r) throw new Error(`no ${s}`); await p.tap(...mid(r)); await sleep(350) }
  const tapText = async (s: string, label: string) => {
    const r = await p.js<{ x: number; y: number } | null>(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(s)})].find(b => b.textContent.trim().startsWith(${JSON.stringify(label)})); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    if (!r) throw new Error(`no ${label} in ${s}`)
    await sleep(150); await p.tap(r.x, r.y); await sleep(400)
  }
  const st = () => p.js<Record<string, string> | null>(`window.__editor?.st ?? null`)
  /**
   * Inked pixels of a frame's canvas: brighter than its surface (the corner pixel, which no dot reaches) by more than 6.
   * `h.lit` counts RGB sums over 90, which misses a dim state: DIM (k .35) draws 0.78 px dots at opacity .25, about 84.
   */
  const ink = (id: string) => p.js<{ n: number; max: number }>(`(() => { const c = document.querySelector(${JSON.stringify(`.ed-frame[data-frame="${id}"]`)}); if (!c) return { n: -1, max: 0 }; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, s0 = d[0] + d[1] + d[2]; let n = 0, max = 0; for (let i = 0; i < d.length; i += 4) { const v = d[i] + d[i+1] + d[i+2] - s0; if (v > 6) n++; if (v > max) max = v } return { n, max } })()`)
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 2, mobile: true })
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    // a notch and a home bar; an older Chrome without the override runs the pass without insets (said in the log)
    const faked = await p.cdp('Emulation.setSafeAreaInsetsOverride', { insets: INSET }).then(m => !m?.error, () => false)
    const seed = JSON.stringify(JSON.stringify(v3Doc()))
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `${E6_STUBS};${HINT_OFF};try { if (!sessionStorage.getItem('p18')) { localStorage.setItem('${EDITOR_KEY}', ${seed}); sessionStorage.setItem('p18', '1') } } catch {}` })
    await p.cdp('Page.navigate', { url: `${base}?make` })
    const opened = await p.waitFor(`document.querySelectorAll('.ed-frame').length === 2 && !!document.querySelector('.ed-root.is-phone')`, 60000)
    check('phone proto: a v3 document (machine, bare LFO) opens on a phone with both frames', opened, opened ? '' : p.logs.join(' | '))
    if (!opened) { await p.shot(join(out, 'proto-00-failed.png')); return }
    await sleep(1200)
    const inset = await p.js<{ top: number; bottom: number }>(`(() => { const e = document.createElement('div'); e.style.cssText = 'position:fixed;padding-top:env(safe-area-inset-top);padding-bottom:env(safe-area-inset-bottom)'; document.body.append(e); const s = getComputedStyle(e), r = { top: parseFloat(s.paddingTop), bottom: parseFloat(s.paddingBottom) }; e.remove(); return r })()`)
    console.log(`  safe area: ${faked ? `faked, the page reads top ${inset.top} px and bottom ${inset.bottom} px` : 'this Chrome cannot fake insets; checked against 0'}`)
    await tapEl('.ed-zoom-pct'); await p.js(`[...document.querySelectorAll('.ed-menu button')].find(b => b.textContent.startsWith('Zoom to fit')).click()`); await sleep(500)
    const [lamp, pulse] = await h.frameIds()

    // the v3 LFO (no wave saved) animates its frame after the migration
    // the pulse is one value over the whole card, so its quantized dots show only a few looks over the 2 s sine, and two
    // reads 0.5 s apart can land on one look either side of a peak or trough: read across a whole period instead, and
    // count the canvas draws (#837)
    const d0 = await p.js<number>(`window.__editor?.drawn ?? 0`), looks = new Set<number>(), reads: number[] = []
    for (let i = 0; i < 7; i++) { const r = await h.lit(pulse); if (r.n >= 0) looks.add(r.sig); reads.push(r.n); await sleep(350) }
    const draws = (await p.js<number>(`window.__editor?.drawn ?? 0`)) - d0
    check('phone proto: the v3 LFO binding drives its frame (it draws on and changes look across one 2 s period)', looks.size >= 2 && draws >= 10, JSON.stringify({ looks: looks.size, reads, draws }))

    // ── PROTOTYPE from the ANIMATE sheet: the sheet steps down so the frames are there to tap
    await tapEl('.ed-dock .ed-tool[aria-label^="Inspector"]'); await sleep(500)
    await tapText('.ed-sheet [role=tab]', 'ANIMATE')
    await tapText('.ed-sheet button', 'PROTOTYPE'); await sleep(500)
    const s0 = await st(), sheet = await p.js<boolean>(`!!document.querySelector('.ed-sheet')`)
    check('phone proto: PROTOTYPE in the ANIMATE sheet starts it, the sheet steps down, the lamp starts OFF', !!s0 && s0[lamp] === 'off' && !sheet, JSON.stringify({ s0, sheet }))
    await p.shot(join(out, 'proto-01-on.png'))
    const bar = await h.rect('.ed-proto-bar'), stop = await h.rect('.ed-proto-bar button'), top = await h.rect('.ed-top'), dock = await h.rect('.ed-dock')
    const okBar = !!bar && !!top && !!dock && bar.x >= 0 && bar.r <= W && bar.y >= top.b - 1 && bar.y >= inset.top && bar.b <= dock.y && dock.b <= H - inset.bottom && top.y >= inset.top - 1
    check('phone proto: the bar sits inside the screen, under the top bar and above the dock, clear of the notch and home bar', okBar, JSON.stringify({ bar, top, dock, inset }))
    check('phone proto: STOP is a 44 px target nothing covers; no horizontal overflow', !!stop && stop.w >= 44 && stop.h >= 44 && await h.uncovered('.ed-proto-bar button') && await p.js<boolean>(`document.documentElement.scrollWidth <= ${W} && document.querySelector('.ed-proto-bar').scrollWidth <= document.querySelector('.ed-proto-bar').clientWidth + 1`), JSON.stringify(stop))
    const tools = await p.js<string[]>(`[...document.querySelectorAll('.ed-dock button')].map(b => b.getAttribute('aria-label'))`)
    check('phone proto: the selection bar and the editing tools step aside; the dock keeps LAYERS and the inspector', !(await p.js(`!!document.querySelector('.ed-selbar')`)) && tools.length === 2 && await h.uncovered('.ed-dock button'), tools.join(', '))

    // ── a tap fires the press edge; the transition draws between OFF and ON
    const r = (await h.frameRect(lamp))!
    const off = (await ink(lamp)).n
    await p.tap(...mid(r))
    const seen: number[] = []
    for (let i = 0; i < 16; i++) { seen.push((await ink(lamp)).n); await sleep(70) }
    const s1 = await st(), on = Math.max(...seen)
    check('phone proto: a tap fires the press edge (OFF → ON) and the transition draws part way between them', s1?.[lamp] === 'on' && on > off + 100 && seen.some(n => n > off + 10 && n < on * .9), JSON.stringify({ off, seen }))
    await p.shot(join(out, 'proto-02-pressed.png'))
    const dim = await p.waitFor(`window.__editor?.st?.[${JSON.stringify(lamp)}] === 'dim'`, 4000)
    await sleep(500)
    const dimInk = await ink(lamp), dimN = dimInk.n
    check('phone proto: the after edge fires on its own (ON → DIM) and DIM draws fewer inked pixels than ON', dim && dimN > 0 && dimN < on, `${JSON.stringify(dimInk)} vs ${on}`)
    await p.tap(...mid(r)); await sleep(400)
    const s2 = await st(), offAgain = (await ink(lamp)).n
    check('phone proto: the next tap takes DIM → OFF (0 ms: at once)', s2?.[lamp] === 'off' && offAgain <= off + 2, JSON.stringify({ s2, offAgain }))
    await p.shot(join(out, 'proto-03-off.png'))

    // ── STOP: the editor comes back as it was
    await tapEl('.ed-proto-bar button'); await sleep(400)
    const back = await p.js<boolean>(`!document.querySelector('.ed-proto-bar') && !!document.querySelector('.ed-selbar') && document.querySelectorAll('.ed-dock button').length > 2`)
    check('phone proto: STOP ends it: the bar goes, the selection bar and the tools come back, no state is shown', back && (await st()) === null)
    check('phone proto: no uncaught errors or console errors', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } catch (e) {
    check('phone proto run', false, String(e)); await p.shot(join(out, 'proto-99-error.png')).catch(() => null)
  } finally { await p.close() }
}
