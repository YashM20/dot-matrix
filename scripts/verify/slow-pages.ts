/**
 * The slow card pages (#794), one check per fix:
 * - PHYSICS' Wind Tunnel traced its first frame's two fields (about 28 streamlines) inside that frame. Its warm-up
 *   (`prepare`) now traces them a line a slice for the angle the first live frame draws at, and the frame draws the
 *   dots a cold one draws. While the card is drawing it asks for nothing: the host calls it on every render and holds
 *   the frames while a runner runs, so a drag into new angles would stall the wing.
 * - ARCADE's Pinball built its playfield felt by checking every lattice node against every part's point: most of the
 *   arcade chunk's start-up on the card page. It marks the nodes round each point once now, and gets the same points.
 * - WORKSHOP's Kintsugi missed a tap now and then (about 1 in 14 at 4x). Its world goes live on the frame that first
 *   sees a touch and reads the press only on a step after that, so a press seen on that frame alone, on two frames
 *   under a step apart, or by no frame, was gone by the next step. A lifted press the world never stepped with now
 *   stays down for it until one has. Also, a press renders the card, and a render that found the slot 1.5 s on not
 *   baked yet started a warm-up that held the frames; a card drawing its live frames asks for no warm-up now.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/slow-pages.ts`.
 */
import { dot480 } from '../../src/engine/theme/tokens'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import type { Pointer } from '../../src/engine/context'
import { worldReset } from '../../src/engine/physics/world'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

type Pt = [number, number]
const dotKey = (p: WidgetPreset, layers: ReturnType<WidgetPreset['layers']>) => sampleLayers(layers, p.grid, p.style, dot480)
  .map(d => `${d.x},${d.y},${d.r},${d.opacity},${d.color}`).join(';')
const drain = (step: () => boolean, max = 5000) => { let n = 0; while (n < max && step()) n++; return n }

async function tunnelChecks(assert: Assert) {
  const T = await import('../../src/widgets/boards/physics-tunnel')
  const F = await import('../../src/widgets/boards/physics-tunnel-flow')
  const { withChrome } = await import('../../src/widgets/chrome')
  const p = T.physicsTunnel, draw = withChrome(p), at = .8
  const dots = (t: number) => dotKey(p, draw({ t, data: { ...p.defaults }, grid: p.grid, pure: true }))
  const lines = (i: number) => { const f = F.fieldAt(i); return [...f.lines, f.tail].map(l => `${l.n}:${Array.from(l.x).join()}|${Array.from(l.y).join()}|${Array.from(l.t).join()}`).join(';') }
  const i0 = Math.floor(T.loopAngle(at) / F.STEP)
  // a field builds a line a call
  T.resetTunnel(); F.forgetFields(); T.forgetTunnelDrawn()
  const calls = 1 + drain(() => F.warmField(i0))
  const sliced = lines(i0) + lines(i0 + 1)
  F.forgetFields()
  const cold = lines(i0) + lines(i0 + 1)
  assert("slow pages: Wind Tunnel's warm-up traces a field a streamline a slice, the lines a frame traces bit for bit",
    calls >= 12 && sliced === cold, `${calls} calls for field ${i0}, same lines ${sliced === cold}`)
  // the card: its warm-up runs to the clock's angle, then is warm, and the first draw draws a cold draw's dots
  F.forgetFields()
  const run = p.prepare?.({ ...p.defaults }, false, () => at) as { step?: () => boolean } | undefined
  const slices = run?.step ? 1 + drain(run.step) : 0
  const again = p.prepare?.({ ...p.defaults }, false, () => at + .05), warm = dots(at + .05)
  F.forgetFields()
  const coldDots = dots(at + .05)
  assert("slow pages: Wind Tunnel warms its first frame's fields in slices, then asks for nothing, and draws a cold draw's dots",
    !!run && slices >= 1 && again === undefined && warm === coldDots, `runner ${!!run}, ${slices} slices, warm after ${again === undefined}, same ${warm === coldDots}`)
  // drawing: no warm-up, even for fields not traced yet; a fresh mount warms them
  F.forgetFields()
  p.layers({ t: 1, data: { ...p.defaults }, grid: p.grid })
  F.forgetFields()
  const drawing = p.prepare?.({ ...p.defaults }, false, () => 1.1)
  T.forgetTunnelDrawn()
  const mounted = p.prepare?.({ ...p.defaults }, false, () => 1.1)
  assert('slow pages: Wind Tunnel asks for no warm-up while it draws its frames (a drag never stalls), and warms on a fresh mount',
    drawing === undefined && !!mounted, `drawing ${drawing ? 'a runner' : 'none'}, fresh mount ${mounted ? 'a runner' : 'none'}`)
  T.resetTunnel(); T.forgetTunnelDrawn()
}

