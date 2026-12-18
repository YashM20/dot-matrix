/** F0.2 and F0.3 of the noise checks (scripts/noise.ts): gradient noise and fBm, then Voronoi and curl. */
import { hash01 } from '../src/engine/math'
import { curl2, fbm2, ihash, noise2, noise3, noise3Grad, octaveSeed, ridge2, turb2, valueNoise2, voronoi2, voronoiBorder2, type Metric, type VoronoiOut } from '../src/engine/noise'
import { lcg, type Assert } from './noise-kit'

/** Brute-force Worley over the 7×7 cells around p, with voronoi.ts's own point and distance formulas: [f1, f2]. */
function bruteVoronoi(x: number, y: number, seed: number, metric: Metric): [number, number] {
  const cx = Math.floor(x), cy = Math.floor(y), ds: number[] = []
  for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) {
    const h = ihash(cx + i, cy + j, seed), dx = cx + i + (h & 0xffff) / 65536 - x, dy = cy + j + (h >>> 16) / 65536 - y, ax = Math.abs(dx), ay = Math.abs(dy)
    ds.push(metric === 'l2' ? dx * dx + dy * dy : metric === 'l1' ? ax + ay : Math.max(ax, ay))
  }
  ds.sort((a, b) => a - b)
  return metric === 'l2' ? [Math.sqrt(ds[0]), Math.sqrt(ds[1])] : [ds[0], ds[1]]
}
/** Feature points of the 9×9 cells around p (for the bisector check). */
const pointsAround = (x: number, y: number, seed: number) => {
  const cx = Math.floor(x), cy = Math.floor(y), ps: [number, number][] = []
  for (let j = -4; j <= 4; j++) for (let i = -4; i <= 4; i++) { const h = ihash(cx + i, cy + j, seed); ps.push([cx + i + (h & 0xffff) / 65536, cy + j + (h >>> 16) / 65536]) }
  return ps
}

/** Frozen copy of cinema.ts's former private `vnoise` (F0.3 migrates the board to `valueNoise2`). */
const cinemaVnoise = (x: number, y: number, s: number) => {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy)
  const a = hash01(xi, yi, s), b = hash01(xi + 1, yi, s), c = hash01(xi, yi + 1, s), d = hash01(xi + 1, yi + 1, s)
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

