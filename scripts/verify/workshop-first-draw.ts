/**
 * WORKSHOP first-draw checks (#781): the sliced bakes the workshop cards and the koi pond warm up with match their
 * one-shot results bit for bit, and a card drawn from its warmed caches still hashes to its golden.
 * - `stepAmbientOcclusion` (any rows per slice, blur and horizon) ≡ `ambientOcclusion`
 * - `fractureSteps` ≡ `fracture` (pristine breaks, and a break on the seams of the ones before)
 * - `reiterSteps` ≡ `reiter` (every flake of the frost table), `dlaSteps` ≡ `dla` (the ice fern)
 * - `koiPondSteps` ≡ `createKoiPond` (the bakes, and the world's state some steps in), for the canonical pond and two others
 * - `prepare()` on mat-kintsugi, mat-frost, mat-ice and pond-koi finishes in bounded slices, then returns undefined,
 *   and the frames drawn after it match goldens/workshop.json and goldens/pond.json
 * - mat-kintsugi and mat-ice (main-thread worlds the worker build stubs out) are never sent to the sampling worker
 * - DotCanvas's prepare effect (`prepareDeps`) starts a runner a render finds with nothing else changed (frost's new day)
 *
 *   tsx scripts/verify/workshop-first-draw.ts
 */
import { readFileSync } from 'node:fs'
import { ambientOcclusion, stepAmbientOcclusion, type AOOptions } from '../../src/engine/matter'
import { fracture, fractureSteps, type Fracture, type FractureOptions } from '../../src/engine/matter/kintsugi'
import { reiter, reiterSteps } from '../../src/engine/matter/reiter'
import { dla, dlaSteps, type Dla } from '../../src/engine/algo/dla'
import { createKoiPond, koiPondSteps } from '../../src/engine/life/pond'
import { simAtStep } from '../../src/engine/sim/sim'
import type { HeightRaster } from '../../src/engine/light/height'
import { rngFor } from '../../src/engine/noise/dmath'
import type { WidgetPreset } from '../../src/widgets/types'
import { registerPresets, workerIds } from '../../src/widgets/registry'
import { withChrome } from '../../src/widgets/chrome'
import { prepareDeps } from '../../src/components/staticFrame'
import { freezeWallClock } from '../lib/freeze'
import { goldenRow, type Entry } from '../lib/goldenKey'
import { checker, type Assert } from '../lib/check'

/** Every typed-array and plain field of two results equal (Object.is per element: −0 and NaN count). */
function sameFields(a: object, b: object): string {
  for (const [k, x] of Object.entries(a)) {
    const y = (b as Record<string, unknown>)[k]
    if (ArrayBuffer.isView(x)) {
      const u = x as unknown as ArrayLike<number>, v = y as ArrayLike<number>
      if (u.length !== v.length) return k
      for (let i = 0; i < u.length; i++) if (!Object.is(u[i], v[i])) return k
    } else if (JSON.stringify(x) !== JSON.stringify(y)) return k
  }
  return ''
}
/** Run a stepper to its end; the slices it took. */
function drain(step: () => boolean, cap = 1e5): number {
  let n = 1
  while (step() && n < cap) n++
  return n
}

