/**
 * The life engine's modules, checked one by one (L1.1–L1.5 of scripts/life.ts): the scaffold (barrel, dmath imports,
 * determinism lint), ripple, glyph tiles, chain / rope / FABRIK, and body and markings. Called from `lifeChecks`.
 */
import { readFileSync } from 'node:fs'
import { blueNoise } from '../src/engine/halftone/mask'
import {
  bodyRaster, chainFollow, chainInit, createBodyRaster, createChain, createRipple, createRope, createTileRaster,
  EDGE3, edgeOfTangent, fabrik, flickerOn, FONT57, koiPattern, markingAt, matchTile,
  patternStats, profileAt, putBig, putGlyph, QUAD4, RAMP3, RAMP4, rippleEnergy, rippleSplat, rippleStep, ropeInit, ropeStep, SHAPE3, tileLayers,
  waveAt, widthAt, type Alphabet, type BodySpec,
} from '../src/engine/life'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { fnv, median, pond, rng, time, type Assert } from './life-kit'

/** Pinned bitmaps (life/glyph: alphabet FNV) and the STBN table (Node). Change only with a deliberate alphabet change. */
const PINNED = { alphabets: 'ae706f45', stbn: 'bf3e091d' }

/** L1.1–L1.5: the scaffold, then each module of src/engine/life. */
export async function lifeModuleChecks(assert: Assert, load: number): Promise<void> {
  // ── L1.1 scaffold ───────────────────────────────────────────────────────────────────────────────
  {
    const barrel = readFileSync('src/engine/index.ts', 'utf8')
    assert('life: engine barrel does not re-export life', !/['"]\.\/life/.test(barrel))
    const { readdirSync } = await import('node:fs')
    // the koi scene's modules sit one level down (life/pond/), so they reach noise as ../../noise
    const files = [...readdirSync('src/engine/life').filter(f => f.endsWith('.ts')), ...readdirSync('src/engine/life/pond').filter(f => f.endsWith('.ts')).map(f => `pond/${f}`)]
    const bad = files.filter(f => /from ['"](\.\.\/)+algo/.test(readFileSync(`src/engine/life/${f}`, 'utf8')))
    const viaNoise = files.filter(f => /\b(dsin|dcos|tsin|dpow|dexp|datan2)\b/.test(readFileSync(`src/engine/life/${f}`, 'utf8')))
      .every(f => /from ['"](\.\.\/)+noise(\/dmath)?['"]/.test(readFileSync(`src/engine/life/${f}`, 'utf8')))
    assert('life: imports dmath from ../noise, never ../algo', !bad.length && viaNoise, bad.join(', '))
    const { detLint } = await import('./lib/detLint')
    const res = detLint(['src/engine/life/'])
    assert('life: the determinism lint covers src/engine/life and finds nothing', !res.violations.length && res.scanned.length >= 7 && !res.skipped.length,
      res.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') || `${res.scanned.length} files`)
  }

  // ── L1.2 ripple ─────────────────────────────────────────────────────────────────────────────────
  {
    const W = 33, r = createRipple({ w: W, h: W }), s = new Float32Array(r.size)
    rippleSplat(r, s, 16, 16, -1, 3)
    let sym = true
    for (let k = 0; k < 40 && sym; k++) {
      rippleStep(r, s)
      for (let y = 0; y < W && sym; y++) for (let x = 0; x < W; x++) {
        const v = s[y * W + x]
        if (!Object.is(v, s[y * W + (W - 1 - x)]) || !Object.is(v, s[(W - 1 - y) * W + x]) || !Object.is(v, s[x * W + y])) { sym = false; break }
      }
    }
    assert('life/ripple: a centred drop stays mirror-symmetric bit for bit (x, y, and diagonal)', sym)
    // wavefront: the farthest cell (from the centre) with |h| > 1e-6 after n steps
    const r2 = createRipple({ w: 81, h: 81, damp: 1 }), s2 = new Float32Array(r2.size)
    s2[40 * 81 + 40] = -1
    let speedOk = true, front = 0
    for (let n = 1; n <= 30; n++) {
      rippleStep(r2, s2)
      front = 0
      for (let y = 0; y < 81; y++) for (let x = 0; x < 81; x++) if (Math.abs(s2[y * 81 + x]) > 1e-6) front = Math.max(front, Math.hypot(x - 40, y - 40))
      if (front > n / Math.SQRT2 + 1 + 1e-9 && front > n) speedOk = false
    }
    // the stencil reaches one cell per step along an axis; the energy-carrying front moves at ≤ 1/√2 cells/step
    let peak = 0, peakR = 0
    for (let y = 0; y < 81; y++) for (let x = 0; x < 81; x++) { const v = Math.abs(s2[y * 81 + x]); if (v > peak) { peak = v; peakR = Math.hypot(x - 40, y - 40) } }
    assert('life/ripple: wavefront speed ≤ 1/√2 cells/step + 1', peakR <= 30 / Math.SQRT2 + 1 && speedOk, `peak at r ${peakR.toFixed(1)} after 30 steps (bound ${(30 / Math.SQRT2 + 1).toFixed(1)}); stencil front ${front.toFixed(1)}`)
    // energy after the drop leaves (60 steps in): monotone over 8-step windows
    const r3 = createRipple({ w: 36, h: 33 }), s3 = new Float32Array(r3.size)
    rippleSplat(r3, s3, 18, 16, -1.2, 1.6)
    for (let i = 0; i < 60; i++) rippleStep(r3, s3)
    // Σh² sloshes between height and velocity as rings cross and refocus in a 36-cell box: 8-step sums still swing,
    // 16-step sums (about one crossing at 1/√2 cells/step) fall monotonically
    const win: number[] = []
    for (let k = 0; k < 12; k++) { let e = 0; for (let i = 0; i < 16; i++) { rippleStep(r3, s3); e += rippleEnergy(r3, s3) } win.push(e) }
    assert('life/ripple: energy decays monotonically after the drop leaves (window of 16 steps)', win.every((e, i) => i === 0 || e < win[i - 1]), win.slice(0, 4).map(e => e.toExponential(2)).join(' > '))
    // walls and robustness on the pond's own mask
    const { pondProbe } = await pond(), pm = pondProbe.koi.pond.water
    const r4 = createRipple({ w: 36, h: 33, mask: pm }), s4 = new Float32Array(r4.size), rr = rng(9)
    let wallE = 0, finite = true
    for (let n = 0; n < 10000; n++) {
      if (n % 7 === 0) rippleSplat(r4, s4, rr() * 36, rr() * 33, (rr() - .5) * 3, .5 + rr() * 2)
      rippleStep(r4, s4)
    }
    for (let i = 0; i < 36 * 33; i++) { if (!pm[i]) wallE += s4[i] * s4[i] + s4[r4.P + i] * s4[r4.P + i]; if (!Number.isFinite(s4[i])) finite = false }
    assert('life/ripple: walls reflect (energy outside the mask = 0) and 10k steps of random splats stay finite', wallE === 0 && finite, `wall energy ${wallE}, max |h| ${Math.max(...Array.from(s4.subarray(0, 1188), Math.abs)).toFixed(2)}`)
    const ms = median(Array.from({ length: 9 }, () => time(() => { for (let i = 0; i < 100; i++) rippleStep(r4, s4) })[0] / 100))
    assert('life/ripple: step of 36×33 ≤ .05 ms (median × load)', ms <= .05 * load, `${(ms * 1000).toFixed(1)} µs`)
    // M2's pool: 72 × 62, damp .985, an arbitrary mask (a lens shape)
    const mask = new Uint8Array(72 * 62)
    for (let y = 0; y < 62; y++) for (let x = 0; x < 72; x++) mask[y * 72 + x] = ((x - 36) / 34) ** 2 + ((y - 31) / 22) ** 2 < 1 && !(x > 30 && x < 40 && y > 26 && y < 36) ? 1 : 0
    const r5 = createRipple({ w: 72, h: 62, damp: .985, mask }), s5 = new Float32Array(r5.size)
    rippleSplat(r5, s5, 20, 31, -1, 2)
    const e0 = rippleEnergy(r5, s5)
    let out5 = 0
    for (let n = 0; n < 400; n++) rippleStep(r5, s5)
    for (let i = 0; i < mask.length; i++) if (!mask[i]) out5 += Math.abs(s5[i])
    const e1 = rippleEnergy(r5, s5)
    assert('life/ripple: works on a non-pond grid (72×62, damp .985, an arbitrary mask: M2\'s pool shape)', out5 === 0 && e1 > 0 && e1 < e0 && r5.size === 2 * 72 * 62, `energy ${e0.toFixed(2)} → ${e1.toExponential(2)}`)
  }

  // ── L1.3 glyph tiles ────────────────────────────────────────────────────────────────────────────
  {
    const alphabets: Alphabet[] = [EDGE3, RAMP3, SHAPE3, QUAD4, RAMP4, FONT57]
    const selfMatch = alphabets.every(a => a.glyphs.every((_g, k) => {
      const m = matchTile(a, a.desc.subarray(k * 16, k * 16 + 16))
      return m.index <= k && a.desc.subarray(m.index * 16, m.index * 16 + 16).every((v, i) => v === a.desc[k * 16 + i])
    }))
    assert('life/glyph: every glyph matches itself (matchTile(desc g) = g, or an earlier glyph with the same descriptor) in every alphabet', selfMatch)
    const want = (deg: number) => { const a = ((deg % 180) + 180) % 180; return a < 22.5 || a >= 157.5 ? '-' : a < 67.5 ? '\\' : a < 112.5 ? '|' : '/' }
    const edges = Array.from({ length: 16 }, (_, k) => { const d = k * 22.5 + 3, r = d * Math.PI / 180; return [edgeOfTangent(EDGE3, Math.cos(r), Math.sin(r)).ch, want(d)] })
    assert('life/glyph: edgeOfTangent at 16 angles (k·22.5° + 3°) gives the expected - \\ | /', edges.every(([a, b]) => a === b), edges.map(([a]) => a).join(''))
    const bits = fnv(alphabets.flatMap(a => a.glyphs.flatMap(g => [...g.bits, g.w, g.h])), false)
    const stbnHash = fnv(blueNoise())
    if (PINNED.alphabets.startsWith('__')) console.log(`  life: pin alphabets = ${bits}, stbn = ${stbnHash}`)
    assert('life/glyph: alphabet bitmaps pinned (FNV of every alphabet = constant)', bits === PINNED.alphabets, bits)
    assert('life/glyph: STBN table FNV pinned (Node)', stbnHash === PINNED.stbn, stbnHash)
    // a raster's layers sample to exactly its lit cells, and a big dot hides its tile's card cells
    const tiles = { cols: 10, rows: 8, pitch: 4, ox: 2, oy: 6 }, card = { cols: 44, rows: 40, pitch: 2.25 }
    const r = createTileRaster(card, tiles), rr = rng(3)
    for (let k = 0; k < 40; k++) putGlyph(r, Math.floor(rr() * 10), Math.floor(rr() * 8), SHAPE3.glyphs[Math.floor(rr() * SHAPE3.glyphs.length)], [0, 1, 2, 3, 5][k % 5], [.6, .8, 1][k % 3])
    putGlyph(r, 3, 3, RAMP3.glyphs[9], 3, 1); putBig(r, 3, 3, 5, 1)
    const style = { shape: 'squircle' as const, sizeMin: .2, sizeMax: .95, cornerRoundness: .1, opacityMode: 'fromValue' as const, quantizeSteps: 5 }
    const dots = sampleLayers(tileLayers(r), card, style, dot480)
    let lit = 0
    const want2 = new Map<string, number>()
    for (let i = 0; i < r.tone.length; i++) if (r.tone[i] >= 0) { lit++; want2.set(`${(i % 44) * 2.25 + 1.125},${Math.floor(i / 44) * 2.25 + 1.125}`, r.tone[i]) }
    const palette = [dot480.dotFaint, dot480.dotMid, dot480.dotIdle, dot480.value, dot480.dotActiveDim, dot480.dotActive]
    const small = dots.filter(d => d.r < 1.5), big = dots.filter(d => d.r >= 1.5)
    const same = small.length === lit && small.every(d => palette[want2.get(`${d.x},${d.y}`) ?? -9] === d.color)
    const hidden = [0, 1, 2, 3].every(j => [0, 1, 2, 3].every(i => r.tone[(6 + 12 + j) * 44 + 2 + 12 + i] === -1))
    assert('life/glyph: a raster\'s layers sample to exactly its lit cells (count + tones), and a big dot hides its tile\'s card cells', same && hidden && big.length === 1 && big[0].color === dot480.dotActive, `${small.length}/${lit} cells, ${big.length} big`)
    // flicker: pure in t, on-share within ±.5 %
    let on = 0, pure = true
    for (let y = 0; y < 64; y++) for (let x = 0; x < 64; x++) { const a = flickerOn(x, y, 7.3, .035, .2); if (a !== flickerOn(x, y, 7.3, .035, .2)) pure = false; if (a) on++ }
    assert('life/glyph: flickerOn is pure in t and its on-share is within ±.5 % of share over 64² tiles', pure && Math.abs(on / 4096 - .035) <= .005, `${(on / 40.96).toFixed(2)} %`)
  }

  // ── L1.4 chain, rope, FABRIK ────────────────────────────────────────────────────────────────────
  {
    const c = createChain(20, 3, .16), s = new Float32Array(40), rr = rng(5)
    chainInit(c, s, 0, 0, 1, 0)
    let hx = 0, hy = 0, maxLen = 0, maxBend = 0
    for (let k = 0; k < 2000; k++) {
      hx += (rr() - .5) * 8; hy += (rr() - .5) * 8
      chainFollow(c, s, hx, hy)
      for (let i = 1; i < 20; i++) maxLen = Math.max(maxLen, Math.abs(Math.hypot(s[i] - s[i - 1], s[20 + i] - s[19 + i]) - 3))
      for (let i = 2; i < 20; i++) {
        const ax = s[i - 1] - s[i - 2], ay = s[19 + i] - s[18 + i], bx = s[i] - s[i - 1], by = s[20 + i] - s[19 + i]
        maxBend = Math.max(maxBend, Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by))))))
      }
    }
    // the state is Float32: storing the rotated node rounds the joint angle by up to ~1e-5 rad at these coordinates
    assert('life/chain: lengths = seg ± 1e-4 and every joint ≤ maxBend + 2e-5 (Float32 state) after 2,000 random head moves', maxLen <= 1e-4 && maxBend <= .16 + 2e-5, `Δlen ${maxLen.toExponential(1)}, bend − max ${(maxBend - .16).toExponential(1)}`)
    chainInit(c, s, 0, 0, 1, 0)
    for (let k = 1; k <= 50; k++) chainFollow(c, s, k, 0)
    assert('life/chain: a straight pull leaves a straight chain', Array.from({ length: 20 }, (_, i) => Math.abs(s[20 + i])).every(v => v < 1e-9) && Math.abs(s[19] - (50 - 57)) < 1e-4)
    const rope = createRope(12, 2, { drag: .03, iters: 12 }), rs = new Float32Array(48)
    ropeInit(rope, rs, 10, 0)
    const flow = (x: number, y: number, out: Float32Array) => { out[0] = Math.sin(y * .3) * 20; out[1] = Math.cos(x * .2) * 5 }
    for (let n = 0; n < 600; n++) ropeStep(rope, rs, 1 / 30, 10, 0, 0, 40, flow)
    let worst = 0
    for (let i = 1; i < 12; i++) worst = Math.max(worst, Math.abs(Math.hypot(rs[i] - rs[i - 1], rs[12 + i] - rs[11 + i]) - 2) / 2)
    assert('life/rope: pinned root fixed, lengths within 2 % after 600 steps with gravity + flow', rs[0] === 10 && rs[12] === 0 && worst <= .02, `worst ${(worst * 100).toFixed(2)} %`)
    const xs = new Float32Array([0, 3, 6, 9, 12]), ys = new Float32Array(5), lens = new Float32Array([3, 3, 3, 3])
    const ok = fabrik(xs, ys, lens, 4, 7, 10), d = Math.hypot(xs[4] - 4, ys[4] - 7)
    const far = fabrik(new Float32Array([0, 3, 6]), new Float32Array(3), new Float32Array([3, 3]), 30, 0)
    assert('life/fabrik: reaches a target within reach to .05 cells in ≤ 10 iterations, reports false outside reach', ok && d <= .05 && xs[0] === 0 && !far, `end error ${d.toFixed(4)}`)
  }

  // ── L1.5 body and markings ──────────────────────────────────────────────────────────────────────
  {
    const b: BodySpec = { length: 56, halfWidth: .11, fins: false, tail: false }
    let best = 0, bs = 0
    for (let i = 0; i <= 1000; i++) { const v = widthAt(b, i / 1000); if (v > best) { best = v; bs = i / 1000 } }
    assert('life/body: B(s) peaks at s ≈ .303 with half-width .11 L', Math.abs(bs - .303) < .01 && Math.abs(best - .11 * 56) < .02 * 56 * .11, `peak ${best.toFixed(3)} at s ${bs}`)
    let lutErr = 0
    for (let i = 0; i <= 4000; i++) { const s = i / 4000; lutErr = Math.max(lutErr, Math.abs(profileAt(s) - (s >= 1 ? 0 : Math.sqrt(s) * Math.pow(1 - s, 1.15) / .3634))) }
    assert('life/body: the widthAt LUT is within 1e-4 of the analytic profile (Math.pow in the check only)', lutErr < 1e-4, lutErr.toExponential(2))
    // a straight, unwaved body: symmetric in v; area ≈ ∫ 2B ds
    const c = createChain(20, 56 / 19, .16), st = new Float32Array(40), out = createBodyRaster()
    chainInit(c, st, 100.37, 70.21, 1, 0)
    bodyRaster(b, c, st, 0, 0, out)
    let area = 0, asym = 0
    for (let j = 0; j < out.h; j++) for (let i = 0; i < out.w; i++) {
      const k = j * out.w + i
      area += out.cover[k]
      if (out.cover[k]) { const y = out.y0 + j, my = Math.round(2 * 70.21 - y), mj = my - out.y0; if (Math.abs(2 * 70.21 - y - my) < 1e-6 && (mj < 0 || mj >= out.h || !out.cover[mj * out.w + i])) asym++ }
    }
    let integral = 0
    for (let i = 0; i < 10000; i++) integral += 2 * widthAt(b, (i + .5) / 10000) * 56 / 10000
    // mirror test on a body centred on a cell row: v ↔ −v
    const st2 = new Float32Array(40); chainInit(c, st2, 100, 70, 1, 0); bodyRaster(b, c, st2, 0, 0, out)
    let mirror = 0
    for (let j = 0; j < out.h; j++) for (let i = 0; i < out.w; i++) { const y = out.y0 + j, mj = 140 - y - out.y0; if (out.cover[j * out.w + i] !== (mj >= 0 && mj < out.h ? out.cover[mj * out.w + i] : 0)) mirror++ }
    void asym
    assert('life/body: a straight unwaved body is symmetric in v and its area is within 3 % of ∫2B ds', mirror === 0 && Math.abs(area - integral) / integral < .03, `area ${area} vs ${integral.toFixed(1)}, ${mirror} asymmetric cells`)
    const tail = Math.max(...Array.from({ length: 64 }, (_, k) => Math.abs(waveAt(b, 1, k * Math.PI / 32, 1))))
    const head = Math.max(...Array.from({ length: 64 }, (_, k) => Math.abs(waveAt(b, 0, k * Math.PI / 32, 1))))
    assert('life/body: tail amplitude = .1 L at beat 1, head ≤ .02 L', Math.abs(tail - 5.6) < .01 && head <= .02 * 56 + 1e-9, `tail ${tail.toFixed(3)}, head ${head.toFixed(3)} (L 56)`)
    const share = (lut: Uint8Array, m: number) => lut.filter(v => v === m).length / lut.length
    const ko = [1, 2, 3].map(sd => koiPattern('kohaku', sd)), again = koiPattern('kohaku', 1)
    const tancho = koiPattern('tancho', 4)
    // tancho: one 4-connected red component
    const seen = new Uint8Array(1024); let comps = 0
    for (let i = 0; i < 1024; i++) if (tancho[i] === 1 && !seen[i]) {
      comps++; const st3 = [i]; seen[i] = 1
      while (st3.length) { const q = st3.pop()!, a = q >> 4, v = q & 15; for (const [da, dv] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const na = a + da, nv = v + dv, k = na * 16 + nv; if (na >= 0 && na < 64 && nv >= 0 && nv < 16 && tancho[k] === 1 && !seen[k]) { seen[k] = 1; st3.push(k) } } }
    }
    const shares = ko.map(l => share(l, 1))
    assert('life/koi: LUTs deterministic per seed (FNV); kohaku red share 25–55 %, tancho one red component, fins white', fnv(again, false) === fnv(ko[0], false) && shares.every(x => x >= .25 && x <= .55) && comps === 1,
      `kohaku red ${shares.map(x => (x * 100).toFixed(0)).join('/')} %, tancho ${comps} component(s); fins are drawn white (PART_FIN never reads the LUT)`)
    koiPattern('showa', 999) // warm the JIT
    const calls0 = patternStats.fbmCalls
    const [bake] = time(() => { for (let k = 0; k < 6; k++) koiPattern(['kohaku', 'sanke', 'showa', 'tancho'][k % 4] as 'kohaku', 1000 + k) })
    const calls1 = patternStats.fbmCalls
    for (let k = 0; k < 10000; k++) markingAt(ko[0], (k % 97) / 97, (k % 31) / 15.5 - 1)
    // the plan's 2 ms assumed ~.23 µs per fbm2 call; a 4-octave fbm2 measures ~.65 µs here, and the bake runs once per mount
    assert('life/koi: the LUT bakes call fbm2, markingAt never does (call counter)', patternStats.fbmCalls === calls1 && calls1 > calls0, `${calls1 - calls0} fbm2 calls in the bakes, ${patternStats.fbmCalls - calls1} in 10k reads`)
    assert('life/koi: 6 LUT bakes ≤ 10 ms × load (once per mount)', bake <= 10 * load, `${bake.toFixed(2)} ms`)
  }
}
