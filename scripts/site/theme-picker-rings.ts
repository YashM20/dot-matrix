/** The theme picker probe's dotted pills (scripts/site/theme-picker.ts): close-ups of the rings, and how they arrive at load. */
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { cdp, centreOf, check, js, key, move, open, shot, sleep, tap, waitFor } from './theme-picker-kit'

/** A 3× capture round the elements `sel` matches (6 px of margin): `.snapshots/t5/<name>.png`. */
const closeUp = async (sel: string, name: string) => {
  const r = await js(`(() => { const rs = [...document.querySelectorAll(${JSON.stringify(sel)})].map(e => e.getBoundingClientRect()).filter(r => r.width); if (!rs.length) return null
    const x = Math.min(...rs.map(r => r.left)) - 6, y = Math.min(...rs.map(r => r.top)) - 6
    return { x: x + scrollX, y: y + scrollY, width: Math.max(...rs.map(r => r.right)) + 6 - x, height: Math.max(...rs.map(r => r.bottom)) + 6 - y, scale: 3 } })()`)
  if (!r) { console.log(`close-up ${name}: nothing matches ${sel}`); return }
  const s = await cdp('Page.captureScreenshot', { format: 'png', clip: r })
  if (s.result?.data) { mkdirSync(join('.snapshots', 't5'), { recursive: true }); writeFileSync(join('.snapshots', 't5', `${name}.png`), Buffer.from(s.result.data, 'base64')) }
}
/** The dotted pills and switches up close (`ring-*.png`): the header's DISPLAY ▾ and THEME ▾, the popover's
 * two switches off, on and with keyboard focus, in both schemes; then TOOLS › THEME on a phone. Last, as
 * `?skin=nixie` (a non-default skin on the DISPLAY pill) stays stored. */
export const ringCloseUps = async () => {
  const head = '.topbar .skin-switch, .topbar .theme-switch', sw = '.theme-pop :is(.theme-contrast, .theme-share)'
  for (const os of ['dark', 'light']) {
    await open('/henry/?skin=nixie', { os })
    await waitFor(`!!document.querySelector('.topbar .skin-menu-btn')?.style.getPropertyValue('--ring')`, 4000); await move(5, 790); await sleep(300)
    await closeUp(head, `ring-${os}-header`)
    await js(`document.querySelector('.theme-menu-btn').click()`)
    await waitFor('!!document.querySelector(".theme-pop .theme-share")', 3000); await move(5, 790); await sleep(300)
    await closeUp(sw, `ring-${os}-switches-off`)
    await js(`document.querySelectorAll(${JSON.stringify(sw)}).forEach(b => b.click())`); await sleep(400)
    await closeUp(sw, `ring-${os}-switches-on`)
    await js(`document.querySelector('.theme-pop .theme-contrast').focus()`); await key('Tab', 'Tab', 9); await sleep(200)
    await closeUp(sw, `ring-${os}-switches-focus`)
    await key('Escape', 'Escape', 27)
  }
  await open('/henry/?skin=nixie', { phone: true })
  const tools = (await centreOf('.tabbar button[aria-haspopup]'))!
  await tap(tools.x, tools.y)
  await waitFor('!!document.querySelector(".tools-sheet[open] .theme-ctl")', 6000); await sleep(700)
  await js(`document.querySelector('.tools-sheet .theme-share')?.scrollIntoView({ block: 'center' })`); await sleep(300)
  await closeUp('.tools-sheet .theme-ctl :is(.theme-contrast, .theme-share)', 'ring-phone-switches')
}

/** The phone viewport at 3× (`.snapshots/t5/<name>.png`): a clipped capture of the fixed tab bar on an emulated phone
 * comes from the page top instead, so the whole screen is captured and the bar is cropped by hand. */
const phoneShot = async (name: string) => {
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 3, mobile: true }); await sleep(300)
  await shot(name)
  await cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1, mobile: true })
}
/** The header's pills at load (`arrive-*.png`): before the idle command layer rings them (simulated by taking `--ring`
 * off again) they show text and caret only, no border; the ring then fades in over --dur-out (at once under reduced
 * motion). Then the phone tab bar's press: the glyph sinks to .94. */
