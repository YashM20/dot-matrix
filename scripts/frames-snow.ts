/**
 * Checks for the FRAMES board's filling station in the snow (#934, src/widgets/boards/frames-snow*.ts):
 * - Determinism and the loop: the same t gives the same dots in any call order; t, t + 32 s and t + 3200 s are
 *   bit-equal; the loop moves.
 * - The one red: red dots only on the price sign, in every frame, the lamps out too; the car's tail lamps are grey.
 * - The picture at t = 0: the lamps on, the car waiting at the pumps with its lights on, its tracks in the snow.
 * - The story: lights far up the road, then near; the car side on at the pump; gone again; its tracks fill in.
 * - Snow: a flake only ever lightens a cell (no dark ring on the lit snow); it falls from frame to frame.
 * - Lamps: the flicker never shows more than three flashes in a second and ends on; a tap on the canopy starts it,
 *   held or quick, and so does the visitor's first tap when only the worker has drawn; Enter on the station starts
 *   it; the card is back on the loop's own frame after it.
 * - Drag: the snow near the finger moves with it; the card comes back to the loop's frame once the gusts are over.
 * - Wind: the arrow keys' step changes the readout, and the flakes carry on from where they were (no jump).
 * - Reduced motion: a still with the car at the pump; a tap or Enter switches the lamps off and on; a drag moves snow.
 * - Pure draws change nothing; the worker build draws the idle frames this thread draws and never reads input;
 *   idle frames go to the worker, the visitor's marks keep the card here.
 * - Frame time: the card's frame ≤ 4 ms (warn-only).
 * Run by `./frames.ts`'s group list (`frames-snow` in scripts/verify/groups.ts); also alone: `pnpm exec tsx scripts/frames-snow.ts`.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { Pointer } from '../src/engine/context'
import type { DotInstance } from '../src/engine/types'
import type { WidgetContext, WidgetPreset } from '../src/widgets/types'

type Assert = (name: string, cond: boolean, detail?: string) => void
const FILE = fileURLToPath(import.meta.url)

async function load() {
  const [card, scene, paint, sampler, tokens, types] = await Promise.all([
    import('../src/widgets/boards/frames-snow-card'), import('../src/widgets/boards/frames-snow'), import('../src/widgets/boards/frames-snow-paint'),
    import('../src/engine/sampler/gridSampler'), import('../src/engine/theme/tokens'), import('../src/widgets/types'),
  ])
  const p = card.framesSnow, th = tokens.dot480
  // a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
  const ctxOf = (q: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: q.grid, ...extra, data: { ...q.defaults, ...extra.data } })
  const frameOf = (q: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampler.sampleLayers(types.withChrome(q)(ctxOf(q, t, extra)), q.grid, q.style, th)
  const frame = (t: number, extra: Partial<WidgetContext> = {}) => frameOf(p, t, extra)
  const hash = (d: DotInstance[], below = 0) => createHash('sha1').update(d.filter(x => x.y >= below).map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
  return { card, scene, paint, types, p, th, ctxOf, frameOf, frame, hash }
}
const pointer = (x: number, y: number, down: boolean, t: number, id = 1): Pointer => ({ id, x, y, inside: true, down, tDown: t, tUp: down ? 0 : t, vx: 0, vy: 0, pressure: down ? .5 : 0 })

/** The child: the worker build's view (a `WorkerGlobalScope`), its idle frames' hashes, and whether input reached its state. */
async function child() {
  ;(globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope = class {}
  const k = await load()
  const hashes = [1, 12.5, 21, 25].map(t => k.hash(k.frame(t)))
  k.frame(30, { pointers: [pointer(120, 50, true, 30)] }); k.frame(30.1, { pointers: [{ ...pointer(120, 50, false, 30), up: true }] })
  const s = k.card.snowState()
  console.log(JSON.stringify({ hashes, untouched: s.flick === null && s.gusts === 0 && !k.p.localState!() }))
}
function workerRun(): Promise<{ hashes: string[]; untouched: boolean }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => { try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`frames-snow child exited ${code}: ${text.slice(-300)}`)) } })
  })
}

