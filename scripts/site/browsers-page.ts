/**
 * The page side of `scripts/site/browsers.ts` (#590): the slice of Playwright's API it uses (Playwright is installed
 * outside the project, so its types aren't here) and the board steps, written once for all three browsers.
 */
export interface PwLocator {
  nth(i: number): PwLocator
  first(): PwLocator
  locator(selector: string): PwLocator
  evaluate<R>(fn: (el: Element) => R): Promise<R>
  screenshot(o?: { animations?: 'disabled' | 'allow'; timeout?: number }): Promise<Buffer>
}
export interface PwPage {
  goto(url: string, o?: { waitUntil?: 'load' | 'domcontentloaded'; timeout?: number }): Promise<unknown>
  evaluate<R, A = undefined>(fn: (arg: A) => R | Promise<R>, arg?: A): Promise<R>
  waitForFunction<A>(fn: (arg: A) => unknown, arg?: A, o?: { timeout?: number; polling?: number }): Promise<unknown>
  waitForTimeout(ms: number): Promise<void>
  locator(selector: string): PwLocator
  keyboard: { press(key: string): Promise<void>; type(text: string): Promise<void> }
  on(event: 'pageerror', fn: (e: Error) => void): void
  on(event: 'console', fn: (m: { type(): string; text(): string }) => void): void
  close(): Promise<void>
}
export interface PwContext {
  addInitScript(script: string): Promise<unknown>
  clock: { setFixedTime(time: Date): Promise<void> }
  newPage(): Promise<PwPage>
  close(): Promise<void>
}
export interface PwBrowser {
  version(): string
  newContext(o: { viewport: { width: number; height: number }; deviceScaleFactor: number; colorScheme: 'light' | 'dark'; reducedMotion: 'reduce' }): Promise<PwContext>
  close(): Promise<void>
}
export interface PwBrowserType { launch(o?: { channel?: string }): Promise<PwBrowser> }
export interface PwModule { chromium: PwBrowserType; webkit: PwBrowserType; firefox: PwBrowserType }

/** Board cards (a card's surface is `.skin-surface > .dot-svg` or `.skin-surface > canvas`, src/components/DotCanvas.tsx). */
export const CARD = '.board-grid [data-card-id]'
const SURFACE = { svg: '.skin-surface > .dot-svg', canvas: '.skin-surface > canvas' } as const
const PALETTE_ROW = 'Renderer: canvas'
// no smooth scrolling on board pages (and reduced motion is on): plain scrolls land at once
const toTop = (page: PwPage) => page.evaluate(() => scrollTo(0, 0))
const ok = (p: Promise<unknown>) => p.then(() => true, () => false)

/**
 * Wait for the board, walk it card by card (every card mounts), back to the top, then wait until the cards hold
 * still: the same card list and the same SVG markup sizes over three polls 300 ms apart (at most 18 s).
 */
export async function settle(page: PwPage): Promise<{ cards: number; scheme: string; still: boolean }> {
  await page.waitForFunction(sel => !!document.querySelector(sel) && !document.querySelector('.view-loading'), CARD, { timeout: 30_000 })
  // each card into view in turn, until a walk finds no new card (a board may mount its cards as they near the viewport)
  await page.evaluate(async sel => {
    for (let seen = -1, n = 0; n !== seen;) {
      seen = n
      const cards = [...document.querySelectorAll(sel)]
      for (const c of cards) { c.scrollIntoView({ block: 'center' }); await new Promise(r => setTimeout(r, 40)) }
      await new Promise(r => setTimeout(r, 300))
      n = document.querySelectorAll(sel).length
    }
  }, CARD)
  await toTop(page)
  let last = '', same = 0
  for (let i = 0; i < 60 && same < 3; i++) {
    await page.waitForTimeout(300)
    const now = await page.evaluate(sel => [...document.querySelectorAll(sel)].map(c => `${c.getAttribute('data-card-id')}:${c.querySelector('.skin-surface > .dot-svg')?.innerHTML.length ?? (c.querySelector('.skin-surface > canvas') ? 'canvas' : '-')}`).join('|'), CARD)
    same = now === last ? same + 1 : 0
    last = now
  }
  const s = await page.evaluate(sel => ({ cards: document.querySelectorAll(sel).length, scheme: document.documentElement.dataset.scheme ?? '' }), CARD)
  return { ...s, still: same >= 3 }
}

