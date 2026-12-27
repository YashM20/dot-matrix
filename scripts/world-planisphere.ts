/**
 * WORLD · PLANISPHERE checks (#914, src/widgets/boards/world-stars*.ts, src/engine/astro/sky.ts):
 * - The sky: sidereal time and altitude against Meeus's worked examples; the galactic centre lands where it should.
 * - The catalogue: 150 to 260 stars, brightest first, with Sirius the brightest and the figures pointing at real stars.
 * - Known skies: at 00:00 UT on 1 January 2027 from 40°N on the Greenwich meridian, Sirius stands on the meridian
 *   (below the pole on the card), Betelgeuse west of it (right) and Procyon east (left); on 1 July Vega does. The same
 *   sky from 35°S puts west on the left.
 * - The window: every star drawn is above the horizon and on the side of the meridian its azimuth says; nearly every
 *   star more than 3° up is drawn (the compass letters hide a few).
 * - The hemisphere: picked from the IANA zone (Sydney, Sao Paulo, Johannesburg south; London, New York, Kolkata north).
 * - The one red: the now mark on the hour ring only, at the hour the clock says, also when the visitor has turned away.
 * - Input: a drag turns the disc and carries the star under the pointer with it, and the time text follows; letting go
 *   holds 5 s, then eases back to now; a tap names a star, a tap on empty sky clears it; a tap quicker than a frame
 *   counts, and so does the visitor's first tap when only the worker has drawn (held or quick); the arrow keys step an
 *   hour, Shift a day; the sky cursor names the star near it; a t = 0 probe and a stale X-ray frame change nothing.
 * - Reduced motion: no spin on opening, one still; a turn snaps back once 5 s of wall time have passed.
 * - Pure draws (no grid, or `pure`) change no state, and leave the stars a tap looks up alone.
 * - The worker build draws the frames this thread draws, never reads input there, and the card stays here (`localState`)
 *   only while the visitor has turned the disc or named a star.
 * - Frame time: layers + sample ≤ 4 ms (median, warm × load) while the disc turns every frame.
 * Called from verify.ts (`planisphereChecks(assert)`); also alone: `node_modules/.bin/tsx scripts/world-planisphere.ts`.
 */
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { fileURLToPath } from 'node:url'
import type { Assert } from './lib/check'

const FILE = fileURLToPath(import.meta.url)
const RealDate = Date
/** Pin `Date` at a UTC instant with a zero offset and UTC local time (the card then shows UTC, at longitude 0). */
const clock = { at: RealDate.UTC(2027, 0, 1) }
function pinUTC() {
  class Pinned extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(clock.at)
      else super(...(args as [number]))
    }
    static now() { return clock.at }
    getTimezoneOffset() { return 0 }
    // local time is UTC on this machine, whatever its zone (the card reads the clock as world-kit's `utcNow` does)
    getFullYear() { return this.getUTCFullYear() }
    getMonth() { return this.getUTCMonth() }
    getDate() { return this.getUTCDate() }
    getHours() { return this.getUTCHours() }
    getMinutes() { return this.getUTCMinutes() }
    getSeconds() { return this.getUTCSeconds() }
  }
  globalThis.Date = Pinned as DateConstructor
}

const TIMES = [0, .6, 1.3, 2.2, 4, 9.5]

async function load() {
  const [card, sky, marks, astro, sampler, tokens, chrome, ctl] = await Promise.all([
    import('../src/widgets/boards/world-stars'), import('../src/widgets/boards/world-stars-sky'), import('../src/widgets/boards/world-stars-marks'),
    import('../src/engine/astro/sky'), import('../src/engine/sampler/gridSampler'), import('../src/engine/theme/tokens'), import('../src/widgets/chrome'),
    import('../src/engine/interaction/controls'),
  ])
  const p = card.worldStars, draw = chrome.withChrome(p)
  type Ctx = Parameters<typeof draw>[0]
  const ctxOf = (t: number, extra: Partial<Ctx> = {}, bare = false): Ctx => ({ t, ...(!bare && { grid: p.grid }), ...extra, data: { ...p.defaults, ...extra.data } })
  const dots = (layers: ReturnType<typeof draw>) => sampler.sampleLayers(layers, p.grid, p.style, tokens.dot480)
  const frame = (t: number, extra: Partial<Ctx> = {}) => dots(draw(ctxOf(t, extra)))
  const hash = (d: ReturnType<typeof dots>) => createHash('sha1').update(d.map(x => `${x.x.toFixed(3)},${x.y.toFixed(3)},${x.r.toFixed(3)},${x.opacity.toFixed(3)},${x.color}`).join(';')).digest('hex')
  return { card, sky, marks, astro, ctl, p, draw, ctxOf, dots, frame, hash, tokens: tokens.dot480 }
}
type Kit = Awaited<ReturnType<typeof load>>

