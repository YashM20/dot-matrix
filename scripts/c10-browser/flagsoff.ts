/** C10 browser probe (scripts/c10-browser.ts): the xray flag off: no X-ray control anywhere, X does nothing, no palette action or shell command, no styles;
 * the widget toolbar and its MORE menu; with the flag on, the controls come back. */
import { sleep, cdp, js, check, shot, waitFor, count, text, key, typeText, move, cardPoint, open } from './shared'

/** The widget page's MORE menu is placed under its button within this many ms of a click (#589): the placement module
 * is a small lazy chunk served from localhost, so even a loaded CI runner fetches and runs it well inside 2 s; a
 * slower one means a visitor watches the menu sit in the corner. */
const MORE_PLACED_MS = 2000

// ── the xray flag off (the default): no control anywhere, X does nothing, no palette action, no shell command
export async function flagsoff(): Promise<void> {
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
