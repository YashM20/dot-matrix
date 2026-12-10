/**
 * A first visit to MAKE (#628), in its own fresh browser (the other passes start with the tip gone, `HINT_OFF`):
 *  - a cold `?make` with the editor's chunk held back: "Loading the editor…" shows and the site footer is already
 *    hidden (its rule is in first-load CSS, keyed on the shell's MAKE view), so nothing jumps when the editor lands;
 *  - the tip shows above the canvas and covers no frame or frame name, at 1024×768 and on a phone (390×844, touch);
 *  - its × is a muted icon button in the tab order; Enter on it hides the tip, the frames stay put, and a reload
 *    doesn't bring it back;
 *  - with the tip back (its key cleared), keeping a shared frame link from its prompt is not an edit: the tip stays (#33);
 *  - dragging a frame by its name moves the frame (mouse and touch) and, being the first edit, hides the tip for
 *    good; the frame stays where it was dropped.
 */
import { join } from 'node:path'
import { launch, sleep, type Page } from '../lib/cdp'
import { base, check, helpers, out, type Rect } from './shared'
import { seedDoc } from '../../src/components/editor/doc'
import { encodeLink, linkPayload, type LinkPayload } from '../../src/components/editor/link'

const HINT_KEY = 'dot480:make-hint'
/** Installed before every page load in the other passes: they start with the tip already gone. */
export const HINT_OFF = `try { localStorage.setItem('${HINT_KEY}', 'off') } catch {}`

/** The tip against the frames and their name labels: none of them meets it. */
const CLEAR = `(() => {
  const t = document.querySelector('.ed-tip')?.getBoundingClientRect(); if (!t) return { tip: false, hits: [] }
  const hits = [...document.querySelectorAll('.ed-frame, .ed-flabel')].map(e => [e.dataset.frame ?? e.dataset.frameLabel, e.getBoundingClientRect()])
    .filter(([, r]) => r.width > 0 && r.left < t.right && t.left < r.right && r.top < t.bottom && t.top < r.bottom).map(([id]) => id)
  return { tip: true, hits }
})()`
type Clear = { tip: boolean; hits: string[] }
const tipShown = `!!document.querySelector('.ed-tip')`
const stored = (p: Page) => p.js<string | null>(`localStorage.getItem('${HINT_KEY}')`)
const reset = async (p: Page) => { await p.js(`localStorage.removeItem('${HINT_KEY}')`); await sleep(700); await p.cdp('Page.reload'); return p.waitFor(`document.querySelectorAll('.ed-frame').length >= 3 && ${tipShown}`, 60000) }

