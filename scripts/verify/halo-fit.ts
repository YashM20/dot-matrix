/**
 * Halo fit (#736): on every card, hovering a control draws its halo (the kit's `value` sites of the outline size that
 * the resting frame doesn't have) within `HALO_REACH` cells of the control's box, and on the card: no halo site sits
 * more than `CARD_EDGE` past the card's outer cells, where the card would cut the dot in half. A halo is drawn round
 * the outline the card passes to `states` or `glow`, so a box smaller than what the card draws shows up here.
 * Controls whose hover draws no halo (the card's own surface reacts) have nothing to check.
 * On its own: `pnpm exec tsx scripts/verify/halo-fit.ts`.
 */
import type { FrameContext } from '../../src/engine/context'
import type { Layer } from '../../src/engine/types'
import { CARD_EDGE, OUTLINE } from '../../src/widgets/dot-controls'
import { checker, type Assert } from '../lib/check'

/** How far a halo may reach past its control's box: the outer glow ring sits 5.2 cells past the outline. */
export const HALO_REACH = 6

type Pt = [number, number]
/** The halo sites of a frame, as `x,y` keys. */
export const glowSites = (ls: Layer[]) =>
  new Set(ls.filter(l => l.tone === 'value' && l.size === OUTLINE.size && l.sites).flatMap(l => l.sites!.map(p => p.join())))

export async function haloFitChecks(assert: Assert) {
  const { uniquePresets } = await import('../lib/cards')
  const offBox: string[] = [], offCard: string[] = [], threw: string[] = []
  let n = 0, halos = 0
  for (const p of uniquePresets()) {
    if (!p.controls?.length) continue
    const frame = (hover?: string) => p.layers({ t: .35, data: { ...(p.defaults ?? {}) }, ...(hover && { hover }) } as FrameContext)
    let rest: Set<string>
    try { rest = glowSites(frame()) } catch (e) { threw.push(`${p.id}: ${(e as Error).message}`); continue }
    const { cols, rows } = p.grid
    for (const c of p.controls) {
      n++
      let hover: Set<string>
      try { hover = glowSites(frame(c.key)) } catch (e) { threw.push(`${p.id}/${c.key}: ${(e as Error).message}`); continue }
      const pts = [...hover].filter(k => !rest.has(k)).map(k => k.split(',').map(Number) as Pt)
      if (!pts.length) continue
      halos++
      const [bx, by, bw, bh] = c.box
      const past = pts.filter(([x, y]) => Math.max(bx - x, x - bx - bw, by - y, y - by - bh) > HALO_REACH)
      const off = pts.filter(([x, y]) => x < -CARD_EDGE || y < -CARD_EDGE || x > cols - 1 + CARD_EDGE || y > rows - 1 + CARD_EDGE)
      if (past.length) offBox.push(`${p.id}/${c.key} ${past.length} of ${pts.length}`)
      if (off.length) offCard.push(`${p.id}/${c.key} ${off.length} of ${pts.length}`)
    }
  }
  assert('halo fit: every card draws its resting and hover frames', !threw.length, threw.join('; '))
  assert(`halo fit: every hover halo stays within ${HALO_REACH} cells of its control's box (#736)`, n >= 200 && halos >= 75 && !offBox.length, `${n} controls, ${halos} halos; past the box: ${offBox.join(', ')}`)
  assert('halo fit: no hover halo site sits past the card edge (#736)', !offCard.length, offCard.join(', '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/halo-fit.ts')) {
  const { assert, done } = checker('halo fit')
  await haloFitChecks(assert)
  done()
}
