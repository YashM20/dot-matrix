/**
 * Dot control states (#358): one hover, press and focus grammar from `src/widgets/dot-controls.ts`. On the boards that
 * used to draw their own (instrument, heartbeat, scope, glyph, type) and every pond card (#393), for every control:
 *  - focus draws a ring in the kit's tone and size (`idle`, 1.3), so no focusable control goes without one;
 *  - the ring marches between two frames and holds still under reduced motion;
 *  - hover draws the kit's halo (`value` sites of the outline size), except where the card's own surface reacts
 *    instead (the XY pad and the mic ring, where a halo has no room, and every pond card's touch surface);
 *  - a pond card's touch surface marches its focus along the line under the label, clear of the scene (#393);
 *  - every CHARTS card's label switch and readout march their focus line, and hold it still under reduced motion (#408);
 *  - on every watch face, and on the switcher at each of its faces, the hover halo stays inside the control's box
 *    (plus the halo's reach) and inside the watch body, the case outline up to where the crown sits (#698).
 * On its own: `pnpm exec tsx scripts/verify/dot-states.ts`.
 */
import type { FrameContext } from '../../src/engine/context'
import type { Layer } from '../../src/engine/types'
import type { Control } from '../../src/engine/context'
import { LABEL_SWITCH, OUTLINE } from '../../src/widgets/dot-controls'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

/** Controls whose hover lifts the card's own surface instead of a halo (written down in each card), and touch surfaces. */
const OWN_HOVER = new Set(['inst-xy/x', 'scope-mic/mic'])
const ownHover = (id: string, c: Control) => OWN_HOVER.has(id) || c.gesture === 'surface'

export async function dotStateChecks(assert: Assert) {
  const { instrumentBoard } = await import('../../src/widgets/boards/instrument')
  const { heartbeatBoard } = await import('../../src/widgets/boards/heartbeat')
  const { scopeBoard } = await import('../../src/widgets/boards/scope')
  const { glyphLongpress } = await import('../../src/widgets/boards/glyph')
  const { typeAxesCard } = await import('../../src/widgets/boards/type')
  const { pondBoard } = await import('../../src/widgets/boards/pond')
  const cards: WidgetPreset[] = [...instrumentBoard, ...heartbeatBoard, ...scopeBoard, glyphLongpress, typeAxesCard, ...pondBoard]

  const frame = (p: WidgetPreset, t: number, ix: Partial<FrameContext> = {}) => p.layers({ t, data: { ...(p.defaults ?? {}) }, ...ix } as FrameContext)
  const rings = (ls: Layer[]) => ls.filter(l => l.tone === 'idle' && l.size === 1.3 && l.sites).map(l => l.sites!)
  const ring = (ls: Layer[]) => JSON.stringify(rings(ls))
  const halo = (ls: Layer[]) => ls.filter(l => l.tone === 'value' && l.size === OUTLINE.size && l.sites?.length).length
  const noRing: string[] = [], still: string[] = [], frozen: string[] = [], noHalo: string[] = [], offRow: string[] = []
  let n = 0, surfaces = 0
  for (const p of cards) for (const c of p.controls ?? []) {
    const id = `${p.id}/${c.key}`, rest = ring(frame(p, .35))
    const a = ring(frame(p, .35, { focus: c.key })), b = ring(frame(p, .55, { focus: c.key }))
    const ra = ring(frame(p, .35, { focus: c.key, reducedMotion: true })), rb = ring(frame(p, .55, { focus: c.key, reducedMotion: true }))
    n++
    if (a === rest) noRing.push(id)
    else if (a === b) still.push(id)
    if (ra !== rb) frozen.push(id)
    if (!ownHover(id, c) && halo(frame(p, .35, { hover: c.key })) <= halo(frame(p, .35))) noHalo.push(id)
    if (c.gesture === 'surface') {
      surfaces++
      const line = rings(frame(p, .35, { focus: c.key })).flat()
      if (line.length < 20 || line.some(([, y]) => y !== LABEL_SWITCH.row)) offRow.push(id)
    }
  }
  assert('dot states: every control on these boards draws the kit focus ring (idle, 1.3) on focus', n >= 38 && !noRing.length, `${n} controls, none: ${noRing.join(' ')}`)
  assert('dot states: the focus ring marches, and holds still under reduced motion', !still.length && !frozen.length, `still: ${still.join(' ')} / moving under reduced motion: ${frozen.join(' ')}`)
  assert('dot states: hover draws the kit halo (value, outline size), except the cards whose own surface reacts', !noHalo.length, noHalo.join(' '))
  const { chartsBoard } = await import('../../src/widgets/boards/charts')
  const chartIds: string[] = [], chartStill: string[] = [], chartMoving: string[] = []
  for (const p of chartsBoard as WidgetPreset[]) for (const c of p.controls ?? []) {
    const id = `${p.id}/${c.key}`, at = (t: number, rm: boolean) => ring(frame(p, t, { focus: c.key, reducedMotion: rm }))
    chartIds.push(id)
    if (at(.35, false) === ring(frame(p, .35)) || at(.35, false) === at(.55, false)) chartStill.push(id)
    if (at(.35, true) !== at(.55, true)) chartMoving.push(id)
  }
  assert('dot states: CHARTS focus lines march, and hold still under reduced motion (#408)', chartIds.length >= 2 && !chartStill.length && !chartMoving.length, `${chartIds.length} controls, no march: ${chartStill.join(' ')} / moving under reduced motion: ${chartMoving.join(' ')}`)
  await watchHaloChecks(assert, frame)
  assert('dot states: every pond touch surface marches its focus along the line under the label (#393)', surfaces === 9 && !offRow.length, `${surfaces} surfaces, off the row: ${offRow.join(' ')}`)
}