export async function firstVisit() {
  console.log('\n── first visit (1024×768, then a phone)')
  const p = await launch(1024, 768), h = helpers(p)
  try {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false })
    // ── cold load with the editor chunk held: the footer is hidden before the editor's own CSS arrives
    const held: string[] = []
    let release = () => {}
    const go = new Promise<void>(r => { release = r })
    p.on('Fetch.requestPaused', e => { held.push(String(e.request.url).replace(/^.*\//, '')); void go.then(() => p.cdp('Fetch.continueRequest', { requestId: e.requestId }).catch(() => {})) })
    await p.cdp('Fetch.enable', { patterns: [{ urlPattern: '*/assets/Editor-*', requestStage: 'Request' }] })
    await p.cdp('Page.navigate', { url: `${base}?make` })
    // (not the load event: the held chunk's stylesheet link can hold it back)
    const loading = await p.waitFor(`!!document.querySelector('.make-view .view-loading')`, 30000)
    await sleep(600)
    const foot = await p.js<{ there: boolean; display: string; view: string; editor: boolean }>(`(() => { const b = document.querySelector('.shell > .bottom'); return { there: !!b, display: b ? getComputedStyle(b).display : '', view: document.querySelector('.shell')?.dataset.view ?? '', editor: !!document.querySelector('.ed-root') } })()`)
    await p.shot(join(out, 'first-01-held.png'))
    check('MAKE cold load: while the editor chunk is held back, "Loading the editor…" shows and the site footer is already hidden (#628)', loading && held.length > 0 && !foot.editor && foot.there && foot.display === 'none' && foot.view === 'MAKE', JSON.stringify({ loading, held, foot }))
    release(); await p.cdp('Fetch.disable').catch(() => {})
    const opened = await p.waitFor(`document.querySelectorAll('.ed-frame').length >= 3`, 60000)
    await sleep(1200)

    // ── the tip at 1024 px: shown, clear of every frame and name
    const at1024 = await p.js<Clear>(CLEAR)
    const btn = await p.js<{ label: string; tab: number; w: number; color: string; text: string } | null>(`(() => { const b = document.querySelector('.ed-tip button'); if (!b) return null; const r = b.getBoundingClientRect(); return { label: b.getAttribute('aria-label') ?? '', tab: b.tabIndex, w: r.width, color: getComputedStyle(b).color, text: getComputedStyle(document.querySelector('.ed-tip')).color } })()`)
    await p.shot(join(out, 'first-02-tip-1024.png'))
    check('first visit at 1024×768: the tip shows above the canvas and covers no frame or frame name', opened && at1024.tip && !at1024.hits.length, JSON.stringify(at1024))
    check('the tip\'s × is a labelled button in the tab order, an icon (no text)', !!btn && btn.label === 'Hide this tip' && btn.tab === 0 && btn.w > 0 && !(await p.js<string>(`document.querySelector('.ed-tip button').textContent.trim()`)), JSON.stringify(btn))

    // ── Enter on the × hides it; the frames don't move; a reload doesn't bring it back
    const [f0] = await h.frameIds(), r0 = (await h.frameRect(f0))!
    await p.js(`document.querySelector('.ed-tip button').focus()`)
    await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
    await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
    await sleep(500)
    const r1 = (await h.frameRect(f0))!, gone = !(await p.js<boolean>(tipShown))
    check('Enter on the tip\'s × hides it and remembers that; the frames stay where they were on screen', gone && await stored(p) === 'off' && same(r0, r1), JSON.stringify({ gone, r0, r1 }))
    await sleep(700); await p.cdp('Page.reload'); await p.waitFor(`document.querySelectorAll('.ed-frame').length >= 3`, 60000); await sleep(800)
    check('after a reload the tip stays gone', !(await p.js<boolean>(tipShown)))

    // ── answering a shared link's prompt is not the visitor's edit: KEEP adds the frame and the tip stays (#33)
    await reset(p)
    const seed = seedDoc(), frameLink = `${base}?make&d=${await encodeLink(linkPayload(seed, [seed.frames[0].id]) as LinkPayload)}`
    const kept = await h.keep(frameLink, `document.querySelectorAll('.ed-frame').length >= 4`); await sleep(800)
    const tipStays = await p.js<boolean>(tipShown), notOff = await stored(p) !== 'off'
    check('keeping a shared frame link from its prompt is not an edit: the frame comes in and the first-visit tip stays', kept && tipStays && notOff, JSON.stringify({ kept, tipStays, notOff }))
    await h.go(`${base}?make`, `document.querySelectorAll('.ed-frame').length >= 3`)

    // ── the first edit hides it: drag a frame by its name (the tip's first line)
    const back = await reset(p); await sleep(800)
    const [g0] = await h.frameIds(), lab = (await h.rect(`[data-frame-label="${g0}"]`))!, a = (await h.frameRect(g0))!
    await p.drag(lab.x + 12, lab.y + lab.h / 2, lab.x + 12 + 60, lab.y + lab.h / 2 + 40)
    const dropped = (await h.frameRect(g0))!
    await sleep(600)
    const after = (await h.frameRect(g0))!, hidden = !(await p.js<boolean>(tipShown))
    check('dragging a frame by its name moves it; that first edit hides the tip for good, and the frame stays where it was dropped', back && hidden && await stored(p) === 'off' && Math.abs(dropped.x - a.x - 60) <= 6 && Math.abs(dropped.y - a.y - 40) <= 6 && same(dropped, after), JSON.stringify({ back, hidden, a, dropped, after }))

    // ── the phone layout (touch): shown, clear of the frames, a 44 px ×; a touch drag on a name moves the frame
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
    await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    const phoneBack = await reset(p) && await p.waitFor(`!!document.querySelector('.ed-root.is-phone')`, 10000); await sleep(1200)
    const onPhone = await p.js<Clear>(CLEAR), x = (await h.rect('.ed-tip button'))
    await p.shot(join(out, 'first-03-tip-phone.png'))
    check('phone: the tip shows under the top bar, covers no frame or frame name, and its × is at least 44 px', phoneBack && onPhone.tip && !onPhone.hits.length && !!x && x.w >= 44 && x.h >= 44 && await h.uncovered('.ed-tip button'), JSON.stringify({ onPhone, x }))
    const [k0] = await h.frameIds(), pl = (await h.rect(`[data-frame-label="${k0}"]`))!, pa = (await h.frameRect(k0))!
    const sx = pl.x + 10, sy = pl.y + pl.h / 2
    await p.touch(Array.from({ length: 9 }, (_, i) => [[sx + i * 5, sy + i * 5]]))
    await sleep(600)
    const pb = (await h.frameRect(k0))!
    check('phone: a touch drag on a frame\'s name moves the frame and hides the tip', !(await p.js<boolean>(tipShown)) && pb.x - pa.x > 20 && pb.y - pa.y > 20, JSON.stringify({ pa, pb }))
    check('first visit: no uncaught errors or console errors', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
  } catch (e) {
    check('first visit run', false, String(e)); await p.shot(join(out, 'first-99-error.png')).catch(() => null)
  } finally { await p.close() }
}
const same = (a: Rect, b: Rect) => Math.abs(a.x - b.x) <= 1 && Math.abs(a.y - b.y) <= 1
