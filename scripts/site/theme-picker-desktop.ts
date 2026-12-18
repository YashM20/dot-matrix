/** The theme picker probe on a desktop (scripts/site/theme-picker.ts): hover intent, preview, the wipe, keys, share links, ⌘K and URL params. */
import { centreOf, check, click, copyLink, glide, holdWipe, html, js, key, move, open, palette, shot, sleep, solid, stored, vts, waitFor, type Box } from './theme-picker-kit'

/** Runs the desktop sections and returns where THEME sits in the header, for the sections after it. */
export async function desktopChecks(): Promise<Box> {
  // ── desktop: hover intent, live preview, a pick and its wipe ──
  await open('/')
  const btn = (await centreOf('.theme-menu-btn'))!
  check('THEME sits right after DISPLAY ▾ in the header', await js(`document.querySelector('.skin-switch')?.nextElementSibling?.classList.contains('theme-switch')`) === true)
  // timed in the page (a busy machine stretches the round trips): when the mouse arrived, when the popover appeared
  await js(`new MutationObserver((_, o) => { if (document.querySelector('.theme-pop')) { window.__popAt = performance.now(); o.disconnect() } }).observe(document.body, { childList: true, subtree: true }); window.__t0 = performance.now()`)
  await move(btn.x, btn.y)
  check('hover intent: open, after ≥ 100 ms of rest', await waitFor('!!document.querySelector(".theme-pop")', 3000) && await js('window.__popAt - window.__t0 >= 99') === true, String(await js('window.__popAt - window.__t0')))
  check('hover-opened: focus stays outside the popover', await js('!document.querySelector(".theme-pop").contains(document.activeElement)') === true)
  const cobalt = (await centreOf('.theme-pop [data-accent="cobalt"][role=option]'))!
  await move(btn.x, cobalt.y - 30); await move(cobalt.x, cobalt.y); await sleep(60)
  const pv = await js(`(() => { const p = document.querySelector('.theme-pop'); return { pop: p.dataset.accent, page: document.documentElement.dataset.accent, red: getComputedStyle(p).getPropertyValue('--red').trim(), pageRed: getComputedStyle(document.documentElement).getPropertyValue('--red').trim() } })()`) as { pop: string; page: string; red: string; pageRed: string }
  await shot('popover-preview')
  check('live preview: hovering cobalt re-tints the popover only', pv.pop === 'cobalt' && pv.page === 'signal' && pv.red !== pv.pageRed, JSON.stringify(pv))
  const light = (await centreOf('.theme-pop .theme-seg [role=radio]:nth-child(2)'))!
  await move(light.x, light.y); await sleep(60)
  check('live preview: hovering LIGHT shows the popover on paper', await js(`document.querySelector('.theme-pop').dataset.scheme`) === 'light' && await html('scheme') === 'dark')
  await move(cobalt.x, cobalt.y); await sleep(30)
  // the hovered accent's line above the swatches can wrap differently, moving the row: measure where it is now
  const at = (await centreOf('.theme-pop [data-accent="cobalt"][role=option]'))!
  const before = await vts()
  await js('window.__hold = true')
  await click(at.x, at.y)
  // the wipe held at 25% and 55% (its animation paused), to look at (.snapshots/t5/wipe-*.png)
  await waitFor(`document.getAnimations().some(a => a.animationName === 'theme-wipe')`, 2000)
  await holdWipe('wipe-accent')
  await sleep(150)
  check('the popover stays open through the wipe (the mouse did not move)', await js('!!document.querySelector(".theme-pop")') === true, String(await js('window.__ev.slice(-12).join(" | ")')))
  check('a click on cobalt switches the page', await waitFor(`document.documentElement.dataset.accent === 'cobalt'`, 3000))
  const vt = await js('window.__vt.at(-1)') as { x: number; y: number; wipe: boolean } | undefined
  await waitFor('!!window.__vt.at(-1)?.ran', 2000)
  check('the transition runs the theme-wipe mask animation (not skipped)', await js('window.__vt.at(-1)?.ran') === 'wipe', String(await js('window.__vt.at(-1)?.ran')))
  check('one view transition, its wipe starting at the pressed swatch', (await vts()) === before + 1 && !!vt?.wipe && Math.abs(vt.x - at.x) <= 2 && Math.abs(vt.y - at.y) <= 2, JSON.stringify({ vt, at }))
  check('the pick is stored', (await stored())?.includes('"cobalt"') === true, String(await stored()))
  check('the wipe cleans up (class and origin vars gone)', await waitFor(`!document.documentElement.classList.contains('theme-wipe') && !document.documentElement.style.getPropertyValue('--wipe-x')`, 4000))
  // glide out the way a mouse does (a hop of hundreds of px skips the boundary events), to a point inside the viewport:
  // past the right edge the mouse has left the page, and Chrome may send nothing at all
  await glide(at.x, at.y, 120, 700)
  check('hover-opened popover closes once the mouse leaves', await waitFor('!document.querySelector(".theme-pop")', 2000))

  // ── keyboard ──
  await js(`document.querySelector('.theme-menu-btn').focus()`)
  await key('Enter', 'Enter', 13)
  check('Enter opens it with focus on the current scheme', await waitFor(`document.activeElement?.matches('.theme-pop [role=radio][aria-checked=true]')`, 3000))
  await js('window.__hold = true')
  await key('ArrowRight', 'ArrowRight', 39)
  await holdWipe('wipe-scheme')
  check('ArrowRight picks the next scheme (system → light)', await waitFor(`document.documentElement.dataset.scheme === 'light'`, 3000) && (await stored())?.includes('"light"') === true)
  await js('new Promise(r => setTimeout(r, 900))')
  await key('Escape', 'Escape', 27)
  check('Escape closes and returns focus to THEME', await waitFor(`!document.querySelector('.theme-pop') && document.activeElement?.classList.contains('theme-menu-btn')`, 2000))
  // the solid popover (DESIGN.md › Chrome components › menu): no blur, an opaque surface, rows at least 30 px on a mouse
  await js(`document.querySelector('.theme-menu-btn').click()`); await waitFor('!!document.querySelector(".theme-pop .theme-seg button")', 3000)
  const pop = await solid('.theme-pop', '.theme-seg button, .theme-share, .theme-contrast')
  await key('Escape', 'Escape', 27)
  await js(`document.querySelector('.skin-menu-btn').click()`); await waitFor('!!document.querySelector(".skin-menu [role=menuitemradio]")', 3000)
  const disp = await solid('.skin-menu', '[role=menuitemradio]')
  await key('Escape', 'Escape', 27)
  // #539: the menus' arrow keys and placement load lazily; focus on open and Escape must not wait for them (a menu
  // left open here kept focus and swallowed the next ⌘K)
  check('DISPLAY ▾ opened by a click takes focus and closes on Escape on its first open (#539)', await waitFor(`!document.querySelector('.skin-menu') && document.activeElement?.classList.contains('skin-menu-btn')`, 2000))
  check('THEME and DISPLAY ▾ are solid popovers (no blur, opaque) with rows of 30 px or more', typeof pop === 'number' && pop >= 30 && typeof disp === 'number' && disp >= 30, JSON.stringify({ pop, disp }))

  // ── share-link opt-in, through ⌘K "Copy deep link" ──
  const plain = await copyLink()
  check('share opt-in off: a copied link has no theme', !!plain && !plain.includes('theme='), String(plain))
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-share")', 3000)
  await js(`document.querySelector('.theme-share').click()`)
  check('the opt-in is a switch and is stored', await js(`document.querySelector('.theme-share').getAttribute('aria-checked') === 'true' && localStorage.getItem('dot480:share-theme') === '1'`) === true)
  await key('Escape', 'Escape', 27)
  const themed = await copyLink()
  check('share opt-in on: the link carries ?theme=light_cobalt', !!themed && new URL(themed).searchParams.get('theme') === 'light_cobalt', String(themed))

  // ── ⌘K commands ──
  await palette('theme', /Theme: /)
  const rows = await js(`[...document.querySelectorAll('.pal-item')].map(e => e.textContent)`) as string[]
  check('⌘K lists "Theme: system / light / dark", not the raw theme ids', ['Theme: system', 'Theme: light', 'Theme: dark'].every(t => rows.some(r => r.includes(t))) && !rows.some(r => /(dark|light)_(signal|amber|phosphor|cyan|cobalt|vite|magenta)/.test(r)), rows.slice(0, 12).join(' | '))
  await key('Escape', 'Escape', 27); await sleep(100)
  await palette('accent magenta', /Accent: magenta/)
  check('⌘K "accent magenta" ranks "Accent: magenta" first', (await js(`document.querySelector('.pal-item')?.textContent`) as string)?.includes('Accent: magenta'))
  await key('Enter', 'Enter', 13)
  check('…and runs it', await waitFor(`document.documentElement.dataset.accent === 'magenta'`, 3000))
  await sleep(900)
  await palette('accent next', /Accent: next/)
  await key('Enter', 'Enter', 13)
  check('⌘K "Accent: next" cycles (magenta → signal)', await waitFor(`document.documentElement.dataset.accent === 'signal'`, 3000))

  // ── URL params ──
  await open('/?theme=light_vite')
  check('?theme=light_vite applies and is not stored', await html('scheme') === 'light' && await html('accent') === 'vite' && await stored() === null)
  await open('/?scheme=dark&accent=cyan', { os: 'light' })
  check('?scheme=dark&accent=cyan applies', await html('scheme') === 'dark' && await html('accent') === 'cyan')
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop [data-accent=amber]")', 3000)
  const amber = (await centreOf('.theme-pop [data-accent="amber"][role=option]'))!
  await click(amber.x, amber.y)
  await waitFor(`document.documentElement.dataset.accent === 'amber'`, 3000)
  check('a pick drops the theme params from the URL and stores what was shown', await js(`!/[?&](theme|scheme|accent)=/.test(location.search)`) === true && await stored() === '{"scheme":"dark","accent":"amber"}', `${await js('location.search')} ${await stored()}`)
  return btn
}
