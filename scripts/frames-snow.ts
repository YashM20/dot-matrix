/**
 * Checks for the FRAMES board's filling station in the snow (#934, src/widgets/boards/frames-snow*.ts):
 * - Determinism and the loop: the same t gives the same dots in any call order; t, t + 32 s and t + 3200 s are
 *   bit-equal; the loop moves.
 * - The one red: red dots only round the sign, where its own light falls, and the sign shows in every frame.
 * - The light adds up: each baked layer decodes to its peak; a state's light is the weighted sum of its layers; the
 *   lamps out is that sum without the lamps; a headlight key adds its own layer and nothing else.
 * - The picture at t = 0: the lamps on, no headlights, the canopy lit, a third or more of the card empty, the sign clear
 *   of the canopy and whole in the phone crop.
 * - The headlights: none, then the first key on the forest, a swing through the keys to the station, gone; later the
 *   swing back out; never more than full; they light the picture while they show.
 * - Snow: a flake only ever lightens a cell (no dark ring on the lit snow); it falls from frame to frame.
 * - Lamps: the flicker never shows more than three flashes in a second and ends on; a tap on the canopy starts it,
 *   held or quick, and so does the visitor's first tap when only the worker has drawn; Enter on the station starts
 *   it; the card is back on the loop's own frame after it.
 * - Drag: the snow near the finger moves with it; the card comes back to the loop's frame once the gusts are over.
 * - Wind: the arrow keys' step changes the readout, and the flakes carry on from where they were (no jump).
 * - Reduced motion: a still with the lamps on and no headlights; a tap or Enter switches the lamps off and on; a drag moves snow.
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
  const [card, scene, paint, base, light, sampler, tokens, types] = await Promise.all([
    import('../src/widgets/boards/frames-snow-card'), import('../src/widgets/boards/frames-snow'), import('../src/widgets/boards/frames-snow-paint'),
    import('../src/widgets/boards/frames-snow-base'), import('../src/widgets/boards/frames-snow-light'),
    import('../src/engine/sampler/gridSampler'), import('../src/engine/theme/tokens'), import('../src/widgets/types'),
  ])
  const p = card.framesSnow, th = tokens.dot480
  // a live frame carries the card's grid, as DotCanvas sends it (a call without one only draws, #565)
  const ctxOf = (q: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): WidgetContext => ({ t, grid: q.grid, ...extra, data: { ...q.defaults, ...extra.data } })
  const frameOf = (q: WidgetPreset, t: number, extra: Partial<WidgetContext> = {}): DotInstance[] => sampler.sampleLayers(types.withChrome(q)(ctxOf(q, t, extra)), q.grid, q.style, th)
  const frame = (t: number, extra: Partial<WidgetContext> = {}) => frameOf(p, t, extra)
  const hash = (d: DotInstance[], below = 0) => createHash('sha1').update(d.filter(x => x.y >= below).map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
  return { card, scene, paint, base, light, types, p, th, ctxOf, frameOf, frame, hash }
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
  const k = await load(), { card, scene, base, p, th, frame, hash } = k, P = scene.P, pitch = p.grid.pitch!, Y0 = 10, W = scene.W, H = scene.H
  const reset = card.resetSnow
  reset()
  const isRed = (d: DotInstance) => d.r > 0 && (d.color === th.dotActive || d.color === th.dotActiveDim)
  // the sign's box on the scene grid, and the halo its light throws round it (cells)
  const [sx0, sy0, sx1, sy1] = scene.SIGN_BOX, HALO = 8
  const cellOf = (d: DotInstance) => [Math.floor(d.x / pitch), Math.floor(d.y / pitch) - Y0]
  const inBox = (d: DotInstance, m: number) => { const [x, y] = cellOf(d); return x >= sx0 - m && x <= sx1 + m && y >= sy0 - m && y <= sy1 + m }
  // where the sign's own light falls on something (its stain on the snow and the mast), beyond its glow
  const signLit = base.layerOf('sign-surf'), stained = (d: DotInstance) => { const [x, y] = cellOf(d); return signLit[y * W + x] >= .008 }
  const signOnly = (d: DotInstance) => inBox(d, HALO) || stained(d)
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
    const off = r.filter(x => !signOnly(x)).length, on = r.filter(x => inBox(x, 0)).length
    if (on < 12 || off) { red++; if (bad.length < 3) bad.push(`t=${t} red on the sign ${on}, where its light doesn't fall ${off}`) }
  }
  assert('snow: the same t gives the same dots in any call order', order === 0, `${order} frames differ`)
  assert('snow: t, t + 32 s and t + 3200 s are bit-equal (a seamless wrap)', wrap === 0, `${wrap} frames: ${bad.join(' ')}`)
  assert('snow: the red is the sign and its own light only, and the sign shows in every frame', red === 0, `${red} frames: ${bad.join(' ')}`)
  assert('snow: the loop moves', new Set(first.values()).size > P * 2 - 2)

  // the light adds up. Each baked layer decodes to its peak (7-bit log steps, exact at the top); the light of a state
  // is the weighted sum of its layers (a headlight key's light on surfaces softly capped, capHead); the lamps out is
  // that sum less the lamps; a key adds its own layer only
  const N = W * H, { LIGHT } = k.light, peakBad: string[] = []
  for (const l of LIGHT.layers) {
    if (l.w !== W) continue
    const a = base.layerOf(l.name)
    let m = 0
    for (let i = 0; i < N; i++) m = Math.max(m, a[i])
    if (Math.abs(m - l.max) > l.max * 1e-3) peakBad.push(`${l.name} ${m} vs ${l.max}`)
  }
  assert('snow: each baked layer decodes to its peak', !peakBad.length && LIGHT.layers.length >= 10, peakBad.join('; ') || `${LIGHT.layers.length} layers`)
  const MIX = base.MIX, none = [0, 0, 0], sum = (parts: [string, number][]) => {
    const out = new Float32Array(N)
    for (const [name, w] of parts) {
      const s = base.layerOf(`${name}-surf`), f = LIGHT.layers.some(l => l.name === `${name}-fog`) ? base.layerOf(`${name}-fog`) : null
      const cap = name.startsWith('head')
      for (let i = 0; i < N; i++) out[i] += (cap ? base.capHead(w * s[i]) : w * s[i]) + (f ? w * MIX.fog * f[i] : 0)
    }
    return out
  }
  // the largest difference, relative to the light's peak (float sums in another order round a little differently)
  const diff = (a: Float32Array, b: Float32Array) => { let m = 0, top = 1; for (let i = 0; i < N; i++) { m = Math.max(m, Math.abs(a[i] - b[i])); top = Math.max(top, Math.abs(a[i])) } return m / top }
  const lampsOnly = sum([['lamps', 1]])
  const white = (lamp: number, heads: number[]) => [['lamps', MIX.lamps[lamp]], ['still', MIX.still], ...heads.map((w, j): [string, number] => [`head${j}`, MIX.head[j] * w])] as [string, number][]
  const on0 = base.rawLight(scene.ON, none), out0 = base.rawLight(scene.OUT, none)
  const sums = [
    ['lamps on', diff(on0.lum, sum(white(scene.ON, none)))], ['lamps out', diff(out0.lum, sum(white(scene.OUT, none)))],
    ['sign', diff(on0.red, sum([['sign', MIX.sign]]))], ['lamps out keeps the sign', diff(out0.red, on0.red)],
    ['lamps out less the lamps', diff(on0.lum, Float32Array.from(out0.lum, (v, i) => v + lampsOnly[i]))],
  ] as [string, number][]
  for (let j = 0; j < scene.KEYS; j++) {
    const hk = base.rawLight(scene.ON, none.map((_, m) => (m === j ? 1 : 0))), own = sum([[`head${j}`, MIX.head[j]]])
    sums.push([`key ${j} adds its own layer`, diff(hk.lum, Float32Array.from(on0.lum, (v, i) => v + own[i]))], [`key ${j} leaves the red`, diff(hk.red, on0.red)])
    let lit = 0
    for (let i = 0; i < N; i++) if (own[i] > .01) lit++
    if (lit < 200) sums.push([`key ${j} lights ${lit} cells`, 1])
  }
  const sumBad = sums.filter(([, d]) => d > 1e-5)
  assert('snow: a state\'s light is the weighted sum of its layers; the lamps out drop the lamps; a key adds only its own', !sumBad.length, sumBad.map(([n, d]) => `${n} ${d.toExponential(1)}`).join('; ') || `${sums.length} sums`)

  // the picture at t = 0: lamps on, no headlights; the canopy lit; a third or more of the card empty; the sign whole in the phone crop
  frame(0)
  const cells = k.paint.snowCells, [c0, c1, c2, c3] = scene.CANOPY_BOX
  const litIn = (b: readonly number[], min = 3) => { let n = 0; for (let y = b[1]; y <= b[3]; y++) for (let x = b[0]; x <= b[2]; x++) if (cells.fine[(y + Y0) * W + x] > 0 && cells.tone[(y + Y0) * W + x] >= min && cells.tone[(y + Y0) * W + x] <= 4) n++; return n }
  let empty = 0
  for (let i = Y0 * W; i < (Y0 + H) * W; i++) if (cells.fine[i] <= 0) empty++
  const share = empty / N, canopyOn = litIn([c0, c1, c2, c3]), crop = { x0: 44, cols: 144 }
  // the sign stands free: columns right of the board, over its rows, with no grey brighter than faint (no snow drawn)
  const lit0 = base.stateOf(scene.ON), clear = (x: number) => { for (let y = sy0; y <= sy1; y++) { const t = lit0.tone[(y + Y0) * W + x]; if (t >= 2 && t <= 4) return false } return true }
  let gap = 0
  while (sx1 + 1 + gap < W && clear(sx1 + 1 + gap)) gap++
  assert('snow: at t = 0 the lamps light the canopy, a third or more of the card is empty, and the sign stands free of the canopy, whole in the phone crop',
    canopyOn > 300 && share > .3 && share < .55 && sx0 >= crop.x0 + 2 && sx1 <= crop.x0 + crop.cols - 3 && gap >= 6,
    `${canopyOn} lit under the canopy, ${(share * 100).toFixed(0)}% empty, sign ${sx0}..${sx1}, ${gap} clear columns beside it`)

  // the headlights: none, the first key coming up, the swing through the keys, gone; then the swing back out
  const hs = (lt: number) => scene.headAt(lt), sumOf = (w: number[]) => w.reduce((a, b) => a + b, 0), top = (w: number[]) => w.indexOf(Math.max(...w))
  const story = [
    ['none at 0', sumOf(hs(0)) === 0], ['the forest key at 8.8', top(hs(8.8)) === 0 && sumOf(hs(8.8)) > .5],
    ['between keys at 10', hs(10).filter(v => v > .05).length === 2], ['the station key at 13', hs(13)[2] > .95],
    ['gone at 15 to 21', [15, 18, 21.9].every(t => sumOf(hs(t)) === 0)], ['the station key at 22.8', top(hs(22.8)) === 2],
    ['the forest key at 26', top(hs(26)) === 0], ['gone at 27 to 32', [27, 30, 31.9].every(t => sumOf(hs(t)) === 0)],
    ['never over full', Array.from({ length: 640 }, (_, f) => sumOf(hs(f / 20))).every(v => v <= 1 + 1e-9)],
  ] as [string, boolean][]
  const storyBad = story.filter(([, ok]) => !ok).map(([n]) => n)
  // the light they add: the grey dots' sizes summed over the left of the card (where the beams fall), snow and all
  const litAll = (t: number) => { frame(t); let n = 0; for (let y = Y0; y < Y0 + H; y++) for (let x = 0; x < 96; x++) { const i = y * W + x; if (cells.tone[i] < 5) n += cells.fine[i] } return n }
  const dark0 = litAll(0), forest = litAll(9), station = litAll(13), pct = (v: number) => `${((v / dark0 - 1) * 100).toFixed(0)}%`
  assert('snow: hidden headlights come up on the forest, swing to the station and go, then swing back out, and light the picture while they show',
    !storyBad.length && forest > dark0 * 1.04 && station > dark0 * 1.04, storyBad.join('; ') || `${pct(forest)} more light on the forest, ${pct(station)} on the way to the station`)

  // snow: a flake only ever lightens a cell. Over the bright pool it melts in, with no dark ring round it (#934: the
  // near flakes were big dots that left a dark ring on the lit snow). Checked with no headlights about.
  const still0 = base.stateOf(scene.ON)
  let darker = 0, lifted = 0
  for (const t of [3, 5, 7]) {
    const cl = p.layers(k.ctxOf(p, t))[1].field.cells!
    for (let i = Y0 * W; i < (Y0 + H) * W; i++) {
      if (cl.data[i] < still0.fine[i] - 1e-6) darker++
      else if (cl.data[i] > still0.fine[i] + 1e-6) lifted++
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
  const cx = Math.round((c0 + c2) / 2), cy = Math.round((c1 + c3) / 2) + Y0, tapAt = (t: number, quick: boolean, extra: Partial<WidgetContext> = {}) => {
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
  const dark = litIn([c0, c1, c2, c3]) < canopyOn * .4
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
  // the same still at any t, the headlights' times too, with the lamps on
  const s0 = hash(still(3)), same = hash(still(13)) === s0 && hash(still(24)) === s0
  still(5)
  const lampsStill = litIn([c0, c1, c2, c3]) === canopyOn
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
  assert('snow: reduced motion is a still with the lamps on and no headlights; a tap switches the lamps off and on; a drag moves the snow and it stays', same && lampsStill && off && back && stepped, `same ${same}, lamps ${lampsStill}, off ${off}, back ${back}, stepped ${stepped}`)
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
