/**
 * #18 the timeline strip on desktop (1440×900, mouse): a frame whose ring an LFO moves (its centre column) and whose
 * two states differ. ANIMATE opens the strip under the canvas (the canvas viewport ends above it) with a lane for the
 * motion, the key the change moves and the binding. A press and drag on the strip scrubs: the frame draws that moment
 * (`__editor.tl`), the readout and the ANIMATE slider agree, and the selected ring's box sits on the ring's drawn dots
 * at each t (not on its saved place). Home and End on the ruler jump to the ends. Another tab hides the strip, and so
 * does a phone. `scripts/editor-browser.ts --only desktop-timeline` (CI: run with the `desktop-e3` slice).
 */
import { join } from 'node:path'
import { addFrame, blankCard, EDITOR_KEY, type EditorDoc } from '../../src/components/editor/doc'
import { sitesLayer } from '../../src/components/studio/doc'
import { paramKey } from '../../src/components/studio/params'
import { launch, sleep } from '../lib/cdp'
import { HINT_OFF } from './first'
import { base, check, helpers, out } from './shared'

const L = 4

/** One 40×40 frame: a small ring whose centre column a saw LFO drives from 5 up to 35 over the 4 s timeline (saved at 20). */
function timelineDoc(): EditorDoc {
  const c = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'swing')
  c.layers = [sitesLayer({ id: 'ring', name: 'ring', tone: 'value', params: { cx: 20, cy: 20, r: 4, spacing: 2 } })]
  c.bindings = [{ key: paramKey('ring', 'cx'), kind: 'source', min: 5, max: 35, step: 1, source: 'lfo', lfo: { shape: 'saw', rate: 1 / L, depth: 1 } }]
  c.data = { v: 0 }
  c.states = [{ name: 'calm', data: { v: 0 } }, { name: 'loud', data: { v: 1 } }]
  c.timeline = { length: L, changeAt: 1 }
  c.animated = false
  return addFrame({ kind: 'dot480.editor', v: 4, name: 'timeline', frames: [] }, c, { at: { x: 0, y: 0 } }).doc
}