/** The child: the worker build's view (a `WorkerGlobalScope`), its frames' hashes and whether input reached its state. */
async function child() {
  ;(globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope = class {}
  pinUTC()
  const k = await load()
  k.sky.setZone('Europe/London')
  const hashes = TIMES.map(t => k.hash(k.frame(t)))
  k.frame(10, { data: { hr: 3, sx: .2, sy: .5 }, pressed: 'sx' }); k.frame(10.1, { data: { hr: 3, sx: .3, sy: .6 }, pressed: 'sx' })
  const s = k.card.starsState()
  console.log(JSON.stringify({ hashes, untouched: s.off === 0 && s.pick < 0 && !s.pressing }))
}
function workerRun(): Promise<{ hashes: string[]; untouched: boolean }> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => { try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`planisphere child exited ${code}: ${text.slice(-300)}`)) } })
  })
}

/** The clock text a frame prints (HH:MM). */
const timeOf = (layers: ReturnType<Kit['draw']>) => layers.map(l => l.field.text).find(s => typeof s === 'string' && /^\d\d:\d\d$/.test(s))
const hhmm = (ms: number) => new RealDate(ms).toISOString().slice(11, 16)
/** Card point of the sky pad's value, and back. */
const padOf = (k: Kit, x: number, y: number) => { const [x0, y0, w, h] = k.card.PAD; return { sx: (x - x0) / w, sy: (y0 + h - y) / h } }
const starIndex = (k: Kit, name: string) => k.sky.stars().findIndex(s => s.name === name.toUpperCase())

export async function planisphereChecks(assert: Assert) {
  const DateBefore = globalThis.Date
  pinUTC()
  try { await run(assert) } finally { globalThis.Date = DateBefore }
}