export function gradientChecks(assert: Assert): void {
  // ── F0.2 gradient noise and fBm ──────────────────────────────────────────────────────────────────
  {
    const r = lcg(21)
    let m2 = 0, m3 = 0, in2 = true, in3 = true, sum = 0
    for (let i = 0; i < 1e6; i++) {
      const x = r() * 256 - 128, y = r() * 256 - 128, z = r() * 64, a = noise2(x, y, 3), b = noise3(x, y, z, 3)
      sum += a
      if (!(a >= -1 && a <= 1)) in2 = false
      if (!(b >= -1 && b <= 1)) in3 = false
      if (Math.abs(a) > m2) m2 = Math.abs(a)
      if (Math.abs(b) > m3) m3 = Math.abs(b)
    }
    assert('noise: noise2/noise3 ∈ [−1,1], max |n| ≥ .9 over 1e6', in2 && in3 && m2 >= .9 && m3 >= .9, `max |noise2| ${m2.toFixed(4)}, max |noise3| ${m3.toFixed(4)}`)
    let fIn = true, tIn = true, rIn = true
    for (let i = 0; i < 2e5; i++) {
      const x = r() * 64 - 32, y = r() * 64 - 32, o = 1 + (i & 7), f = fbm2(x, y, o, i & 15), t = turb2(x, y, o, 2), g = ridge2(x, y, o, 3)
      if (!(f >= -1 && f <= 1)) fIn = false
      if (!(t >= 0 && t <= 1)) tIn = false
      if (!(g >= 0 && g <= 1)) rIn = false
    }
    const mean = sum / 1e6
    assert('noise: fbm2 ∈ [−1,1], turb2/ridge2 ∈ [0,1], |mean(noise2)| < .02', fIn && tIn && rIn && Math.abs(mean) < .02, `mean(noise2) ${mean.toExponential(2)} over 1e6; fbm/turb/ridge over 2e5 × 1–8 octaves`)
  }
  {
    const r = lcg(22), eps = 1e-4
    let worst = 0
    for (let i = 0; i < 1e5; i++) {
      // a pair ε apart that straddles an integer line (x for even i, y for odd i)
      const k = Math.floor(r() * 200) - 100, off = r() * eps, other = r() * 200 - 100, s = i & 7
      const d = i & 1 ? Math.abs(noise2(other, k - off + eps, s) - noise2(other, k - off, s)) : Math.abs(noise2(k - off + eps, other, s) - noise2(k - off, other, s))
      if (d > worst) worst = d
    }
    assert('noise: Lipschitz across lattice lines (|Δn| ≤ 4·ε at ε = 1e-4, 1e5 pairs straddling integers)', worst <= 4 * eps, `max |Δn| ${worst.toExponential(2)} (= ${(worst / eps).toFixed(2)}·ε)`)
  }
  {
    const r = lcg(23), N = 1e5
    let sa = 0, sb = 0, saa = 0, sbb = 0, sab = 0
    for (let i = 0; i < N; i++) { const x = r() * 500, y = r() * 500, a = noise2(x, y, 1), b = noise2(x, y, 2); sa += a; sb += b; saa += a * a; sbb += b * b; sab += a * b }
    const rho = (sab / N - (sa / N) * (sb / N)) / Math.sqrt((saa / N - (sa / N) ** 2) * (sbb / N - (sb / N) ** 2))
    const seeds = [0, 1, 7, -5, 123456].every(seed => new Set(Array.from({ length: 8 }, (_, o) => octaveSeed(seed, o))).size === 8)
    assert('noise: seeds decorrelated (|ρ(seed 1, seed 2)| < .05) and octave seeds distinct', Math.abs(rho) < .05 && seeds && octaveSeed(42, 0) === 42, `ρ = ${rho.toFixed(4)}`)
  }
  {
    const r = lcg(24), h = 1e-4, c = Math.SQRT1_2
    let v0 = 0, v45 = 0, v90 = 0
    for (let i = 0; i < 1e5; i++) {
      const x = r() * 200 - 100, y = r() * 200 - 100
      const d0 = (fbm2(x + h, y) - fbm2(x - h, y)) / (2 * h), d45 = (fbm2(x + h * c, y + h * c) - fbm2(x - h * c, y - h * c)) / (2 * h), d90 = (fbm2(x, y + h) - fbm2(x, y - h)) / (2 * h)
      v0 += d0 * d0; v45 += d45 * d45; v90 += d90 * d90
    }
    const q = v0 / v45, q90 = v90 / v45
    assert('noise: fbm2 isotropic (derivative variance along 0° vs 45° within ±15%)', q > .85 && q < 1.15 && q90 > .85 && q90 < 1.15, `var 0°/45° = ${q.toFixed(3)}, 90°/45° = ${q90.toFixed(3)}`)
  }
  {
    const r = lcg(25), h = 1e-5, out = new Float64Array(3)
    let err = 0, same = true
    for (let i = 0; i < 1e5; i++) {
      const x = r() * 100 - 50, y = r() * 100 - 50, z = r() * 20, s = i & 15
      noise3Grad(x, y, z, s, out)
      if (out[0] !== noise3(x, y, z, s)) same = false
      const dx = (noise3(x + h, y, z, s) - noise3(x - h, y, z, s)) / (2 * h), dy = (noise3(x, y + h, z, s) - noise3(x, y - h, z, s)) / (2 * h)
      err = Math.max(err, Math.abs(dx - out[1]), Math.abs(dy - out[2]))
    }
    assert('noise: noise3Grad matches central differences (h = 1e-5) to 1e-6', err <= 1e-6 && same, `max |Δ| ${err.toExponential(2)} over 1e5 points; n === noise3`)
  }
  {
    const r = lcg(26)
    let bad = 0
    for (let i = 0; i < 1e5; i++) { const x = r() * 300 - 50, y = r() * 300 - 50, s = Math.floor(r() * 64); if (!Object.is(valueNoise2(x, y, s), cinemaVnoise(x, y, s))) bad++ }
    assert('noise: valueNoise2 ≡ cinema vnoise on 1e5 samples (===)', bad === 0, `${bad} differ`)
  }
}