export async function desktopTimeline() {
  console.log('\n── desktop 1440×900: the timeline strip (#18)')
  const p = await launch(1440, 900, { mouse: true }), h = helpers(p), q = JSON.stringify
  try {
    const seed = JSON.stringify(JSON.stringify(timelineDoc()))
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: `${HINT_OFF};try { if (!sessionStorage.getItem('t18')) { localStorage.setItem('${EDITOR_KEY}', ${seed}); sessionStorage.setItem('t18', '1') } } catch {}` })
    await p.cdp('Page.navigate', { url: `${base}?make` })
    const opened = await p.waitFor(`document.querySelectorAll('.ed-frame').length === 1`, 60000)
    check('timeline: the seeded document opens with its frame', opened, opened ? '' : p.logs.join(' | '))
    if (!opened) return
    await sleep(800)
    const [id] = await h.frameIds()
    // select the frame, then its ring layer (LAYERS), then ANIMATE; fit the view above the strip
    await p.js(`document.querySelector('[data-frame-label=${q(id)}]').click()`); await sleep(300)
    // ?make opens with ASSETS on the left: LAYERS first, then the frame's layer list (its twist; selecting the frame
    // alone keeps it shut), then the ring's row
    await h.clickText('.ed-left [role=tab]', 'LAYERS'); await p.waitFor(`!!document.querySelector('.ed-left .ed-tree-frame.within')`, 5000)
    await p.js(`document.querySelector('.ed-left .ed-tree-frame.within .ed-twist[aria-expanded="false"]')?.click()`); await sleep(300)
    await p.waitFor(`!!document.querySelector('.ed-left .ed-tree-frame.within .ed-row--layer')`, 5000)
    await p.js(`[...document.querySelectorAll('.ed-left .ed-tree-frame.within .ed-row--layer .ed-row-name')].find(b => b.textContent.includes('ring'))?.click()`)
    const picked = await p.waitFor(`window.__editor?.layer === 'ring'`, 5000)
    const rows = await p.js<string[]>(`[...document.querySelectorAll('.ed-left .ed-row--layer .ed-row-name')].map(b => b.textContent)`)
    check('timeline: the ring layer (bound) is selected from LAYERS like any layer', picked, `layer ${await p.js<string | undefined>(`window.__editor?.layer`)}; rows ${rows.join(' | ')}`)
    await h.clickText('.ed-right [role=tab]', 'ANIMATE'); await sleep(600)
    await p.js(`document.querySelector('.ed-zoom-pct').click()`); await sleep(200)
    await p.js(`[...document.querySelectorAll('.ed-menu button')].find(b => b.textContent.startsWith('Zoom to fit')).click()`); await sleep(600)
    const strip = await h.rect('.ed-strip'), vp = await h.rect('.ed-viewport')
    const lanes = await p.js<string[]>(`[...document.querySelectorAll('.ed-strip-row:not(.ed-strip-row--ruler) .ed-strip-name')].map(n => n.firstChild?.textContent ?? '')`)
    check('timeline: ANIMATE opens the strip under the canvas; the canvas viewport ends where it starts',
      !!strip && !!vp && Math.abs(vp.b - strip.y) <= 1 && strip.b <= 900, JSON.stringify({ strip, vp }))
    check('timeline: lanes for the motion, the key the change moves and the binding (the ring\'s centre)',
      lanes.length === 3 && lanes[0] === 'MOTION' && lanes[1] === 'DATA.V' && /RING/.test(lanes[2]), lanes.join(' | '))
    const marks = await p.js<string[]>(`[...document.querySelectorAll('.ed-strip-mark')].map(m => m.textContent)`)
    check('timeline: the two states are marked on the ruler', marks.join() === 'CALM,LOUD', marks.join())
    await p.shot(join(out, 'timeline-01-open.png'))

    // ── scrub: press at a quarter, drag to three quarters
    const ruler = (await h.rect('.ed-strip-ruler'))!, y = ruler.y + ruler.h / 2, xAt = (f: number) => ruler.x + f * ruler.w
    const drawnAt = (t: number) => p.waitFor(`Math.abs((window.__editor?.tl?.[${q(id)}] ?? -1) - ${t}) < .011`, 5000)
    /** The ring's drawn dots (the lit pixels' centre on the frame canvas) and the ring's selection box, in screen px. */
    const place = () => p.js<{ dots: number; box: number }>(`(() => {
      const c = document.querySelector('.ed-frame[data-frame=${q(id)}]'), r = c.getBoundingClientRect(), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
      let n = 0, sx = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 90) { n++; sx += (i / 4) % c.width }
      const b = document.querySelector('[data-layer-box="ring"]')?.getBoundingClientRect()
      return { dots: n ? r.x + (sx / n) * r.width / c.width : NaN, box: b ? b.x + b.width / 2 : NaN }
    })()`)
    await p.mouse('mouseMoved', xAt(.25), y, 0); await p.mouse('mousePressed', xAt(.25), y)
    const at1 = await drawnAt(1); await sleep(200)
    const s1 = await h.lit(id), p1 = await place()
    for (let i = 1; i <= 8; i++) { await p.mouse('mouseMoved', xAt(.25 + .5 * i / 8), y); await sleep(16) }
    await p.mouse('mouseReleased', xAt(.75), y)
    const at3 = await drawnAt(3); await sleep(200)
    const s3 = await h.lit(id), p3 = await place()
    const readout = await h.text('.ed-strip .ed-t'), slider = await p.js<string>(`document.querySelector('.ed-insp .ed-transport input')?.value ?? ''`)
    check('timeline: a press on the strip scrubs the frame to that t (1 s), a drag on to 3 s; the frame draws each and they differ',
      at1 && at3 && s1.sig !== s3.sig, JSON.stringify({ at1, at3, s1, s3 }))
    check('timeline: the strip\'s readout and the ANIMATE scrub slider show the scrubbed t', readout === 't 3.00 s' && Number(slider) === 3, `${readout} · ${slider}`)
    const cell = 4 * (await p.js<number>(`(() => { const c = document.querySelector('.ed-frame[data-frame=${q(id)}]'); return c.getBoundingClientRect().width / 160 })()`))
    check('timeline: the bound ring\'s box sits on its drawn dots at each t (column 13 at 1 s, 28 at 3 s), not on its saved place',
      Math.abs(p1.box - p1.dots) <= cell && Math.abs(p3.box - p3.dots) <= cell && p3.box - p1.box > 10 * cell, JSON.stringify({ p1, p3, cell }))
    await p.shot(join(out, 'timeline-02-scrubbed.png'))

    // ── keys on the ruler
    const key = (k: string) => p.js(`(() => { const r = document.querySelector('.ed-strip-ruler'); r.focus(); r.dispatchEvent(new KeyboardEvent('keydown', { key: ${q(k)}, bubbles: true })) })()`)
    await key('Home'); const home = await drawnAt(0)
    await key('End'); const end = await drawnAt(L)
    check('timeline: Home and End on the ruler jump to 0 and the end', home && end, JSON.stringify({ home, end }))

    // ── another tab, then a phone: no strip
    await h.clickText('.ed-right [role=tab]', 'DESIGN'); await sleep(400)
    const off = await p.js<boolean>(`!document.querySelector('.ed-strip') && Math.abs(document.querySelector('.ed-viewport').getBoundingClientRect().bottom - document.querySelector('.ed-stage').getBoundingClientRect().bottom) <= 1`)
    check('timeline: another tab hides the strip and the canvas takes the room back', off)
    await h.clickText('.ed-right [role=tab]', 'ANIMATE'); await sleep(300)
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(800)
    const phone = await p.js<boolean>(`!!document.querySelector('.ed-root.is-phone') && !document.querySelector('.ed-strip')`)
    check('timeline: a phone has no strip (the ANIMATE sheet keeps its scrub slider)', phone)
  } finally { await p.close() }
}