async function run(assert: Assert) {
  const k = await load(), { card, sky, astro } = k
  sky.setZone('Europe/London')
  card.resetStars()

  // ── the sky against Meeus ──
  const g1 = astro.gmst(RealDate.UTC(1987, 3, 10)), g2 = astro.gmst(RealDate.UTC(1987, 3, 10, 19, 21))
  const venus = astro.altAz(23 + 9 / 60 + 16.641 / 3600, -(6 + 43 / 60 + 11.61 / 3600), 38 + 55 / 60 + 17 / 3600, astro.lst(RealDate.UTC(1987, 3, 10, 19, 21), -(77 + 3 / 60 + 56 / 3600)))
  const gc = astro.galactic(17 + 45.6 / 60, -28.94)
  assert('planisphere: sidereal time, altitude and galactic coordinates match Meeus (12.a, 12.b, 13.b) and the galactic centre',
    Math.abs(g1 - 13.1795463) < 1e-6 && Math.abs(g2 - 8.5825249) < 1e-6 && Math.abs(venus.alt - 15.1249) < .01 && Math.abs(venus.az - 248.0337) < .01 && Math.abs(gc.b) < .2 && (gc.l > 359.7 || gc.l < .3),
    `gmst ${g1.toFixed(7)}, ${g2.toFixed(7)}; Venus alt ${venus.alt.toFixed(4)} az ${venus.az.toFixed(4)}; centre b ${gc.b.toFixed(2)} l ${gc.l.toFixed(2)}`)

  // ── the catalogue ──
  const all = sky.stars(), figs = sky.figures(), sorted = all.every((s, i) => !i || s.mag >= all[i - 1].mag - 1e-9)
  const sirius = all[starIndex(k, 'Sirius')]
  assert('planisphere: 150 to 260 stars, brightest first, Sirius the brightest, every figure on real stars',
    all.length >= 150 && all.length <= 260 && sorted && starIndex(k, 'Sirius') === 0 && Math.abs(sirius.ra - 6.7525) < .01 && Math.abs(sirius.dec + 16.716) < .05 && figs.length >= 20 && figs.every(c => c.length >= 2 && c.every(i => i >= 0 && i < all.length)),
    `${all.length} stars, sorted ${sorted}, Sirius ${sirius?.ra.toFixed(3)}h ${sirius?.dec.toFixed(2)}°, ${figs.length} figures`)

  // ── known skies ──
  const at = (iso: number, zone: string) => {
    clock.at = iso; sky.setZone(zone); card.resetStars()
    const layers = k.draw(k.ctxOf(SPIN_DONE))
    return { layers, drawn: card.drawnStars(), p: sky.place() }
  }
  const SPIN_DONE = 30
  const pos = (d: ReturnType<typeof at>, name: string) => d.drawn.find(s => s.i === starIndex(k, name))
  const jan = at(RealDate.UTC(2027, 0, 1), 'Europe/London'), siri = pos(jan, 'Sirius'), betel = pos(jan, 'Betelgeuse'), procyon = pos(jan, 'Procyon')
  const jul = at(RealDate.UTC(2027, 6, 1), 'Europe/London'), vega = pos(jul, 'Vega')
  assert('planisphere: 1 Jan 2027 00:00 UT from 40°N, Sirius on the meridian below the pole, Betelgeuse west (right), Procyon east (left); 1 Jul, Vega on it',
    !!siri && !!betel && !!procyon && !!vega && Math.abs(siri.x - sky.CX) < 1.5 && siri.y > sky.CY && betel.x > sky.CX + 2 && procyon.x < sky.CX - 2 && Math.abs(vega.x - sky.CX) < 1.5,
    `Sirius ${siri?.x.toFixed(1)},${siri?.y.toFixed(1)}; Betelgeuse x ${betel?.x.toFixed(1)}; Procyon x ${procyon?.x.toFixed(1)}; Vega x ${vega?.x.toFixed(1)}; centre ${sky.CX}`)
  const janS = at(RealDate.UTC(2027, 0, 1), 'Australia/Sydney'), betelS = pos(janS, 'Betelgeuse'), siriS = pos(janS, 'Sirius')
  assert('planisphere: the same sky from 35°S, Sirius on the meridian, Betelgeuse west (left)',
    janS.p.south && janS.p.lat === -35 && !!betelS && !!siriS && betelS.x < sky.CX - 2 && Math.abs(siriS.x - sky.CX) < 1.5,
    `south ${janS.p.south}, Betelgeuse x ${betelS?.x.toFixed(1)}, Sirius x ${siriS?.x.toFixed(1)}`)

  // ── the window: drawn means above the horizon, on the side its azimuth says ──
  const bad: string[] = []
  let up = 0, upDrawn = 0
  for (const zone of ['Europe/London', 'Australia/Sydney']) for (const iso of [RealDate.UTC(2027, 0, 1), RealDate.UTC(2027, 3, 15, 21), RealDate.UTC(2027, 9, 3, 4, 30)]) {
    const d = at(iso, zone), st = astro.lst(iso, d.p.lon), drawnSet = new Set(d.drawn.map(s => s.i))
    for (const s of d.drawn) {
      const star = all[s.i], h = astro.altAz(star.ra, star.dec, d.p.lat, st), sa = Math.sin((h.az * Math.PI) / 180)
      if (h.alt < -.5) bad.push(`${star.name} drawn at alt ${h.alt.toFixed(1)}`)
      // east (azimuth 0..180) is on the left in the north, on the right in the south
      else if (Math.abs(sa) > .2 && h.alt < 80 && Math.sign(s.x - sky.CX) !== (d.p.south ? 1 : -1) * Math.sign(sa)) bad.push(`${star.name} on the wrong side`)
    }
    all.forEach((star, i) => { if (astro.altAz(star.ra, star.dec, d.p.lat, st).alt > 3) { up++; if (drawnSet.has(i)) upDrawn++ } })
  }
  assert('planisphere: every star drawn is above the horizon on its azimuth side, and nearly every star 3° up is drawn', !bad.length && upDrawn >= .93 * up,
    `${bad.slice(0, 3).join('; ') || 'none wrong'}; ${upDrawn}/${up} drawn`)

  // ── the hemisphere ──
  const south = ['Australia/Sydney', 'America/Sao_Paulo', 'Africa/Johannesburg', 'Pacific/Auckland', 'America/Argentina/Buenos_Aires'], north = ['Europe/London', 'America/New_York', 'Asia/Kolkata', 'Asia/Tokyo', 'UTC', '']
  assert('planisphere: the hemisphere comes from the time zone', south.every(sky.southern) && !north.some(sky.southern))

  // ── the one red ──
  const reds = (d: ReturnType<Kit['dots']>) => d.filter(x => x.r > 0 && x.opacity > 0 && (x.color === k.tokens.dotActive || x.color === k.tokens.dotActiveDim))
  const pitch = k.p.grid.pitch ?? 2.25, redBad: string[] = []
  const checkRed = (label: string, d: ReturnType<Kit['dots']>, hour: number) => {
    const r = reds(d), want = (hour / 24) * 360
    if (!r.length) redBad.push(`${label}: none`)
    for (const x of r) {
      const cx = x.x / pitch - .5 - sky.CX, cy = x.y / pitch - .5 - sky.CY, rad = Math.hypot(cx, cy), ang = ((Math.atan2(cx, cy) * 180) / Math.PI + 360) % 360
      const off = Math.abs(((ang - want + 540) % 360) - 180)
      if (rad < sky.RC - 5 || rad > sky.RC + 3 || off > 4) { redBad.push(`${label}: r ${rad.toFixed(1)}, ${ang.toFixed(0)}° vs ${want.toFixed(0)}°`); break }
    }
  }
  for (const [h, m] of [[0, 0], [6, 30], [13, 15], [21, 50]]) {
    clock.at = RealDate.UTC(2027, 2, 3, h, m); sky.setZone('Europe/London'); card.resetStars()
    checkRed(`${h}:${m}`, k.frame(SPIN_DONE), h + m / 60)
  }
  clock.at = RealDate.UTC(2027, 2, 3, 13, 15); card.resetStars()
  k.frame(SPIN_DONE); checkRed('turned 5 h', k.frame(SPIN_DONE + .05, { data: { hr: 5 } }), 13.25)
  assert('planisphere: the one red is the now mark on the hour ring, at the hour it is, also when the disc is turned', !redBad.length, redBad.join('; ') || 'ok')

  // ── input ──
  clock.at = RealDate.UTC(2027, 0, 1); sky.setZone('Europe/London'); card.resetStars()
  const T0 = 40
  k.frame(T0)
  const before = card.drawnStars(), now = hhmm(clock.at)
  // press on Betelgeuse, drag 30° clockwise round the pole (a quarter-cell steps), let go
  const bt = before.find(s => s.i === starIndex(k, 'Betelgeuse'))!
  const r0 = Math.hypot(bt.x - sky.CX, bt.y - sky.CY), a0 = Math.atan2(bt.y - sky.CY, bt.x - sky.CX)
  const ptAt = (a: number) => padOf(k, sky.CX + r0 * Math.cos(a), sky.CY + r0 * Math.sin(a))
  let t = T0 + .05
  for (let j = 0; j <= 12; j++, t += .05) k.frame(t, { data: ptAt(a0 + (j / 12) * (Math.PI / 6)), pressed: 'sx' })
  const turned = card.starsState().off, layers = k.draw(k.ctxOf(t, { data: ptAt(a0 + Math.PI / 6) }))
  t += .05
  const moved = card.drawnStars().find(s => s.i === starIndex(k, 'Betelgeuse'))
  const aNow = moved ? Math.atan2(moved.y - sky.CY, moved.x - sky.CX) : NaN, want = -(card.SIDEREAL / 12)
  assert('planisphere: a drag turns the disc, carries the star under the pointer, and the time follows',
    Math.abs(turned - want) < .05 && Math.abs(aNow - (a0 + Math.PI / 6)) < .03 && timeOf(layers) === hhmm(clock.at + turned * 3_600_000) && timeOf(layers) !== now && card.starsState().pick < 0,
    `off ${turned.toFixed(3)} h (want ${want.toFixed(3)}), Betelgeuse at ${((aNow - a0) * 180 / Math.PI).toFixed(1)}° of 30°, time ${timeOf(layers)}`)
  const idleData = { data: ptAt(a0 + Math.PI / 6) }
  for (; t < T0 + 5.6; t += .05) k.frame(t, idleData)
  const held = card.starsState().off
  for (; t < T0 + 10; t += .05) k.frame(t, idleData)
  const back = timeOf(k.draw(k.ctxOf(t, idleData)))
  assert('planisphere: let go, the disc holds about 5 s, then eases back to now', Math.abs(held - turned) < .02 && card.starsState().off === 0 && back === now && k.p.localState?.() === false,
    `held ${held.toFixed(3)}, then ${card.starsState().off}, time ${back} (now ${now})`)

  // a tap on a star names it; a tap on empty sky clears it; a quick tap (no press seen) counts the same
  const tapAt = (x: number, y: number, quick: boolean) => {
    const pt = padOf(k, x, y)
    if (!quick) { k.frame(t, { data: pt, pressed: 'sx' }); t += .05 }
    k.frame(t, { data: pt }); t += .05
    return card.starsState().pick
  }
  card.resetStars(); t = T0; k.frame(t); t += .05
  const sp = card.drawnStars().find(s => s.i === 0)!
  const tapped = tapAt(sp.x + 1, sp.y - 1, false), named = k.p.controls?.[1].valueText?.(0, {}, 'sx')
  const cleared = tapAt(sky.CX + 3, sky.CY - 30, false)
  const quick = tapAt(sp.x - 1, sp.y + 1, true)
  assert('planisphere: a tap names a star, a tap on empty sky clears it, a tap quicker than a frame counts', tapped === 0 && named === 'SIRIUS' && cleared === -1 && quick === 0,
    `tap ${tapped} (${named}), empty ${cleared}, quick ${quick}`)
  // (the pad keeps the value the tap left)
  const left = { data: padOf(k, sp.x - 1, sp.y + 1) }, nameText = k.draw(k.ctxOf(t, left)).some(l => l.field.text === 'SIRIUS')
  // the name reads clear: with it on, no star, line or tick is drawn where its letters are (Sirius names itself over Orion)
  const { frameLayers } = k.marks, pl = k.sky.place(), base = { p: pl, shown: Date.UTC(2026, 11, 27, 22) - pl.std * 60_000, now: 0, offset: pl.std, dst: 0, cursor: null }
  const table = k.sky.stars(), through: string[] = []
  const shownNow = frameLayers({ ...base, pick: -1 }).drawn.map(q => q.i).filter(i => table[i].name)
  for (const i of shownNow) {
    const ls = frameLayers({ ...base, pick: i }).layers, name = ls.find(l => l.field.text === table[i].name)
    if (!name) { through.push(`${table[i].name}: no name`); continue }
    const own = k.dots([name]), xs = own.map(q => q.x), ys = own.map(q => q.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
    if (k.dots(ls.filter(l => l !== name)).some(q => q.x > x0 && q.x < x1 && q.y > y0 && q.y < y1)) through.push(table[i].name)
  }
  assert("planisphere: a star's name reads clear, with nothing drawn through it", shownNow.length > 20 && !through.length, through.slice(0, 5).join(', ') || `${shownNow.length} names`)
  for (let e = t + 9; t < e; t += .1) k.frame(t, left)
  assert('planisphere: the name shows on the card, and goes after a while', nameText && card.starsState().pick === -1)

  // the visitor's first tap when only the worker has drawn: this thread's first frame, held or quick
  const firstBad: string[] = []
  for (const quickTap of [false, true]) {
    card.resetStars()
    const pt = padOf(k, sp.x, sp.y)
    k.frame(60, { data: pt, ...(!quickTap && { pressed: 'sx' }) })
    if (k.p.localState?.() !== true) firstBad.push(`${quickTap ? 'quick' : 'held'}: the frame goes back to the worker`)
    if (!quickTap) k.frame(60.05, { data: pt })
    if (card.starsState().pick !== 0) firstBad.push(`${quickTap ? 'quick' : 'held'}: picked ${card.starsState().pick}`)
  }
  assert("planisphere: the visitor's first tap counts when only the worker has drawn (held or quick)", !firstBad.length, firstBad.join('; ') || 'both')

  // keys: the time control steps an hour, Shift a day; its value feeds the offset; the sky cursor names a star
  const hr = k.p.controls![0], sxc = k.p.controls![1]
  const steps = [k.ctl.keyValue(hr, 0, 'ArrowRight'), k.ctl.keyValue(hr, 0, 'ArrowLeft'), k.ctl.keyValue(hr, 0, 'ArrowRight', true), k.ctl.keyValue(sxc, .5, 'ArrowRight')]
  card.resetStars(); t = T0; k.frame(t, { focus: 'hr' }); t += .05
  const hourLater = timeOf(k.draw(k.ctxOf(t, { data: { hr: 1 }, focus: 'hr' }))); t += .05
  const dayLater = timeOf(k.draw(k.ctxOf(t, { data: { hr: 25 }, focus: 'hr' }))); t += .05
  assert('planisphere: the arrows step an hour and Shift a day, and the time follows',
    steps[0] === 1 && steps[1] === -1 && steps[2] === 24 && Math.abs((steps[3] ?? 0) - .53) < 1e-9 && hourLater === hhmm(clock.at + 3_600_000) && dayLater === hourLater && Math.abs(card.starsState().off - 25) < 1e-9,
    `steps ${steps.join(', ')}; ${hourLater}, ${dayLater}, off ${card.starsState().off}`)
  card.resetStars(); t = T0; k.frame(t, { focus: 'sx' }); t += .05
  const near = padOf(k, sp.x + 1, sp.y + 1)
  k.frame(t, { data: near, focus: 'sx' }); t += .05
  const cur = card.starsState()
  k.frame(t, { data: near }); t += .05
  assert('planisphere: the sky cursor shows on the focused pad and names the star near it, and goes with the focus', cur.cursor && cur.pick === 0 && !card.starsState().cursor)

  // a t = 0 probe and a stale X-ray frame leave the visitor's turn alone; a fresh clock starts over
  card.resetStars(); t = T0; k.frame(t); k.frame(t + .05, { data: { hr: 2 } })
  k.draw(k.ctxOf(0, { data: { hr: 2 } })); k.draw(k.ctxOf(t - .7, { data: { hr: 2 } }))
  const kept = card.starsState().off
  k.draw(k.ctxOf(.1, { data: { hr: 2 } }))
  assert('planisphere: a t = 0 probe and a stale frame keep the turn; a fresh clock forgets it', kept === 2 && card.starsState().off === 0, `${kept}, ${card.starsState().off}`)

  // ── reduced motion ──
  card.resetStars()
  const rm = { reducedMotion: true }
  const r0f = k.draw(k.ctxOf(0, rm)), r1f = k.draw(k.ctxOf(1.3, rm))
  const spin0 = timeOf(k.draw(k.ctxOf(0)))
  card.resetStars()
  const rmSame = k.hash(k.dots(r0f)) === k.hash(k.dots(r1f))
  k.frame(0, { ...rm, data: { hr: 3 } })
  const turnedRm = card.starsState().off
  const start = clock.at
  clock.at = start + 4000; k.frame(0, { ...rm, data: { hr: 3 } })
  const stillTurned = card.starsState().off
  clock.at = start + 6000; k.frame(0, { ...rm, data: { hr: 3 } })
  clock.at = start
  assert('planisphere: reduced motion opens on now with no spin, one still; a turn snaps back after 5 s of wall time',
    timeOf(r0f) === hhmm(start) && spin0 === '12:00' && rmSame && turnedRm === 3 && stillTurned === 3 && card.starsState().off === 0,
    `still ${timeOf(r0f)} (spin opens ${spin0}), same ${rmSame}, turn ${turnedRm} → ${stillTurned} → ${card.starsState().off}`)

  // ── the goldens' pin: 09:41 local with a zero offset reads as 09:41 on every machine, whatever its zone ──
  const pinned = globalThis.Date, { freezeWallClock } = await import('./lib/freeze')
  globalThis.Date = RealDate; freezeWallClock(); card.resetStars()
  const pinText = timeOf(k.draw(k.ctxOf(SPIN_DONE, {}, true)))
  globalThis.Date = pinned; card.resetStars()
  assert("planisphere: under the goldens' clock pin the card shows 09:41 in any time zone", pinText === '09:41', `${pinText}`)

  // a frame drawn at another offset first (a check on the real clock, a device that changed zone) leaves nothing behind
  class East extends pinned { getTimezoneOffset() { return -330 } }
  const std0 = sky.place().std
  globalThis.Date = East as DateConstructor; const std1 = sky.place().std
  globalThis.Date = pinned; const std2 = sky.place().std
  assert('planisphere: the place follows the clock\'s offset, so an earlier draw at another one leaves nothing behind', std0 === 0 && std1 === 330 && std2 === 0, `${std0}, ${std1}, ${std2}`)

  // ── pure draws ──
  card.resetStars(); t = T0; k.frame(t); k.frame(t + .05, { data: { hr: 2 } })
  const s0 = JSON.stringify(card.starsState()), d0 = card.drawnStars()
  k.draw(k.ctxOf(0, { data: { hr: 9, sx: .1, sy: .9 }, pressed: 'sx' }, true))
  k.draw(k.ctxOf(77, { data: { hr: -4, sx: .7, sy: .2 }, pure: true }))
  k.draw(k.ctxOf(1.3, {}, true))
  assert('planisphere: pure draws change no state and leave the stars a tap looks up', JSON.stringify(card.starsState()) === s0 && card.drawnStars() === d0)

  // ── the worker ──
  card.resetStars(); clock.at = RealDate.UTC(2027, 0, 1)
  const worker = await workerRun(), main = TIMES.map(tt => k.hash(k.frame(tt)))
  const differ = TIMES.filter((_, i) => worker.hashes[i] !== main[i])
  card.resetStars()
  const ls: string[] = []
  k.frame(5); k.frame(5.05); if (k.p.localState?.() !== false) ls.push('idle stays here')
  k.frame(5.1, { data: { hr: 1 } }); if (k.p.localState?.() !== true) ls.push('a turn goes to the worker')
  assert('planisphere: the worker draws the frames this thread draws and never reads input; idle frames go to the worker, a turn stays here',
    !differ.length && worker.untouched && !ls.length, `differ at ${differ.join(', ') || 'none'}; worker untouched ${worker.untouched}; ${ls.join('; ') || 'ok'}`)

  // ── frame time, the disc turning every frame ──
  const { medianLoaded, fmtLoaded } = await import('./lib/load')
  card.resetStars()
  for (let i = 0; i < 10; i++) k.frame(T0 + i * .05, { data: { hr: i * .02 } })
  const r = medianLoaded(i => k.frame(T0 + 1 + i * .05, { data: { hr: .2 + i * .02 } }).length, 15)
  assert('planisphere: a frame (layers + sample) in ≤ 4 ms while the disc turns (median, warm × load)', r.ms <= 4 * r.load, fmtLoaded(r))
  card.resetStars(); sky.setZone()
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  if (process.argv.includes('--child')) await child()
  else {
    const { assert, done } = (await import('./lib/check')).checker('planisphere')
    await planisphereChecks(assert)
    done()
  }
}