export const ringArrival = async () => {
  const pills = '.topbar .dot-ring', head = '.topbar .skin-switch, .topbar .theme-switch'
  const strip = `window.__rings = [...document.querySelectorAll(${JSON.stringify(pills)})].map(el => { const v = el.style.getPropertyValue('--ring'); el.style.removeProperty('--ring'); return [el, v] })`
  const fades = `document.getAnimations().filter(a => a.transitionProperty === 'opacity' && a.effect?.pseudoElement === '::before' && a.effect.target.matches(${JSON.stringify(pills)})).length`
  for (const [os, reduce] of [['dark', false], ['light', false], ['dark', true]] as const) {
    await open('/henry/?skin=nixie', { os, reduce })
    await waitFor(`document.querySelectorAll(${JSON.stringify(pills)}).length >= 2 && [...document.querySelectorAll(${JSON.stringify(pills)})].every(el => el.style.getPropertyValue('--ring'))`, 4000)
    await js(strip); await sleep(400)
    const pre = await js(`[...document.querySelectorAll(${JSON.stringify(pills)})].map(el => { const c = getComputedStyle(el), b = getComputedStyle(el, '::before')
      return { text: el.textContent.trim(), border: c.borderTopStyle + ' ' + c.borderTopColor, before: b.opacity, ink: c.color, w: el.getBoundingClientRect().width } })`) as { text: string; border: string; before: string; ink: string; w: number }[]
    const tag = `${os}${reduce ? ', reduced motion' : ''}`
    check(`header pills before the ring (${tag}): no border, no ring, text and caret stay`, pre.length >= 2 && pre.every(p => !p.border.startsWith('dotted') && /rgba\(0, 0, 0, 0\)|transparent/.test(p.border) && p.before === '0' && p.text.length > 1 && !/(, | \/ )0\)$/.test(p.ink)), JSON.stringify(pre))
    if (!reduce) await closeUp(head, `arrive-${os}-header-load`)
    await js(`window.__rings.forEach(([el, v]) => el.style.setProperty('--ring', v))`)
    const n = await js(`new Promise(r => requestAnimationFrame(() => r(${fades})))`) as number
    check(reduce ? 'reduced motion: the ring appears at once (no fade)' : `the ring fades in when it arrives (${tag})`, reduce ? n === 0 && await js(`[...document.querySelectorAll(${JSON.stringify(pills)})].every(el => getComputedStyle(el, '::before').opacity === '1')`) === true : n >= 2, String(n))
    await sleep(400)
    if (!reduce) await closeUp(head, `arrive-${os}-header-ringed`)
  }
  // the phone tab bar: a press sinks the glyph to .94 on the chrome's ease
  await open('/henry/', { phone: true })
  await phoneShot('arrive-phone-tab-rest')
  // a held touch doesn't keep :active in headless Chrome, so the press is forced on the button (CSS.forcePseudoState)
  await cdp('DOM.enable'); await cdp('CSS.enable')
  const root = (await cdp('DOM.getDocument')).result.root.nodeId, node = (await cdp('DOM.querySelector', { nodeId: root, selector: '.tabbar button' })).result.nodeId
  await cdp('CSS.forcePseudoState', { nodeId: node, forcedPseudoClasses: ['active'] }); await sleep(400)
  const press = await js(`(() => { const g = getComputedStyle(document.querySelector('.tabbar button .glyph')); return { transform: g.transform, ease: g.transitionTimingFunction } })()`) as { transform: string; ease: string }
  await phoneShot('arrive-phone-tab-press')
  await cdp('CSS.forcePseudoState', { nodeId: node, forcedPseudoClasses: [] })
  check('phone: a pressed tab glyph sinks to .94 on the chrome ease', /^matrix\(0\.94, 0, 0, 0\.94/.test(press.transform) && press.ease.startsWith('cubic-bezier(0.2, 0.8, 0.2, 1)'), JSON.stringify(press))
}
