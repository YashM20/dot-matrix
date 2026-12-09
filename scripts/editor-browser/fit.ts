/** The editor fits the window at desktop sizes (scripts/editor-browser.ts, desktop pass). */
import { type Page } from '../lib/cdp'
import { base, check } from './shared'

// ── the editor fits the window: at desktop sizes its bottom edge is inside the window once the page above has
//    settled. The tool dock (CommandLayer's .pal-dock, a lazy chunk portaled into the site bar) can land after the
//    editor's first measure and make the bar 11 px taller; a height measured once then ran the editor past the
//    window (PR #11). Whether the dock lands before or after that measure depends on load order, so after a fresh
//    load settles, the probe also grows the site bar by 11 px itself (what the late dock did) and the editor must
//    still fit. A build without PR #11 fit on the natural load (the dock landed first), hence the grown bar.
//    #186: the page itself doesn't scroll (the footer steps aside on MAKE), and the canvas opens zoomed to fit its
//    frames at its settled size, the grown bar too: every frame inside the canvas, and the frames reach its padded
//    edge on one axis unless the fit stopped at its 125 % cap. Leaves the page at 1440×900.
const FIT_SETTLE = `document.fonts.ready.then(() => new Promise(res => {
  const ed = document.querySelector('.ed-root'), bar = document.querySelector('.topbar')
  let last = '', same = 0, n = 0
  // the frames against the canvas: inside it (±1 px), and how much of its padded width or height they fill
  const framed = () => {
    const v = document.querySelector('.ed-viewport').getBoundingClientRect(), rs = [...document.querySelectorAll('.ed-frame')].map(c => c.getBoundingClientRect()).filter(r => r.width > 0)
    if (!rs.length) return { inside: false, fill: 0, z: 0 }
    const x0 = Math.min(...rs.map(r => r.left)), y0 = Math.min(...rs.map(r => r.top)), x1 = Math.max(...rs.map(r => r.right)), y1 = Math.max(...rs.map(r => r.bottom))
    const pad = Math.min(96, Math.max(24, Math.min(v.width, v.height) * .08)), z = parseFloat(document.querySelector('.ed-zoom-pct')?.textContent ?? '0')
    return { inside: x0 >= v.left - 1 && y0 >= v.top - 1 && x1 <= v.right + 1 && y1 <= v.bottom + 1, fill: Math.max((x1 - x0) / (v.width - 2 * pad), (y1 - y0) / (v.height - 2 * pad)), z }
  }
  const tick = () => {
    const b = ed.getBoundingClientRect().bottom, t = bar?.getBoundingClientRect().bottom ?? 0, k = b.toFixed(1) + '/' + t.toFixed(1)
    same = k === last ? same + 1 : 0; last = k
    if (same >= 10 || ++n > 300) res({ b, bar: t, H: innerHeight, sy: scrollY, sh: document.documentElement.scrollHeight, frames: framed() }); else requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}))`
export async function desktopFit(p: Page) {
  type Fit = { b: number; bar: number; H: number; sy: number; sh: number; frames: { inside: boolean; fill: number; z: number } }
  const bad: string[] = [], seen: string[] = [], unfit: string[] = []
  const fits = (m?: Fit) => !!m && m.b <= m.H + .5 && m.sy === 0 && m.sh <= m.H + 1
  // fitted: all inside, and filling the padded canvas on one axis (rounding: 2 %) unless capped at 125 %; a document
  // spread too wide for the 10 % zoom floor can't fit, and earlier passes may have left one
  const fitted = (m?: Fit) => !!m && (m.frames.z <= 10 || (m.frames.inside && (m.frames.fill >= .98 || m.frames.z >= 125)))
  const say = (m?: Fit) => m ? `bottom ${m.b.toFixed(1)}, bar ${m.bar.toFixed(1)}, scrollY ${m.sy}, scrollHeight ${m.sh}, frames ${m.frames.inside ? 'inside' : 'OUTSIDE'} fill ${(m.frames.fill * 100).toFixed(0)} % at ${m.frames.z} %` : 'editor or dock never loaded'
  for (const [W, H] of [[1440, 900], [1280, 720], [1920, 1080]] as const) {
    await p.cdp('Emulation.setDeviceMetricsOverride', { width: W, height: H, deviceScaleFactor: 1, mobile: false })
    await p.cdp('Page.navigate', { url: `${base}?make&pro=1` })
    const ok = await p.waitFor(`!!document.querySelector('.ed-root .ed-frame') && !!document.querySelector('.topbar-dock .pal-dock:not(.dock-ghost)')`, 60000)
    const m = ok ? await p.js<Fit>(FIT_SETTLE) : undefined
    // the late dock, made deterministic: the bar grows 11 px after the editor has measured
    const g = m ? await p.js<Fit>(`(() => { const bar = document.querySelector('.topbar'); bar.style.minHeight = (bar.getBoundingClientRect().height + 11) + 'px' })(), ${FIT_SETTLE}`) : undefined
    await p.js(`document.querySelector('.topbar')?.style.removeProperty('min-height')`).catch(() => {})
    seen.push(`${W}×${H}: ${say(m)}; bar +11 px: ${say(g)}`)
    if (!fits(m) || !fits(g)) bad.push(`${W}×${H}`)
    if (!fitted(m) || !fitted(g)) unfit.push(`${W}×${H}`)
  }
  check('the editor fits the window at desktop sizes once the tool dock has landed, also when the site bar grows after it measured (bottom edge ≤ window height, the page doesn\'t scroll)', !bad.length, (bad.length ? `over: ${bad.join(', ')}; ` : '') + seen.join(' | '))
  check('the canvas opens zoomed to fit its frames at its settled size, also after the site bar grew (#186)', !unfit.length, unfit.length ? `not fitted: ${unfit.join(', ')}` : '')
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
}