export async function workshopFirstDrawChecks(assert: Assert) {
  // 1) AO in row slices ≡ the one-shot bake, on windows round the grid's edges and on the whole grid
  {
    const rand = rngFor(781, 1), bad: string[] = []
    let cases = 0
    for (let t = 0; t < 24; t++) {
      const cols = 12 + Math.floor(rand() * 60), rows = 12 + Math.floor(rand() * 60), n = cols * rows
      const x0 = Math.floor(rand() * cols), y0 = Math.floor(rand() * rows)
      const bounds: [number, number, number, number] | undefined = t % 4 === 0 ? undefined : [x0, y0, Math.min(cols - 1, x0 + Math.floor(rand() * cols)), Math.min(rows - 1, y0 + Math.floor(rand() * rows))]
      const data = new Float32Array(n)
      for (let i = 0; i < n; i++) data[i] = rand() < .3 ? 0 : (rand() - .3) * 4
      const make = (): HeightRaster => ({ grid: { cols, rows }, space: 'card', bounds, data: data.slice(), mask: new Float32Array(n).fill(1) })
      for (const mode of ['blur', 'horizon'] as const) {
        const o: AOOptions = { radius: 1 + rand() * 4, strength: rand(), mode }, rowsPer = [1, 5, 16][t % 3]
        const one = ambientOcclusion(make(), o).data, h = make()
        drain(() => stepAmbientOcclusion(h, o, rowsPer))
        const sliced = ambientOcclusion(h, o), again = ambientOcclusion(h, o)
        cases++
        const diff = one.findIndex((v, i) => !Object.is(v, sliced.data[i]))
        if (diff >= 0 || sliced !== again) bad.push(`${t}/${mode}: cell ${diff}`)
      }
    }
    assert('workshop first-draw: stepAmbientOcclusion in row slices ≡ ambientOcclusion, bit for bit, and lands in its cache (#781)', !bad.length, bad.join('; ') || `${cases} rasters`)
  }

  const { kintsugiHooks: K, matKintsugi } = await import('../../src/widgets/boards/workshop-kintsugi')
  // 2) fracture in slices ≡ the one-shot fracture, on the open plate and on a plate with seams
  {
    const plate = K.plateMask(), bad: string[] = []
    let seams: Uint8Array | undefined, cases = 0
    for (let t = 0; t < 10; t++) {
      const o: FractureOptions = { cols: 144, rows: 144, plate, seams, impact: [30 + (t * 37) % 90, 30 + (t * 53) % 90], seed: t * 7 + 1, rings: 1 + (t % 3) }
      const one = fracture(o), s = fractureSteps(o)
      drain(() => s.step(1 + (t % 9)))
      const diff = sameFields(one, s.result() as Fracture)
      cases++
      if (diff) bad.push(`${t}: ${diff}`)
      seams = t % 4 === 3 ? undefined : Uint8Array.from(seams ?? new Uint8Array(144 * 144))
      if (seams) for (const i of one.order) seams[i] = 1
    }
    assert('workshop first-draw: fractureSteps ≡ fracture, bit for bit, with and without old seams (#781)', !bad.length, bad.join('; ') || `${cases} breaks`)
  }

  // 3) the frost flakes and the ice fern in slices ≡ their one-shot bakes
  {
    const { frostHooks: F } = await import('../../src/widgets/boards/workshop-frost')
    const bad: string[] = []
    F.FLAKES.forEach(([beta, gamma], k) => {
      const o = { radius: 34, beta, gamma, maxSteps: 6000 }, s = reiterSteps(o)
      drain(() => s.step(1 + 11 * k))
      const diff = sameFields(reiter(o), s.result()!)
      if (diff) bad.push(`flake ${k}: ${diff}`)
    })
    // dlaSteps is a generator (#818) that pauses after every walker, as mat-ice's warm-up drives it
    const fern = { w: 96, h: 96, n: 2600, seed: 17, kill: 1.6, minStep: .6 }, gen = dlaSteps(fern)
    let grown: Dla | undefined
    while (!grown) { const r = gen.next(); if (r.done) grown = r.value }
    const diff = sameFields(dla(fern), grown)
    if (diff) bad.push(`fern: ${diff}`)
    assert('workshop first-draw: reiterSteps ≡ reiter (every flake) and dlaSteps ≡ dla (the fern), bit for bit (#781)', !bad.length, bad.join('; ') || `${F.FLAKES.length} flakes + fern`)
  }

  // 4) the koi scene in slices ≡ the one-shot scene: its bakes, and the world's state some steps in
  {
    const { KOI_SPEC, koiSpecFor } = await import('../../src/widgets/boards/pond/koi')
    const bad: string[] = []
    for (const [name, spec] of [['canonical', KOI_SPEC], ['day 3', koiSpecFor(3, 0)], ['day 17 age 25', koiSpecFor(17, 25)]] as const) {
      const one = createKoiPond(spec), s = koiPondSteps(spec)
      drain(() => s.step(3))
      const sliced = s.result()!
      for (const k of ['bank', 'shore', 'water'] as const) if (sameFields({ v: one[k] }, { v: sliced[k] })) bad.push(`${name}: ${k}`)
      if (one.markings.some((m, i) => sameFields({ m }, { m: sliced.markings[i] }))) bad.push(`${name}: markings`)
      for (const n of [1, 240, 500]) if (sameFields({ s: simAtStep(one.world.sim, n) }, { s: simAtStep(sliced.world.sim, n) })) bad.push(`${name}: state at ${n}`)
    }
    assert('workshop first-draw: koiPondSteps ≡ createKoiPond, bit for bit (bakes and world state), on three ponds (#781)', !bad.length, bad.join('; ') || '3 ponds')
  }

  // 5) prepare() finishes, then is a no-op, and the warmed frames still match the goldens (wall clock frozen as goldens)
  {
    const Real = Date
    freezeWallClock()
    try {
      const { matFrost } = await import('../../src/widgets/boards/workshop-frost')
      const { matIce } = await import('../../src/widgets/boards/workshop-ice')
      const { pondKoi } = await import('../../src/widgets/boards/pond/koi')
      const golden = { ...JSON.parse(readFileSync('goldens/workshop.json', 'utf8')).presets, 'pond-koi': JSON.parse(readFileSync('goldens/pond.json', 'utf8')).presets['pond-koi'] } as Record<string, Record<string, Entry>>
      const bad: string[] = [], info: string[] = []
      for (const p of [matKintsugi, matFrost, matIce, pondKoi] as WidgetPreset[]) {
        const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
        const slices = run?.step ? drain(run.step, 2000) : 0
        const warm = p.prepare?.({ ...p.defaults }, false) === undefined
        const row = goldenRow(p), want = golden[p.id]
        const same = Object.keys(want).every(t => row[t]?.hash === want[t].hash && row[t]?.dots === want[t].dots)
        // an earlier group in the same process (`pnpm verify --jobs 1`) may have warmed a cache already: no runner is fine
        info.push(run ? `${p.id} ${slices} slices` : `${p.id} already warm`)
        if (!warm || slices >= 2000 || !same) bad.push(`${p.id}: run=${!!run} slices=${slices} warm=${warm} golden=${same}`)
      }
      assert('workshop first-draw: kintsugi, frost, ice and koi prepare() in slices, then are warm, and their frames match the goldens (#781)', !bad.length, bad.join('; ') || info.join(', '))
    } finally { globalThis.Date = Real }
  }

  // 6) the cards whose worlds live on the main thread skip the sampling worker instead of failing there first
  {
    const { matIce } = await import('../../src/widgets/boards/workshop-ice')
    registerPresets([matKintsugi, matIce])
    const sent = [matKintsugi, matIce].filter(p => workerIds.has(withChrome(p))).map(p => p.id)
    assert('workshop first-draw: mat-kintsugi and mat-ice are main-thread cards, never sent to the sampling worker (#781)', !sent.length, sent.join(', '))
  }

  // 7) a render that finds new warm-up work while nothing else changed still starts it (#781 review): frost warm on one
  //    day, then the minute tick lands on a day whose flake isn't grown. DotCanvas's effect is replayed with React's rule
  //    (re-run when a dep differs by Object.is), its runner drained in place, `done` bumping `rev` as DotCanvas does.
  {
    const Real = Date
    try {
      const { matFrost, flakeOf } = await import('../../src/widgets/boards/workshop-frost')
      const prepare = matFrost.prepare!, data = { ...matFrost.defaults }, dataKey = JSON.stringify(data)
      const card = (deps: (prep: unknown, rev: number) => unknown[]) => {
        let rev = 0, last: unknown[] | undefined, started = 0, running: { step: () => boolean } | undefined, ready = false
        const render = () => {
          const prep = prepare(data, false) as { step: () => boolean } | undefined, now = deps(prep, rev)
          if (!last || now.some((d, i) => !Object.is(d, last![i]))) { running = prep; if (prep) started++; last = now }
          ready = !prep
        }
        return {
          render,
          settle() { for (let n = 0; running && n < 4; n++) { drain(running.step, 5000); running = undefined; rev++; render() } },
          get state() { return { ready, started } },
        }
      }
      freezeWallClock(2026, 0, 1)
      const day0 = flakeOf(new Date())
      let day = 2
      for (; day < 60; day++) { freezeWallClock(2026, 0, day); if (flakeOf(new Date()) !== day0 && prepare(data, false)) break }
      const run = (deps: (prep: unknown, rev: number) => unknown[]) => {
        freezeWallClock(2026, 0, 1)
        const c = card(deps)
        c.render(); c.settle()
        const before = c.state.ready
        freezeWallClock(2026, 0, day) // the tick: same data, same turn, no bump
        c.render(); c.settle()
        return { before, ...c.state }
      }
      const was = run((prep, rev) => prepareDeps(prepare, true, rev, dataKey, false, prep).slice(0, 5)) // the deps before the fix
      const fixed = run((prep, rev) => prepareDeps(prepare, true, rev, dataKey, false, prep))
      const ok = day < 60 && fixed.before && fixed.ready && fixed.started >= 1 && !was.ready
      assert('workshop first-draw: a render that finds new warm-up work (frost on a new day) starts its runner and the card gets ready (#781)', ok,
        `day ${day}; old deps ready=${was.ready}; prepareDeps ready=${fixed.ready} runners=${fixed.started}`)
    } finally { globalThis.Date = Real }
  }
}

if (/verify[\\/]workshop-first-draw\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('workshop first-draw')
  await workshopFirstDrawChecks(assert)
  done('workshop first-draw checks passed')
}