export async function snowChecks(assert: Assert): Promise<void> {
  const k = await load(), { card, scene, p, th, frame, hash } = k, P = scene.P, pitch = p.grid.pitch!, Y0 = 10
  const reset = card.resetSnow
  reset()
  const isRed = (d: DotInstance) => d.r > 0 && (d.color === th.dotActive || d.color === th.dotActiveDim)
  const [sx0, sy0, sx1, sy1] = scene.SIGN
  const onSign = (d: DotInstance) => d.x >= sx0 * pitch && d.x <= (sx1 + 1) * pitch && d.y >= (sy0 + Y0) * pitch && d.y <= (sy1 + 1 + Y0) * pitch
  const below = Y0 * pitch

  // determinism, the loop, the red
  const times = Array.from({ length: P * 2 }, (_, f) => f / 2), first = new Map<number, string>()
  for (const t of [...times].reverse()) first.set(t, hash(frame(t)))
  let order = 0, wrap = 0, red = 0
  const bad: string[] = []
  for (const t of times) {
    const d = frame(t), h = hash(d), r = d.filter(isRed)
    if (h !== first.get(t)) order++
    if (hash(frame(t + P)) !== h || (t % 4 === 0 && hash(frame(t + 100 * P)) !== h)) { wrap++; if (bad.length < 3) bad.push(`t=${t}`) }
    if (r.length < 20 || r.some(x => !onSign(x))) { red++; if (bad.length < 3) bad.push(`t=${t} red ${r.length}, off the sign ${r.filter(x => !onSign(x)).length}`) }
  }
  assert('snow: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('snow: t, t + 32 s and t + 3200 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('snow: the red is the price sign only, in every frame', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('snow: the loop moves', new Set(first.values()).size > P * 2 - 2)

  // the picture at t = 0 and the story (story time runs STORY ahead of loop time: `at` is a story time's loop time)
  const big = () => k.paint.snowBig, at = (s: number) => (((s - scene.STORY) % P) + P) % P
  frame(0)
  const car0 = scene.carAt(0), tracks0 = Array.from({ length: 192 }, (_, x) => scene.trackAt(x, 0)).filter(v => v > .1).length
  assert('snow: at t = 0 the lamps are on, the car waits at the pumps with its lights on, its tracks show', big().on.length === 4 && big().head.length === 1 && car0.kind === 'side' && car0.front === scene.FRONT_PARK && tracks0 > 20,
    `${big().on.length} lamps, ${big().head.length} head lights, car ${car0.kind}, ${tracks0} track columns`)
  const cars = [5, 11, 14.5, 21, 26, 29].map(s => scene.carAt(at(s))), sOf = (c: (typeof cars)[number]) => (c.kind === 'front' ? c.s : -1), fOf = (c: (typeof cars)[number]) => (c.kind === 'side' ? c.front : -1)
  assert('snow: a car comes up the road, waits at the pump and leaves', cars[0].kind === 'none' && sOf(cars[1]) >= 0 && sOf(cars[1]) < .3 && sOf(cars[2]) > .8 && fOf(cars[3]) === scene.FRONT_PARK && fOf(cars[4]) > scene.FRONT_PARK && cars[5].kind === 'none',
    cars.map(c => c.kind).join(', '))
  frame(at(21))
  const tailRed = big().tail.length > 0 && frame(at(21)).filter(isRed).every(onSign)
  assert('snow: the waiting car\'s lamps are lit and its tail lamps are not red', big().head.length === 1 && tailRed)
  const deep = scene.trackAt(150, at(scene.laidAt(150) + .5)), filled = scene.trackAt(150, at(scene.laidAt(150) + scene.FILL + .5))
  assert('snow: the tracks are deep just after the car and filled in after 16 s', deep > .9 && filled === 0, `${deep.toFixed(2)} → ${filled.toFixed(2)}`)

  // snow: a flake only ever lightens a cell. Over the bright pool it melts in, with no dark ring round it (#934: the
  // near flakes were big dots that left a dark ring on the lit snow). Checked above the car's rows with no car about.
  const base = (await import('../src/widgets/boards/frames-snow-base')).baseAt(scene.ON)
  let darker = 0, lifted = 0
  for (const t of [at(5), at(6), at(7)]) {
    const cells = p.layers(k.ctxOf(p, t))[1].field.cells!
    for (let y = Y0; y < Y0 + scene.CAR_TOP - 2; y++) for (let x = 0; x < 192; x++) {
      const i = y * 192 + x
      if (cells.data[i] < base.fine[i] - 1e-6) darker++
      else if (cells.data[i] > base.fine[i] + 1e-6) lifted++
    }
  }
  assert('snow: falling snow only lightens the picture, never a dark ring on the lit snow', darker === 0 && lifted > 600, `${darker} cells darker, ${lifted} lifted`)
  const moved = hash(frame(3)) !== hash(frame(3 + 1 / 15))
  assert('snow: it falls from frame to frame', moved)

  // the lamps' flicker: never more than three flashes a second; it ends on
  let flashes: number[] = [], prev = scene.ON
  for (let s = 0; s < scene.FLICKER + .5; s += 1 / 120) { const l = scene.lampAt(s); if (l > scene.OUT && prev === scene.OUT) flashes.push(s); prev = l }
  const worst = Math.max(...flashes.map(a => flashes.filter(b => b >= a && b < a + 1).length))
  assert('snow: the lamps flicker at most 3 times a second and end on', worst <= 3 && scene.lampAt(scene.FLICKER) === scene.ON && scene.lampAt(.05) === scene.OUT, `${flashes.length} flashes, ${worst} in a second`)

  // a tap on the canopy: held, quick, the first when only the worker has drawn, and Enter
  const cx = 130, cy = 41 + Y0, tapAt = (t: number, quick: boolean, extra: Partial<WidgetContext> = {}) => {
    if (!quick) frame(t, { ...extra, pointers: [pointer(cx, cy, true, t)] })
    frame(t + .05, { ...extra, pointers: [{ ...pointer(cx, cy, false, t), up: true }] })
  }
  const tapBad: string[] = []
  for (const quick of [false, true]) {
    reset(); frame(40); frame(40.1)
    if (p.localState!()) tapBad.push('idle stays here')
    tapAt(40.2, quick)
    if (card.snowState().flick === null || !p.localState!()) tapBad.push(`${quick ? 'quick' : 'held'} tap lost`)
    // this thread's first frame, after the worker drew every frame so far
    reset(); tapAt(50, quick)
    if (card.snowState().flick === null || !p.localState!()) tapBad.push(`${quick ? 'quick' : 'held'} first tap lost`)
  }
  reset(); frame(60); frame(60.1, { focus: 'lamps', data: { lamps: 1 } }); frame(60.2, { focus: 'lamps' })
  if (card.snowState().flick === null) tapBad.push('Enter lost')
  assert('snow: a tap on the canopy (held, quick, the first after the worker\'s frames) and Enter flicker the lamps', !tapBad.length, tapBad.join('; ') || 'all')
  reset(); frame(70); tapAt(70.1, true)
  frame(70.5)
  const dark = big().out.length === 4
  for (let t = 70.6; t < 76; t += .2) frame(t)
  assert('snow: the lamps go out, and the card is back on the loop\'s frame after the flicker', dark && !p.localState!() && hash(frame(76)) === first.get(76 % P), `out ${dark}, local ${p.localState!()}`)

  // drag: the snow near the finger goes with it; gone after the gusts
  reset(); frame(80)
  const plain = hash(frame(80.6), below)
  for (let f = 0; f <= 8; f++) frame(80 + f / 15, { pointers: [pointer(40 + f * 3, 40 + Y0, true, 80)] })
  frame(80.6)
  const pushed = card.snowState().gusts, blown = hash(frame(80.6), below) !== plain
  for (let t = 80.7; t < 90.5; t += .25) frame(t)
  assert('snow: a drag blows the snow, and it settles back into the loop', pushed > 4 && blown && !p.localState!() && hash(frame(90.5)) === first.get(90.5 % P), `${pushed} gusts, blown ${blown}`)

  // wind: a new step changes the readout; the flakes carry on from where they are
  reset(); frame(100)
  const before = hash(frame(100.5), below)
  const after = hash(frame(100.5, { data: { wind: 3 } }), below)
  const text = k.types.withChrome(p)(k.ctxOf(p, 100.6, { data: { wind: 3 } })).map(l => l.field.text ?? '').find(s => s.startsWith('WIND'))
  const w3 = hash(frame(101.5, { data: { wind: 3 } }), below), kept = p.localState!()
  reset()
  const later = w3 !== hash(frame(101.5), below)
  assert('snow: the wind keys turn the snow without a jump, and the readout says so', before === after && text === 'WIND 3 RIGHT' && later && kept, `jump ${before !== after}, ${text}`)

  // reduced motion
  reset()
  const still = (t: number, extra: Partial<WidgetContext> = {}) => frame(t, { reducedMotion: true, ...extra })
  const s0 = hash(still(3)), same = hash(still(17)) === s0
  still(5)
  const carStill = big().head.length === 1
  tapAt(6, true, { reducedMotion: true })
  const off = card.snowState().dark && hash(still(7)) !== s0
  tapAt(8, true, { reducedMotion: true })
  const back = !card.snowState().dark && hash(still(9)) === s0
  for (let f = 0; f <= 6; f++) still(10, { pointers: [pointer(60 + f * 3, 50 + Y0, true, 10)] })
  still(10)
  const stepped = hash(still(10)) !== s0 && hash(still(12)) === hash(still(13))
  // a press a still sees as the button's value and as its pointer switches the lamps once (#934: the shot showed them on)
  const rmBad: string[] = [], rm = { reducedMotion: true }
  reset(); still(5); frame(5.1, { ...rm, data: { lamps: 1 }, pointers: [pointer(cx, cy, true, 5.1)] }); frame(5.2, { ...rm, pointers: [{ ...pointer(cx, cy, false, 5.1), up: true }] })
  if (!card.snowState().dark) rmBad.push('value and pointer')
  reset(); still(5); frame(5.1, { ...rm, data: { lamps: 1 } }); frame(5.2, { ...rm, pointers: [{ ...pointer(cx, cy, false, 5.1), up: true }] })
  if (!card.snowState().dark) rmBad.push('value, then its pointer')
  reset(); still(5); frame(5.1, { ...rm, data: { lamps: 1 }, focus: 'lamps' }); frame(5.2, { ...rm, focus: 'lamps' })
  if (!card.snowState().dark) rmBad.push('Enter')
  frame(5.3, { ...rm, data: { lamps: 1 }, focus: 'lamps' }); frame(5.4, { ...rm, focus: 'lamps' })
  if (card.snowState().dark) rmBad.push('Enter again')
  assert('snow: in a still, one press switches the lamps once, however it arrives', !rmBad.length, rmBad.join('; ') || 'all')
  reset()
  assert('snow: reduced motion is a still at the pump; a tap switches the lamps off and on; a drag moves the snow and it stays', same && carStill && off && back && stepped, `car ${carStill}, off ${off}, back ${back}, stepped ${stepped}`)
  reset()

  // pure draws change nothing
  frame(20)
  const st = JSON.stringify(card.snowState())
  k.frame(20.1, { pure: true, pointers: [pointer(cx, cy, true, 20.1)] }); k.frame(20.2, { pure: true, pointers: [{ ...pointer(cx, cy, false, 20.1), up: true }] })
  assert('snow: a pure draw takes no input', JSON.stringify(card.snowState()) === st)

  // the worker draws the idle frames this thread draws, and never reads input
  reset()
  const worker = await workerRun(), main = [1, 12.5, 21, 25].map(t => hash(frame(t)))
  assert('snow: the worker build draws the idle loop as this thread does and takes no input', worker.hashes.join() === main.join() && worker.untouched, `untouched ${worker.untouched}`)

  // phone: a tap on the canopy in the phone crop flickers the lamps
  reset()
  const phone = k.types.atWidth(p, 390), px = cx - 44
  k.frameOf(phone, 30, { pointers: [pointer(px, cy, true, 30)] }); k.frameOf(phone, 30.05, { pointers: [{ ...pointer(px, cy, false, 30), up: true }] })
  assert('snow: a tap on the phone canopy flickers the lamps', card.snowState().flick !== null)
  reset()

  // frame time (warn-only)
  const ms: number[] = []
  for (let f = 0; f < 60; f++) { const t = 10 + f / 4, a = performance.now(); p.layers(k.ctxOf(p, t)); ms.push(performance.now() - a) }
  ms.sort((a, b) => a - b)
  // a timing check: it warns over budget and fails only with DOT_TIMING=strict (scripts/lib/check.ts)
  assert('snow: median card frame ≤ 4 ms (budget)', ms[30] <= 4, `${ms[30].toFixed(2)} ms, worst ${ms[59].toFixed(2)} ms`)
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  if (process.argv.includes('--child')) await child()
  else {
    const { assert, done } = (await import('./lib/check')).checker('frames-snow')
    await snowChecks(assert)
    done()
  }
}
