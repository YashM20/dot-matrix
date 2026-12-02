/**
 * Reduced motion on the ARCADE board in headless Chrome (#495). The card host runs no clock under reduced motion,
 * except for a game the visitor started (`WidgetPreset.playing`):
 *  - KNOCK holds a still until a press; after the press its frames advance;
 *  - POISE (turn-based, no `playing`) answers a press with one new still and then holds it;
 *  - KNOCK scrolled out of view and back holds a still again.
 * A card's frames are read as hashes of its canvas. PNGs in `.snapshots/arcade/`.
 *
 *   npx vite build && npx vite preview --port 4173 & npx tsx scripts/arcade-browser.ts http://localhost:4173/
 */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, sleep } from './lib/cdp'
import { checker } from './lib/check'

if (!findChrome()) { console.log('no Chrome found (set $CHROME)'); process.exit(0) }
const base = process.argv[2] ?? 'http://localhost:4173/'
const OUT = join(import.meta.dirname, '../.snapshots/arcade')
mkdirSync(OUT, { recursive: true })
const { assert, done } = checker('arcade browser')
const p = await launch(1280, 900)

const card = (id: string) => JSON.stringify(`[data-card-id="${id}"]`)
/** A hash of what the card's canvas shows now. */
const hash = (id: string) => p.js<number>(`(() => { const c = document.querySelector(${card(id)} + ' canvas'); if (!c) return 0; const d = c.toDataURL(); let h = 0; for (let i = 0; i < d.length; i += 3) h = (h * 31 + d.charCodeAt(i)) | 0; return h })()`)
/** Distinct frames the card shows over `n` reads `gap` ms apart. */
async function frames(id: string, n = 5, gap = 300): Promise<number> {
  const seen = new Set<number>()
  for (let i = 0; i < n; i++) { seen.add(await hash(id)); await sleep(gap) }
  return seen.size
}
/** A mouse click in the middle of a card control, held like a real one (a press and release inside one frame merge, and a
 *  still card never sees the button go down), then the mouse leaves the card. */
async function press(id: string, key: string) {
  const c = await p.js<{ x: number; y: number }>(`(() => { const r = document.querySelector(${card(id)} + ' [data-dot-focus="${key}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await p.mouse('mouseMoved', c.x, c.y, 0); await p.mouse('mousePressed', c.x, c.y); await sleep(120); await p.mouse('mouseReleased', c.x, c.y)
  await p.mouse('mouseMoved', 4, 4, 0)
}

try {
  await p.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
  await p.cdp('Page.navigate', { url: new URL('arcade/', base.replace(/\/?$/, '/')).href })
  const found = await p.waitFor(`!!document.querySelector(${card('arc-knock')} + ' [data-dot-focus="knock"]') && !!document.querySelector(${card('arc-poise')} + ' canvas')`, 60000)
  assert('the arcade board shows KNOCK and POISE with their controls', found)
  if (!found) throw new Error('no arcade cards')
  assert('reduced motion is on in the page', await p.js<boolean>(`matchMedia('(prefers-reduced-motion: reduce)').matches`))
  await sleep(1500)

  const idle = await frames('arc-knock', 4)
  assert('KNOCK holds a still before a press', idle === 1, `${idle} frames`)
  await press('arc-knock', 'knock')
  await sleep(300)
  const playing = await frames('arc-knock', 6, 250)
  await p.shot(join(OUT, 'knock-playing.png'))
  assert('after a press, the KNOCK game runs: its frames advance', playing >= 2, `${playing} distinct frames in 1.5 s`)

  await press('arc-poise', 'side')
  await sleep(600)
  const poise = await frames('arc-poise', 4)
  assert('POISE (no clock opt-in) takes the press as one move and holds still', poise === 1, `${poise} frames`)

  // KNOCK leaves the view (a spacer pushes the page down) and comes back: a still again
  await p.js(`(document.body.append(Object.assign(document.createElement('div'), { id: 'probe-spacer', style: 'height: 6000px' })), scrollTo(0, document.documentElement.scrollHeight), 1)`)
  await sleep(800)
  await p.js(`(scrollTo(0, 0), document.querySelector(${card('arc-knock')}).scrollIntoView({ block: 'center' }), 1)`)
  await sleep(800)
  const back = await frames('arc-knock', 4)
  await p.shot(join(OUT, 'knock-back.png'))
  assert('KNOCK that left the view holds a still when it comes back', back === 1, `${back} frames`)
  assert('no console errors or exceptions', p.logs.length === 0, p.logs.slice(0, 3).join(' | '))
} finally { await p.close() }
done('All arcade browser checks passed')