export function voronoiCurlChecks(assert: Assert): void {
  // ── F0.3 Voronoi and curl ────────────────────────────────────────────────────────────────────────
  {
    const r = lcg(31), metrics: Metric[] = ['l2', 'l1', 'linf'], f1Bad = [0, 0, 0], f2Bad = [0, 0, 0]
    for (let i = 0; i < 1e5; i++) {
      const x = r() * 400 - 200, y = r() * 400 - 200, s = i & 31
      metrics.forEach((m, k) => {
        const o = voronoi2(x, y, s, m), [b1, b2] = bruteVoronoi(x, y, s, m)
        if (o.f1 !== b1) f1Bad[k]++
        if (o.f2 !== b2) f2Bad[k]++
      })
    }
    assert('noise: voronoi2 F1 exact vs 7×7 brute force, all 3 metrics, 1e5 samples (===)', f1Bad.every(n => n === 0), `mismatches l2/l1/linf ${f1Bad.join('/')}`)
    const l1Rate = f2Bad[1] / 1e5
    assert('noise: F2 exact for l2/linf; l1 F2 mismatch rate ≤ 1e-4 (reported)', f2Bad[0] === 0 && f2Bad[2] === 0 && l1Rate <= 1e-4, `F2 mismatches l2 ${f2Bad[0]}, linf ${f2Bad[2]}, l1 ${f2Bad[1]} (rate ${l1Rate.toExponential(1)})`)
  }
  {
    const r = lcg(32), mine: VoronoiOut = { f1: 0, f2: 0, id: 0, x: 0, y: 0 }
    let ordered = true, stable = true, reused = true
    const ids = new Set<number>()
    for (let i = 0; i < 2e4; i++) {
      const x = r() * 100 - 50, y = r() * 100 - 50, s = i & 7, m: Metric = (['l2', 'l1', 'linf'] as const)[i % 3]
      const o = voronoi2(x, y, s, m)
      if (!(o.f1 <= o.f2)) ordered = false
      const { id, x: px, y: py } = o
      ids.add(id)
      // a query nudged towards the feature point stays in its cell: same id and point
      const q = voronoi2(x + (px - x) * .5, y + (py - y) * .5, s, m, mine)
      if (q.id !== id || q.x !== px || q.y !== py) stable = false
      if (q !== mine || voronoi2(x, y, s, m) !== o) reused = false
    }
    assert('noise: f1 ≤ f2, id stable per cell, out object reused (no new object per call)', ordered && stable && reused && ids.size > 1e4, `${ids.size} distinct ids over 2e4 queries`)
  }
  {
    const r = lcg(33)
    let neg = 0, bisect = 0, bisectMax = 0, below = 0
    for (let i = 0; i < 2e4; i++) {
      const x = r() * 200 - 100, y = r() * 200 - 100, s = i & 15, d = voronoiBorder2(x, y, s), o = voronoi2(x, y, s, 'l2')
      if (!(d >= 0)) neg++
      if (d < (o.f2 - o.f1) / 2 - 1e-12) below++
      // the midpoint of the two nearest points lies on their bisector; when no third point is nearer there it is on the border
      const ps = pointsAround(x, y, s).map(([px, py]) => [px, py, (px - x) ** 2 + (py - y) ** 2] as const).sort((a, b) => a[2] - b[2])
      const mx = (ps[0][0] + ps[1][0]) / 2, my = (ps[0][1] + ps[1][1]) / 2, half = Math.hypot(ps[0][0] - mx, ps[0][1] - my)
      if (pointsAround(mx, my, s).every(([px, py]) => Math.hypot(px - mx, py - my) >= half - 1e-9)) { bisect++; bisectMax = Math.max(bisectMax, voronoiBorder2(mx, my, s)) }
    }
    assert('noise: voronoiBorder2 ≥ 0, ≈ 0 on bisectors (±1e-9), ≥ (f2 − f1)/2 (lower bound)', !neg && !below && bisect > 1e4 && bisectMax <= 1e-9,
      `${neg} negative, ${below} under the bound; ${bisect} border midpoints, max ${bisectMax.toExponential(1)}`)
  }
  {
    const r = lcg(34), h = 1e-5, out: [number, number] = [0, 0]
    // ψ exactly as curl2 documents it: Σ gainᵒ·noise3(x·2ᵒ, y·2ᵒ, t·speed, seedᵒ), 2 octaves, speed .25, gain .5
    const psi = (x: number, y: number, t: number, s: number) => noise3(x, y, t * .25, octaveSeed(s, 0)) + .5 * noise3(x * 2, y * 2, t * .25, octaveSeed(s, 1))
    let err = 0, vmax = 0
    for (let i = 0; i < 2e4; i++) {
      const x = r() * 60 - 30, y = r() * 60 - 30, t = r() * 10, s = i & 7
      curl2(x, y, t, s, out)
      const vx = (psi(x, y + h, t, s) - psi(x, y - h, t, s)) / (2 * h), vy = -(psi(x + h, y, t, s) - psi(x - h, y, t, s)) / (2 * h)
      err = Math.max(err, Math.abs(vx - out[0]), Math.abs(vy - out[1])); vmax = Math.max(vmax, Math.abs(out[0]), Math.abs(out[1]))
    }
    assert('noise: curl2 = (∂ψ/∂y, −∂ψ/∂x) of ψ by central differences (≤ 1e-5·max|v|)', err <= 1e-5 * vmax, `max |Δ| ${err.toExponential(2)}, max |v| ${vmax.toFixed(3)}`)
    let div = 0, vm = 0
    const a: [number, number] = [0, 0], b: [number, number] = [0, 0], dh = 1e-4
    for (let j = 0; j < 64; j++) for (let i = 0; i < 64; i++) {
      const x = 3.1 + i / 16, y = -2.7 + j / 16, t = 1.7
      curl2(x + dh, y, t, 5, a); curl2(x - dh, y, t, 5, b)
      const dvx = (a[0] - b[0]) / (2 * dh)
      vm = Math.max(vm, Math.abs(a[0]), Math.abs(a[1]))
      curl2(x, y + dh, t, 5, a); curl2(x, y - dh, t, 5, b)
      div = Math.max(div, Math.abs(dvx + (a[1] - b[1]) / (2 * dh)))
    }
    assert('noise: curl2 divergence ≤ 1e-4·max|v| (FD over a 64² patch)', div <= 1e-4 * vm, `max |div| ${div.toExponential(2)}, max |v| ${vm.toFixed(3)}`)
  }
}