/** The cards the SVG renderer drew, by their index among the board's cards. */
export const svgCards = (page: PwPage) => page.evaluate(sel => [...document.querySelectorAll(sel)].flatMap((c, index) =>
  c.querySelector('.skin-surface > .dot-svg svg') ? [{ index, id: c.getAttribute('data-card-id') ?? '?' }] : []), CARD)

/** One card's surface, centred in the viewport first, so both shots of a card see the same page around it. */
export async function shoot(page: PwPage, index: number, kind: keyof typeof SURFACE): Promise<Buffer> {
  const loc = page.locator(CARD).nth(index).locator(SURFACE[kind]).first()
  await loc.evaluate(el => el.scrollIntoView({ block: 'center', inline: 'center' }))
  await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))
  return loc.screenshot({ animations: 'disabled', timeout: 15_000 })
}

/**
 * Run one palette row (Ctrl+K, type `query`, click the row reading `row`) the way a visitor would, and wait for its
 * toast (`toast` matches the start of it) to show and fade, so no toast sits over a card in a shot. '' or the problem.
 */
async function palette(page: PwPage, query: string, row: string, toast: string): Promise<string> {
  await page.keyboard.press('ControlOrMeta+k')
  if (!await ok(page.waitForFunction(() => document.activeElement?.classList.contains('pal-input'), undefined, { timeout: 10_000 }))) return `the palette did not open on Ctrl+K (for "${row}")`
  await page.keyboard.type(query)
  const listed = (t: string) => [...document.querySelectorAll('.pal-item .pal-text')].some(e => e.textContent === t)
  if (!await ok(page.waitForFunction(listed, row, { timeout: 5000 }))) return `the palette lists no "${row}" row`
  await page.evaluate(t => [...document.querySelectorAll<HTMLElement>('.pal-item')].find(li => li.querySelector('.pal-text')?.textContent === t)?.click(), row)
  const said = (t: string) => !document.querySelector('dialog.pal-backdrop[open]') && (document.querySelector('.pal-toast span')?.textContent ?? '').startsWith(t)
  if (!await ok(page.waitForFunction(said, toast, { timeout: 5000 }))) return `"${row}" ran without its "${toast}" toast`
  await ok(page.waitForFunction(() => !document.querySelector('.pal-toast span'), undefined, { timeout: 6000 }))
  return ''
}

/**
 * Freeze the master clock with the palette's time machine (`freeze()` in src/components/xray/actions.ts pauses
 * `sharedClock()`), before the first shot: no card frame advances between a card's two shots. Playwright's clock
 * fixes `Date` for the minute-tick cards; this stops board time, which runs on performance.now and frames.
 */
export const freezeClock = (page: PwPage) => palette(page, 'time machine freeze', 'Time machine: freeze and scrub the board', 'time machine')

/**
 * Every card onto the canvas renderer through the palette ("Renderer: canvas", listed with Pro on): the override is the
 * X-ray store's (src/components/xray/store.ts), it needs no test hook. Waits for the `indexes` cards to hold a canvas,
 * then for the canvases to draw. '' or the problem.
 */
export async function forceCanvas(page: PwPage, indexes: number[]): Promise<string> {
  await toTop(page)
  const ran = await palette(page, 'renderer canvas', PALETTE_ROW, 'renderer: canvas')
  if (ran) return `${ran} (is Pro on?)`
  const switched = ({ sel, idx }: { sel: string; idx: number[] }) => {
    const cs = document.querySelectorAll(sel)
    return idx.every(i => !!cs[i]?.querySelector('.skin-surface > canvas') && !cs[i].querySelector('.skin-surface > .dot-svg'))
  }
  if (!await ok(page.waitForFunction(switched, { sel: CARD, idx: indexes }, { timeout: 10_000 }))) return 'the SVG cards did not switch to the canvas renderer'
  await toTop(page)
  // a canvas draws in a layout effect, then again once its backing scale is measured
  await page.waitForTimeout(800)
  return ''
}