async function pinballChecks(assert: Assert) {
  const P = await import('../../src/widgets/boards/arcade-pinball-parts')
  const { BUMPERS, LANE_X, MID } = await import('../../src/game/pinball/table')
  // the felt as it was built before (#463): every node against every point
  const before = (): Pt[] => {
    const busy: Pt[] = [...P.guides, ...P.inlanes, ...P.deflector, ...P.slingEdges, ...P.laneWall, ...P.TARGET_PARTS.flatMap(t => t.edge)]
    const lamps: Pt[] = [...P.CENTRE_ARROWS, ...P.RETURN_ARROWS.flat(), ...P.orbitLamps, ...P.orbitArrows, ...P.LANE_LAMPS, P.apron, P.BONUS_LAMPS, P.bankLamps, P.outlaneLamps, [P.SHOOT_AGAIN]].flat()
    const near = (pts: Pt[], x: number, y: number, r: number) => pts.some(([a, b]) => Math.abs(a - x) < r && Math.abs(b - y) < r)
    const out: Pt[] = []
    for (let y = 24; y < 134; y += 4) for (let x = 8; x < LANE_X - 3; x += 4) {
      if (y < P.archY(x, 6)) continue
      if (BUMPERS.some(([bx, by]) => Math.hypot(x - bx, y - by) < 11)) continue
      if (near(lamps, x, y, 4) || near(busy, x, y, 3) || (y > 118 && Math.abs(x - MID) < 34) || (y > 112 && (x < 12 || x > 121))) continue
      out.push([x, y])
    }
    return out
  }
  let a = performance.now()
  const old = JSON.stringify(before()), oldMs = performance.now() - a
  a = performance.now()
  const now = JSON.stringify(P.felt()), nowMs = performance.now() - a
  assert("slow pages: Pinball's felt marks the nodes round each part once, and keeps the points it had",
    now === old && JSON.stringify(P.FELT) === old && P.FELT.length > 300, `${P.FELT.length} points, same ${now === old}; ${oldMs.toFixed(1)} ms before, ${nowMs.toFixed(1)} ms now`)
}

async function kintsugiChecks(assert: Assert) {
  // a copy of its own: nothing baked yet
  const mod = await import('../../src/widgets/boards/workshop-kintsugi.ts?slow=1' as string) as typeof import('../../src/widgets/boards/workshop-kintsugi')
  const { withChrome } = await import('../../src/widgets/chrome')
  const p = mod.matKintsugi, card = withChrome(p), data = { ...p.defaults }, hooks = mod.kintsugiHooks
  const fresh = !!mod.prepareKintsugi(data, false)
  // a live frame a cycle on bakes its own slot; the clock's slots stay unbaked
  card({ t: 30, grid: p.grid, data })
  const drawing = mod.prepareKintsugi(data, false), pressed = mod.prepareKintsugi({ ...data, k: 1 }, false)
  const reduced = !!mod.prepareKintsugi(data, true)
  hooks.warm.forgetDrawn()
  const remount = !!mod.prepareKintsugi(data, false)
  assert('slow pages: Kintsugi asks for no warm-up while it draws its frames (a press never holds them); a fresh mount, a remount and reduced motion still warm',
    fresh && drawing === undefined && pressed === undefined && reduced && remount && hooks.kintsugiWorld().mode === 'pristine',
    `fresh ${fresh}, drawing ${drawing ? 'a runner' : 'none'}, pressed ${pressed ? 'a runner' : 'none'}, reduced motion ${reduced}, remount ${remount}`)
  // the taps: the world reads a press on a step after the frame it goes live on, so a press seen on that frame alone, on
  // two frames under a step apart, or by no frame at all, stays down for it until a step has; a hovering mouse that
  // clicked somewhere else brings no press, and a pure draw takes none
  const w = hooks.kintsugiWorld(), t0 = 60, at = { x: 72, y: 73 }
  const P = (o: Partial<Pointer>): Pointer => ({ id: 3, ...at, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0, ...o })
  const down = P({ down: true, tDown: t0 + .03 }), up = P({ up: true, inside: false, tDown: t0 + .03, tUp: t0 + .09 })
  const taps = (frames: [number, Pointer[] | undefined, boolean?][]) => {
    worldReset(w)
    for (const [t, pointers, pure] of frames) card({ t, grid: p.grid, data, pointers, pure })
    return w.mode === 'pristine' ? 0 : w.live[1]
  }
  const got = {
    quick: taps([[t0, undefined], [t0 + .033, [down]], [t0 + .065, [down]], [t0 + .1, [up]], [t0 + .133, [up]], [t0 + .166, undefined]]),
    unseen: taps([[t0, undefined], [t0 + .2, [up]], [t0 + .3, [up]], [t0 + .4, undefined]]),
    held: taps([[t0, undefined], [t0 + .034, [down]], [t0 + .068, [down]], [t0 + .102, [down]], [t0 + .136, [up]], [t0 + .17, [up]], [t0 + .2, undefined]]),
    mouse: taps([[t0, undefined], ...[.1, .2, .3, .4].map((d, i): [number, Pointer[]] => [t0 + d, [P({ id: 1, tDown: 5, tUp: 5.1, x: 72 + i })]]), [t0 + .5, undefined]]),
    click: taps([[t0, undefined], [t0 + .1, [P({ id: 1, tDown: 5, tUp: 5.1 })]], [t0 + .2, [P({ id: 1, tDown: t0 + .15, tUp: t0 + .17 })]], [t0 + .3, [P({ id: 1, tDown: t0 + .15, tUp: t0 + .17 })]], [t0 + .4, undefined]]),
    pure: taps([[t0, undefined], [t0 + .2, [up], true], [t0 + .3, [up], true], [t0 + .4, undefined]]),
  }
  worldReset(w)
  assert('slow pages: a tap on Kintsugi breaks the plate when a step never saw it down (seen on the frame the plate goes live alone, or by no frame); a hover or a pure draw breaks nothing',
    got.quick === 1 && got.unseen === 1 && got.held === 1 && got.mouse === 0 && got.click === 1 && got.pure === 0, JSON.stringify(got))
}

export async function slowPagesChecks(assert: Assert) {
  await tunnelChecks(assert)
  await pinballChecks(assert)
  await kintsugiChecks(assert)
}

if (/verify[\\/]slow-pages\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('slow pages')
  await slowPagesChecks(assert)
  done()
}
