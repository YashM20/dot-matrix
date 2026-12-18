/**
 * The koi pond card in the real scene (L1.6–L1.9 of scripts/life.ts): steering, the world (purity, seam, memory,
 * robustness, cost), the card (t = 0, one accent, frame budget, style B, flicker) and interaction (tap, hold, flick,
 * live frames). Called from `lifeChecks`.
 */
import {
  bodyRaster, createBodyRaster, drawKoiPond, koiBulge, koiView, KOI_SLOTS, matchStats, matchTile, MODE_BEND, MODE_ESCAPE,
  pelletViews, PEL_FLOATING, POND_DT, rippleEnergy, SHAPE3, tailBeatHz, waveAt,
} from '../src/engine/life'
import { simAtStep, simLoop, simReset, simStep } from '../src/engine/sim'
import { worldAt, worldReset, type FrameInput } from '../src/engine/physics/world'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { withChrome, type WidgetPreset } from '../src/widgets/types'
import { fmtLoaded, medianLoaded } from './lib/load'
import { median, pond, rng, time, type Assert } from './life-kit'

/** L1.6–L1.9: the pond world, its card and the visitor's input. */
export async function lifePondChecks(assert: Assert, load: number): Promise<void> {
  // ── the pond world ──────────────────────────────────────────────────────────────────────────────
  const { pondProbe, pondBoard } = await pond(), P = pondProbe.koi.pond, W = P.world, sim = W.sim, L0 = P.bodies.map(b => b.length)
  const card = pondBoard[0] as WidgetPreset
  const frame = (t: number, data: Record<string, number> = {}, extra: object = {}) => sampleLayers(withChrome(card)({ t, data, ...extra }), card.grid, card.style, dot480)
  const key = (t: number) => JSON.stringify(frame(t))
  // the pond world has no gravity: (gx, gy) is the hub's tilt, 0 at rest (L3.6)
  const pristine = { pointers: [], gx: 0, gy: 0, kick: false, live: -1, quiet: Infinity }
  const [start, len] = simLoop(sim)

  // ── L1.6 steering (in the real scene) ──
  {
    const s = new Float32Array(P.layout.size)
    W.spec.init(s)
    let maxSdf = -Infinity, maxTurn = 0, cstartTurns = 0
    const prev = new Float32Array(12)
    for (let i = 0; i < 6; i++) { const v = koiView(P, s, i); prev[2 * i] = v.hx; prev[2 * i + 1] = v.hy }
    for (let n = 0; n < 18000; n++) {
      W.spec.step(s, n, pristine)
      for (let i = 0; i < 6; i++) {
        const v = koiView(P, s, i)
        maxSdf = Math.max(maxSdf, P.spec.sdf(v.x, v.y))
        const turn = Math.acos(Math.max(-1, Math.min(1, v.hx * prev[2 * i] + v.hy * prev[2 * i + 1])))
        if (v.mode !== MODE_BEND) maxTurn = Math.max(maxTurn, turn); else cstartTurns++
        prev[2 * i] = v.hx; prev[2 * i + 1] = v.hy
      }
    }
    assert('life/steer: 6 koi in the pond SDF for 10 simulated minutes (max sdf at the head < 0)', maxSdf < 0, `max sdf ${maxSdf.toFixed(2)}, ${pondProbe.koi.globals(s).wallHits} wall pushes`)
    assert('life/steer: turn rate ≤ cap + 1e-3 outside C-starts', maxTurn / POND_DT <= 1.8 + 1e-3 / POND_DT && cstartTurns === 0, `max ${(maxTurn / POND_DT).toFixed(3)} rad/s (burst cap 1.8)`)
    // C-start: a tap right beside koi 0 in a live run
    worldReset(W)
    const t0 = 16, s0 = worldAt(W, t0), k0 = koiView(P, s0, 0), sx = k0.x - k0.hy * 6, sy = k0.y + k0.hx * 6
    const h0 = [k0.hx, k0.hy]
    const fr = (t: number, f?: FrameInput) => worldAt(W, t, f)
    fr(t0 + 1 / 30, { pointers: [{ id: 1, x: sx, y: sy, down: true }] })
    const pre = koiView(P, fr(t0 + 2 / 30, { pointers: [{ id: 1, x: sx, y: sy, down: true }] }), 0)
    h0[0] = pre.hx; h0[1] = pre.hy
    // the release step starts the C-start (and takes its first bend step); time counts steps from there
    let s1 = fr(t0 + 3 / 30, { pointers: [{ id: 1, x: sx, y: sy, down: false }] })
    let turned = 0, turnT = 0, peak = 0, peakT = 0
    const speeds: number[] = []
    const startedBend = koiView(P, s1, 0).mode === MODE_BEND
    for (let k = 1; k <= 20; k++) {
      s1 = fr(t0 + (3 + k) / 30)
      const v = koiView(P, s1, 0), ang = Math.acos(Math.max(-1, Math.min(1, v.hx * h0[0] + v.hy * h0[1])))
      if (!turnT && v.mode === MODE_ESCAPE) { turned = ang; turnT = (k + 1) / 30 }
      if (v.u / L0[0] > peak) peak = v.u / L0[0]
      speeds.push(v.u / L0[0])
    }
    // the escape speed creeps toward 2.6 L/s by fractions of a percent a step: time it to 98 % of its peak
    peakT = (speeds.findIndex(u => u >= .98 * peak) + 2) / 30
    const deg = turned * 180 / Math.PI
    assert('life/steer: a C-start turns 90–130° in ≤ .16 s and peaks ≥ 2.4 L/s (98 % of its peak) by .55 s', startedBend && deg >= 90 && deg <= 130 && turnT <= .16 + 1e-9 && peak >= 2.4 && peakT <= .55,
      `${deg.toFixed(0)}° in ${turnT.toFixed(3)} s, peak ${peak.toFixed(2)} L/s at ${peakT.toFixed(2)} s`)
    // the beat the scene runs: phase advances by 2π·tailBeatHz(U, L)·dt, and the tail's peak-to-peak excursion is 2·A(1)
    const L = P.bodies[0].length, sts = [.28, .5, 1].map(k => { const U = k * L, A = Math.abs(Math.max(...Array.from({ length: 64 }, (_, j) => waveAt(P.bodies[0], 1, j * Math.PI / 32, 1)))); return tailBeatHz(U, L) * 2 * A / U })
    assert('life/steer: cruise Strouhal f·2A/U ∈ [.27, .33]', sts.every(st => st >= .27 && st <= .33), `St ${sts.map(x => x.toFixed(3)).join(' / ')} at .28 / .5 / 1 L/s`)
    worldReset(W)
  }

  // ── L1.7 world ──
  {
    simReset(sim); worldReset(W)
    const ts = [0, 1.3, 7.7, 3600.2], first = ts.map(key)
    simReset(sim)
    const again = [...ts].reverse().map(key).reverse()
    assert('pond: pristine is pure in t (0, 1.3, 7.7, 3600.2, any order, after a cold replay)', first.every((k, i) => k === again[i]))
    const end = simAtStep(sim, start + len - 1).slice(), s0 = simAtStep(sim, start).slice()
    const far = Math.max(...L0.map((L, i) => { const a = koiView(P, end, i), b = koiView(P, s0, i); return Math.hypot(a.x - b.x, a.y - b.y) / L }))
    const fEnd = new Set(frame((len - 1) * POND_DT).map(d => `${d.x},${d.y},${d.r},${d.color}`)), fStart = new Set(frame(len * POND_DT).map(d => `${d.x},${d.y},${d.r},${d.color}`))
    let diff = 0
    for (const d of fEnd) if (!fStart.has(d)) diff++
    for (const d of fStart) if (!fEnd.has(d)) diff++
    const share = diff / Math.max(fEnd.size, fStart.size)
    assert('pond: seam: koi heads within .5 L of the loop start 1 step before the wrap; a dot diff at the wrap ≤ 15 % of dots', far <= .5 && share <= .15, `heads ≤ ${far.toFixed(3)} L, ${(share * 100).toFixed(1)} % dots differ`)
    // memory: 2 loops + 20 scrubs
    simReset(sim)
    for (let k = 0; k <= 2 * len; k += 3) worldAt(W, k * POND_DT)
    const warm = [...sim.checkpoints.keys()].sort((a, b) => a - b).join()
    const rr = rng(11)
    for (let k = 0; k < 20; k++) worldAt(W, rr() * 200)
    const after = [...sim.checkpoints.keys()].sort((a, b) => a - b).join()
    const bytes = (sim.checkpoints.size + 6) * P.layout.size * 4
    assert('pond: total memory (checkpoints + 6 working copies) ≤ 288 KB after 2 loops + 20 random scrubs, and 0 evictions once warm', bytes <= 288 * 1024 && warm === after && sim.checkpoints.size <= 16,
      `${(bytes / 1024).toFixed(1)} KB (${sim.checkpoints.size} checkpoints × ${(P.layout.size * 4 / 1024).toFixed(1)} KB + 6 copies); render scratch outside: tile raster ${((pondProbe.koi.raster.tone.length * 5 + pondProbe.koi.raster.bigTone.length * 5) / 1024).toFixed(0)} KB, markings ${(P.markings.length * 1024 / 1024).toFixed(0)} KB`)
    // violent input
    worldReset(W)
    const resets0 = W.resets, rv = rng(13)
    let tt = 10, finite = true
    for (let k = 0; k < 600; k++) {
      tt += 1 / 30
      const s = worldAt(W, tt, { pointers: [{ id: 1, x: rv() * 200 - 30, y: rv() * 200 - 30, down: rv() < .5 }, { id: 2, x: rv() * 144, y: rv() * 144, down: rv() < .3 }], kick: rv() < .05 })
      if (!s.every(Number.isFinite)) finite = false
    }
    assert('pond: 600 steps of violent random input stay finite (resets = 0)', finite && W.resets === resets0, `resets ${W.resets - resets0}, dropped ${W.dropped}`)
    worldReset(W)
    const s = new Float32Array(P.layout.size)
    W.spec.init(s)
    for (let n = 0; n < 200; n++) W.spec.step(s, n, pristine)
    const ms = median(Array.from({ length: 7 }, (_, k) => time(() => { for (let n = 0; n < 60; n++) W.spec.step(s, 200 + k * 60 + n, pristine) })[0] / 60))
    assert('pond: step ≤ .25 ms (median × load)', ms <= .25 * load, `${ms.toFixed(3)} ms`)
  }

  // ── L1.8 the card ──
  {
    simReset(sim); worldReset(W)
    const s0 = worldAt(W, 0), koi = pondProbe.koi.koi(s0)
    const inWater = koi.every(k => P.spec.sdf(k.x, k.y) < 0)
    const spread = koi.every((a, i) => koi.every((b, j) => i === j || Math.hypot(a.x - b.x, a.y - b.y) > 6))
    const ring = rippleEnergy(P.ripple, s0)
    const pads = (P.spec.pads ?? []).filter(([x, y]) => P.spec.sdf(x, y) < 0).length
    assert('pond-koi: t = 0 shows 6 koi, ≥ 1 ring, 3 pads, no pellets', koi.length === 6 && inWater && spread && ring > .05 && pads === 3 && !pelletViews(P, s0).length, `ring energy ${ring.toFixed(3)}`)
    // one accent, red only inside koi cover
    const chroma = new Set([dot480.dotActive, dot480.dotActiveDim])
    let bad = 0, redOut = 0, reds = 0
    const body = createBodyRaster()
    for (const t of [0, 1.3, 6.5, 7.7, 21.2, 30]) {
      const dots = frame(t), s = worldAt(W, t), cover = new Set<number>()
      for (let i = 0; i < 6; i++) {
        const o = P.layout.KOI + KOI_SLOTS * i
        bodyRaster(P.bodies[i], P.chains[i], s, s[o + 5], s[o + 6], body, koiBulge(P, s, i))
        for (let j = 0; j < body.h; j++) for (let k = 0; k < body.w; k++) if (body.cover[j * body.w + k]) cover.add(Math.floor((body.y0 + j - 11) / 4) * 36 + Math.floor((body.x0 + k) / 4))
      }
      for (const d of dots) {
        if (d.color === dot480.dotActiveDim || (!chroma.has(d.color) && ![dot480.dotFaint, dot480.dotMid, dot480.dotIdle, dot480.value].includes(d.color))) bad++
        if (d.color !== dot480.dotActive) continue
        reds++
        const cx = d.x / 2.25 - .5, cy = d.y / 2.25 - .5, ti = Math.floor((cy - 11) / 4) * 36 + Math.floor(cx / 4)
        if (!cover.has(ti)) redOut++
      }
    }
    assert('pond: one accent: the only chromatic colour is dotActive (no dotActiveDim until the owner rules, D2), and red only inside koi cover', bad === 0 && redOut === 0 && reds > 0, `${reds} red dots, ${redOut} outside cover, ${bad} off-palette`)
    // frame budget, warm
    for (let i = 0; i < 8; i++) frame(5 + i / 30)
    // the load is sampled next to the frames (scripts/lib/load.ts): a factor from the top of the script goes stale
    const split = { draw: 0, layers: 0, sample: 0 }
    const fr = medianLoaded(i => {
      const t = 5.5 + i / 30
      const a = performance.now(), ls = withChrome(card)({ t, data: {} }), b = performance.now()
      sampleLayers(ls, card.grid, card.style, dot480)
      split.layers += b - a; split.sample += performance.now() - b
    }, 15)
    // the draw alone (world already at t)
    const s = worldAt(W, 5.5), r = pondProbe.koi.raster
    const draw = median(Array.from({ length: 9 }, () => time(() => drawKoiPond(P, s, 5.5, 9.7, r))[0]))
    assert('pond-koi: frame (layers + sample) ≤ 4 ms median warm × load', fr.ms <= 4 * fr.load, `${fmtLoaded(fr)} (layers incl. step + draw ${(split.layers / 15).toFixed(2)}, sample ${(split.sample / 15).toFixed(2)}; draw alone ${draw.toFixed(2)})`)
    // glyph matching: memo hits after 60 frames, and its cost per frame
    matchStats.hits = matchStats.misses = 0
    for (let i = 0; i < 60; i++) frame(8 + i / 30)
    const hitRate = matchStats.hits / Math.max(1, matchStats.hits + matchStats.misses), perFrame = (matchStats.hits + matchStats.misses) / 60
    const sub = new Float32Array(16), rr = rng(4), vecs = Array.from({ length: 256 }, () => Float32Array.from({ length: 16 }, () => Math.round(rr() * 3) / 3))
    vecs.forEach(v => matchTile(SHAPE3, v))
    const per = median(Array.from({ length: 7 }, () => time(() => { for (let k = 0; k < 2560; k++) { sub.set(vecs[k & 255]); matchTile(SHAPE3, sub) } })[0] / 2560))
    assert('life/glyph: matchTile memo ≥ 90 % hits on the koi card (after 60 frames)', hitRate >= .9, `${(hitRate * 100).toFixed(1)} % of ${(perFrame).toFixed(0)} matches per frame`)
    assert('pond-koi: glyph matching ≤ .3 ms per frame', per * perFrame <= .3 * load, `${(per * perFrame * 1000).toFixed(0)} µs (${perFrame.toFixed(0)} × ${(per * 1e6).toFixed(0)} ns)`)
    // style B: interior tiles are lattice dots only
    worldAt(W, 9); const sB = worldAt(W, 9)
    drawKoiPond(P, sB, 9, 9.7, r)
    let bigs = 0, leaks = 0
    for (let ti = 0; ti < r.bigTone.length; ti++) {
      if (r.bigTone[ti] < 0) continue
      bigs++
      const tx = ti % 36, ty = (ti / 36) | 0
      for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (r.tone[(11 + ty * 4 + j) * 144 + tx * 4 + i] >= 0) leaks++
    }
    assert('pond-koi: no interior tile emits card-pitch dots (lattice layer only) [style B]', P.bodyStyle === 'lattice' && bigs > 20 && leaks === 0, `${bigs} lattice dots, ${leaks} card cells under them`)
    // flicker budget on a held field: frozen state, t advancing at 30 fps
    const held = worldAt(W, 12).slice(), prevT = new Int8Array(r.tone.length), prevB = new Int8Array(r.bigTone.length)
    let changed = 0, frames = 0
    const tileChanged = new Uint8Array(36 * 33)
    for (let k = 0; k <= 120; k++) {
      drawKoiPond(P, held, 12 + k / 30, 9.7, r)
      if (k > 0) {
        tileChanged.fill(0)
        for (let i = 0; i < r.tone.length; i++) if (r.tone[i] !== prevT[i]) { const y = Math.floor(i / 144) - 11; if (y >= 0) tileChanged[Math.floor(y / 4) * 36 + Math.floor((i % 144) / 4)] = 1 }
        for (let i = 0; i < r.bigTone.length; i++) if (r.bigTone[i] !== prevB[i]) tileChanged[i] = 1
        changed += tileChanged.reduce((a, b) => a + b, 0); frames++
      }
      prevT.set(r.tone); prevB.set(r.bigTone)
    }
    const perF = changed / frames / (36 * 33)
    assert('life/glyph: flicker budget: on a held field (frozen world state, t advancing at the card\'s fps), ≤ 2 % of tiles change per card frame over 120 frames', perF <= .02, `${(perF * 100).toFixed(2)} % per frame`)
  }

  // ── L1.9 interaction ──
  {
    simReset(sim); worldReset(W)
    const t0 = 16, s0 = worldAt(W, t0).slice(), k0 = koiView(P, s0, 2)
    const px = k0.x + k0.hx * 4, py = k0.y + k0.hy * 4
    const ptr = (down: boolean, x = px, y = py) => ({ pointers: [{ id: 3, x, y, down }] })
    let t = t0
    const at = (f?: FrameInput) => { t += 1 / 30; return worldAt(W, t, f) }
    at(ptr(true)); at(ptr(true)); at(ptr(true))
    let s = at() // the touch lifts: the pointer leaves the frame
    const near = P.bodies.map((b, i) => { const v = koiView(P, s0, i); return Math.hypot(v.x - px, v.y - py) < .7 * b.length ? i : -1 }).filter(i => i >= 0)
    const startled = near.every(i => { const v = koiView(P, s, i); return v.mode === MODE_BEND || v.mode === MODE_ESCAPE || v.refractory > 0 })
    const dropped = pelletViews(P, s).filter(p => p.state === 1).length
    for (let k = 0; k < 18; k++) s = at()
    const floating = pelletViews(P, s).filter(p => p.state === PEL_FLOATING && p.age < 1).length
    // the heal waits until the food is gone and the loop seam has passed (#90): allow up to a loop and a bit
    const tTap = t
    for (let k = 0; k < 30 * 60 && W.mode !== 'pristine'; k++) s = at()
    const healedMode = W.mode, liveKey = key(t)
    worldReset(W)
    const pristineKey = key(t), healed = healedMode === 'pristine' && liveKey === pristineKey
    assert('pond-koi: a tap drops 5–7 pellets that land with ripples, startles koi within .7 L, and heals to pristine once the meal is over (frame = pristine frame)',
      dropped >= 5 && dropped <= 7 && floating === dropped && near.length > 0 && startled && healed, `${dropped} pellets, ${floating} floating after .6 s, ${near.length} koi near (${startled ? 'startled' : 'not startled'}), healed ${healedMode} ${(t - tTap).toFixed(1)} s later`)
    // hold 1.2 s → lure, no pellets. How many koi reach the lure in 1.2 s depends on where they are when the hold
    // starts (0–5 over start times, on the L2 code as on L3), so the hold runs from 24 starts across the loop and is
    // compared with the pristine run at the same moments: more koi within 1 L, every koi closer on average. (Over these
    // starts the L2 code gave 2.58 koi within 1 L vs 1.83 pristine and .11 L closer; L3 2.67 vs 2.21 and .10 L.)
    const lx = 72, ly = 80, within = (st: Float32Array) => P.bodies.filter((b, i) => { const v = koiView(P, st, i); return Math.hypot(v.x - lx, v.y - ly) < b.length }).length
    const spread = (st: Float32Array) => P.bodies.reduce((a, b, i) => { const v = koiView(P, st, i); return a + Math.hypot(v.x - lx, v.y - ly) / b.length }, 0)
    let close = 0, alone = 0, best = 0, pellets = 0, gain = 0
    for (let k = 0; k < 24; k++) {
      simReset(sim); worldReset(W)
      t = 2 * k + .5
      const d0 = spread(worldAt(W, t))
      for (let j = 0; j < 36; j++) s = at(ptr(true, lx, ly))
      const c = within(s)
      close += c; best = Math.max(best, c); gain += d0 - spread(s); alone += within(simAtStep(sim, simStep(sim, t)))
      s = at(ptr(false, lx, ly))
      pellets += pelletViews(P, s).filter(p => p.state === 1).length
    }
    assert('pond-koi: hold 1.2 s → the lure draws koi (24 starts: ≥ 2 koi within 1 L on average and more than pristine, ≥ 3 at best, koi ≥ .05 L closer), no pellets',
      close / 24 >= 2 && close > alone && best >= 3 && gain / 24 / P.bodies.length >= .05 && pellets === 0,
      `${(close / 24).toFixed(2)} koi within 1 L on average (best ${best}), pristine ${(alone / 24).toFixed(2)}, ${(gain / 24 / P.bodies.length).toFixed(2)} L closer, ${pellets} pellets`)
    // flick across a koi at 240 cells/s (L3.2 raised the threshold from 90 to 200 cells/s)
    simReset(sim); worldReset(W)
    t = 34; const sf = worldAt(W, t).slice(), kf = koiView(P, sf, 4)
    const nx = -kf.hy, ny = kf.hx
    for (let k = -8; k <= 8; k++) s = at({ pointers: [{ id: 4, x: kf.x + nx * k * 8 + kf.hx * k * .3, y: kf.y + ny * k * 8 + kf.hy * k * .3, down: false }] })
    const fv = koiView(P, s, 4)
    assert('pond-koi: a 240 cells/s flick startles the koi it passes', fv.refractory > 0, `mode ${fv.mode}, refractory ${fv.refractory.toFixed(2)}`)
    // live frame cost with a moving pointer
    const live = medianLoaded(k => { t += 1 / 30; const f = { pointers: [{ id: 5, x: 40 + k * 3, y: 70 + (k % 5), down: false, inside: true, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 }] }; return sampleLayers(withChrome(card)({ t, data: {}, ...f }), card.grid, card.style, dot480) }, 20)
    assert('pond-koi: live frame with a moving pointer ≤ 4 ms × load', live.ms <= 4 * live.load, `${fmtLoaded(live)}, mode ${W.mode}`)
    worldReset(W); simReset(sim)
  }
}
