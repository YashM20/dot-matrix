/** C10 browser probe (scripts/c10-browser.ts): Remix in DOTS (OPEN IN CODE, OPEN IN COMPOSE) and the Konami boss. */
import { sleep, js, check, shot, waitFor, count, text, key, move, cardPoint, offCard, open } from './shared'

// ── remix in DOTS
export async function remix(): Promise<void> {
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
// ── Konami
export async function konami(): Promise<void> {
  await open('?board=metro'); await sleep(1200)
  for (const k of ['ArrowUp', 'ArrowUp', 'ArrowDown', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowLeft', 'ArrowRight', 'b', 'a']) await key(k)
  check('Konami code opens the boss card', await waitFor(`!!document.querySelector('.pal-boss [data-card-id="lv-queen"]')`, 3000))
  await sleep(1400)
  await shot('08-boss')
  await key('Escape')
  check('Esc flees the boss', (await count('.pal-boss')) === 0)
}