/** How far a halo may reach past its control's box: the outer glow ring sits 5.2 cells out. */
const HALO_REACH = 6
/** Hover dots on the watch board (#698): inside the control's box plus `HALO_REACH`, and inside the watch body. */
async function watchHaloChecks(assert: Assert, frame: (p: WidgetPreset, t: number, ix?: Partial<FrameContext>) => Layer[]) {
  const { facesCard, WATCH_FACES } = await import('../../src/widgets/boards/watch')
  const { CX, CY, ROUND, SQ, frameOf } = await import('../../src/widgets/boards/watch-kit')
  type Pt = [number, number]
  const glowSites = (ls: Layer[]) => new Set(ls.filter(l => l.tone === 'value' && l.size === OUTLINE.size && l.sites).flatMap(l => l.sites!.map(p => p.join())))
  /** The body runs 3 cells past the bezel on both cases: the round case's edge, the squircle's crown line. */
  const inBody = (id: string, [x, y]: Pt) => frameOf(id) === 'round'
    ? Math.hypot(x - CX, y - CY) <= ROUND.edge
    : (Math.abs(x - CX) / (SQ.a + 3)) ** SQ.n + (Math.abs(y - CY) / (SQ.b + 3)) ** SQ.n <= 1
  const cases: { id: string; p: WidgetPreset; face: string; data?: Record<string, number> }[] = [
    ...WATCH_FACES.map(f => ({ id: f.id, p: f, face: f.id })),
    ...WATCH_FACES.map((f, i) => ({ id: `${facesCard.id}@${f.id}`, p: facesCard, face: f.id, data: { face: i } })),
  ]
  const out: string[] = []
  let n = 0
  for (const { id, p, face, data } of cases) for (const c of p.controls ?? []) {
    const ix = { data: { ...(p.defaults ?? {}), ...data } }
    const rest = glowSites(frame(p, .35, ix)), hover = [...glowSites(frame(p, .35, { ...ix, hover: c.key }))].filter(k => !rest.has(k))
    const [bx, by, bw, bh] = c.box, pts = hover.map(k => k.split(',').map(Number) as Pt)
    const offBox = pts.filter(([x, y]) => x < bx - HALO_REACH || x > bx + bw + HALO_REACH || y < by - HALO_REACH || y > by + bh + HALO_REACH)
    const offBody = pts.filter(q => !inBody(face, q))
    n++
    if (!pts.length || offBox.length || offBody.length) out.push(`${id}/${c.key}: ${pts.length} hover dots, ${offBox.length} past the box, ${offBody.length} outside the body`)
  }
  assert('dot states: the watch hover halo stays inside its control and the watch body (#698)', n >= 9 && !out.length, `${n} controls; ${out.join('; ')}`)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/dot-states.ts')) {
  const { assert, done } = checker('dot states')
  await dotStateChecks(assert)
  done('dot states: all checks passed')
}
