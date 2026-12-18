/** Squares checks, Q3: rotation, motifs, equal ink, morphs and the field pack (L∞ Voronoi, schotter, pixel sort, glitch, truchet). Called from squaresChecks (scripts/squares.ts). */
import { latticeGrid, sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { createDotBuffer, toDots } from '../src/engine/buffer/dotBuffer'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotStyle, Field, JoinSpec, Layer } from '../src/engine/types'
import { BEAD, STITCH, STUD, drawnArea, formArea, formOutline, inkOf as formInk, insideForm, shapeExponent, snapRot } from '../src/engine/squares/form'
import { squareMorph } from '../src/engine/squares/morph'
import { blockDistance, blockVoronoi } from '../src/engine/algo/linfVoronoi'
import { schotter } from '../src/engine/algo/schotter'
import { pixelSortData } from '../src/engine/algo/pixelSort'
import { blockGlitch, glitchBlocks } from '../src/engine/algo/glitch'
import { motifAt, truchetInk, truchetTiles } from '../src/engine/algo/truchet'
import { dotKey, legacyKey } from './lib/goldenKey'
import { detLint } from './lib/detLint'
import { Recorder, flatten, key, lumaOf, rng, type Assert } from './squares-kit'

export function formChecks(assert: Assert, style: DotStyle, grid: { cols: number; rows: number; pitch: number }): void {
  // ── Q3 rotation, motifs, equal ink, morphs, the field pack ─────────────────────────────────────────
  {
    // Q3.1 rotation: any angle snaps to 0 or π/4 (radians, never a flag value); a rotated dot keys ,θ0.785
    const angles = Array.from({ length: 721 }, (_, i) => (i - 360) * Math.PI / 97)
    const snapped = new Set(angles.map(snapRot))
    const want = (a: number) => (Math.round(a / (Math.PI / 4)) & 1 ? Math.PI / 4 : 0)
    assert('squares: rot snap (any θ → 0 or π/4 in radians, by the nearest multiple of π/4; NaN → 0)', snapped.size === 2 && snapped.has(0) && snapped.has(Math.PI / 4) && angles.every(a => snapRot(a) === want(a)) && snapRot(NaN) === 0 && snapRot(Math.PI / 2) === 0 && snapRot(-3 * Math.PI / 4) === Math.PI / 4)
    const rl = (rotation?: Layer['rotation'], motif?: Layer['motif']): Layer => ({ field: () => 1, tone: 'idle', ...(rotation !== undefined ? { rotation } : {}), ...(motif ? { motif } : {}) })
    const one = (l: Layer) => sampleLayers([l], { cols: 1, rows: 1, pitch: 2.25 }, style, dot480)[0]
    const turned = one(rl(1)), flat = one(rl(0)), fn = one(rl(() => 3 * Math.PI / 4))
    assert('squares: rot key (a rotated dot keys `,θ0.785`; an unrotated one adds no suffix)', turned.rot === Math.PI / 4 && fn.rot === Math.PI / 4 && flat.rot === undefined && dotKey(turned, style).endsWith(',θ0.785') && dotKey(flat, style) === legacyKey(flat),
      dotKey(turned, style))
    // rotated and motif dots never join; motif keys ,m<name>; buffer = array for both
    const jl: Layer[] = [{ field: () => 1, join: true, rotation: Math.PI / 4, tone: 'idle' }]
    const jd = sampleLayers(jl, grid, style, dot480), md = one(rl(undefined, 'stud'))
    assert('squares: rotated and motif dots never join', jd.length === 24 * 24 && jd.every(d => d.join === undefined && d.rot === Math.PI / 4) && md.join === undefined && md.motif === 'stud' && dotKey(md, style).endsWith(',mstud'))
    const mixed: Layer[] = [
      { field: u => (u < .5 ? 1 : 0), rotation: (_, u, v) => (u + v) * 4, motif: 'bead', tone: 'idle' },
      { field: u => (u >= .5 ? .75 : 0), motif: 'stitch', shapeOf: v => v, tone: 'mid' },
      { field: () => 1, sites: [[3.5, 3.5], [9, 9], [15.25, 15.75]], size: 4, rotation: Math.PI / 4, motif: 'stud', tone: 'value' },
    ]
    const a = sampleLayers(mixed, grid, style, dot480), b = toDots(sampleLayersInto(mixed, grid, style, dot480, createDotBuffer(16)))
    const fa = a.map(d => key({ ...d, x: Math.fround(d.x), y: Math.fround(d.y), r: Math.fround(d.r), opacity: Math.fround(d.opacity) })).sort(), fb = b.map(key).sort()
    assert('squares: form buffer = array (rotation and motif survive the form channel and toDots)', fa.length === fb.length && fa.every((k, i) => k === fb[i]) && a.some(d => d.rot) && a.some(d => d.motif === 'stitch') && a.some(d => d.motif === 'stud'), `${a.length} dots`)
    // a diamond site clears the card cells under it through hides(…, π/4), and the ones under its tips
    const bg: Layer = { field: () => .5, tone: 'mid' }, site: Layer = { field: () => 1, sites: [[11.5, 11.5]], size: 4, rotation: Math.PI / 4, tone: 'value' }
    const ds = sampleLayers([bg, site], grid, style, dot480), left = (dx: number, dy: number) => ds.some(d => d.r < 1.2 && Math.abs(d.x / 2.25 - .5 - 11.5 - dx) < .01 && Math.abs(d.y / 2.25 - .5 - 11.5 - dy) < .01)
    assert('squares: rotated site cover (a π/4 site hides the card cells inside its diamond, tips included, and keeps the corners)', !left(.5, .5) && !left(2.5, .5) && !left(.5, -2.5) && left(2.5, 2.5) && ds.some(d => d.rot === Math.PI / 4),
      `${ds.length} dots`)

    // Q3.6 form outlines vs the CPU reference, and motif ink vs the analytic area
    class FormRec extends Recorder { bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) { flatten(this, ax, ay, bx, by, x, y) } }
    let worst = 0, worstAt = '', inkErr = 0, inkAt = ''
    for (const n of [Infinity, 32, 9.5, 4, 2]) for (const rot45 of [false, true]) for (const motif of [0, BEAD, STUD, STITCH]) {
      const s = 7, rec = new FormRec()
      formOutline(rec, 0, 0, s, n, rot45, motif)
      let diff = 0, hits = 0
      for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) { const px = -12 + x + .37, py = -12 + y + .41; if (insideForm(px, py, 0, 0, s, n, rot45, motif) !== rec.inside(px, py)) diff++ }
      if (diff / 576 > worst) { worst = diff / 576; worstAt = `n ${n} rot ${rot45} motif ${motif}` }
      // the analytic area at s = 12, 16 samples per px
      if (motif || n === Infinity) {
        const S = 12
        for (let y = 0; y < 576; y++) for (let x = 0; x < 576; x++) if (insideForm(-18 + (x + .5) / 16, -18 + (y + .5) / 16, 0, 0, S, n, rot45, motif)) hits++
        const e = Math.abs(hits / 256 - formArea(S, n, motif)) / formArea(S, n, motif)
        if (e > inkErr) { inkErr = e; inkAt = `n ${n} rot ${rot45} motif ${motif}` }
      }
    }
    assert('squares: form outline = reference (5 exponents × 2 rotations × 4 motifs, a recording sink vs insideForm: ≤ 1% of pixels differ)', worst <= .01, `worst ${(worst * 100).toFixed(2)}% ${worstAt}`)
    // each sub-path closes once (#416): a close right after a rect or another close is an empty contour to Chrome,
    // and doubled the fill time of sq-ammann's turned squares
    const twice: string[] = []
    for (const n of [Infinity, 32, 9.5, 4, 2]) for (const rot45 of [false, true]) for (const motif of [0, BEAD, STUD, STITCH]) {
      const rec = new FormRec()
      formOutline(rec, 0, 0, 7, n, rot45, motif)
      if (rec.cmds.some((c, i) => c[0] === 'Z' && i > 0 && (rec.cmds[i - 1][0] === 'Z' || rec.cmds[i - 1][0] === 'R'))) twice.push(`n ${n} rot ${rot45} motif ${motif}`)
    }
    assert('squares: form outline closes each sub-path once (no close after a rect or a close)', !twice.length, twice.join(', '))
    assert('squares: motif ink (bead, stud and stitch ink = the analytic area within 1%, rotated or not)', inkErr <= .01, `max err ${(inkErr * 100).toFixed(2)}% ${inkAt}`)
    // equal ink: a shapeOf dot holds the frame style's ink (drawn area × r² constant across the 9 steps)
    const ref = Math.PI
    const steps = Array.from({ length: 9 }, (_, i) => { const r = formInk(1, i, 'circle', undefined); return r * r * drawnArea(2 + 30 * (i / 8) ** 2) })
    assert('squares: equal ink (a shapeOf dot keeps the style dot\'s ink: A(n)·r² within 0.1% over the 9 roundness steps; 15 = untouched)', steps.every(x => Math.abs(x / ref - 1) < .001) && formInk(1.5, 15, 'square', undefined) === 1.5, steps.map(x => (x / ref).toFixed(4)).join(' '))

    // Q3.7 morph: ink holds across k (no join), the ends equal the dot card and the joined card
    // (round dots .8 of the half pitch; squares come out .71, equal ink, under the .1 gutter)
    const morphStyle: DotStyle = { shape: 'circle', sizeMin: .25, sizeMax: .9, gap: .1, quantizeSteps: 5, opacityMode: 'fromValue' }
    const lcd: Layer = { field: (u, v) => ((Math.round(u * 23) * 7 + Math.round(v * 23) * 3) % 5 === 0 ? 1 : .25), lattice: 2, toneOf: x => (x > .5 ? 'idle' : 'faint') }
    const g48 = { cols: 48, rows: 48, pitch: 2.25 }, rows = latticeGrid(g48, 2).rows
    const inkAtK = (k: number) => { let s = 0; for (const d of sampleLayers(squareMorph([lcd], k, { width: .3, rows }), g48, morphStyle, dot480)) s += formArea(d.r, shapeExponent(d.shape, d.roundness), 0) * d.opacity * lumaOf(d.color); return s }
    const ink0 = inkAtK(0), inks = Array.from({ length: 11 }, (_, i) => inkAtK(i / 10) / ink0)
    assert('squares: morph ink (card ink within ±3% across k ∈ [0, 1], dots → squares, before the join)', inks.every(x => Math.abs(x - 1) <= .03), inks.map(x => x.toFixed(3)).join(' '))
    const J: JoinSpec = { at: .5, outer: 0 }, ks = (ls: Layer[]) => sampleLayers(ls, g48, morphStyle, dot480).map(key).sort().join()
    const end0 = ks(squareMorph([lcd], 0, { width: .3, join: J, rows })) === ks([lcd])
    const end1 = ks(squareMorph([lcd], 1, { width: .3, join: J, rows })) === ks([{ ...lcd, shapeOf: () => 1, join: J }])
    assert('squares: morph ends (k = 0 samples as the dot layers; k = 1 as the same layers squared and joined)', end0 && end1, `k=0 ${end0}, k=1 ${end1}`)

    // Q3.2 linf edges: the bisector normal (gradient of d1 − d2) is axis-aligned or diagonal (L∞ and L1)
    let off = 0, total = 0
    for (const metric of ['linf', 'l1'] as const) {
      const vo = blockVoronoi({ seed: 3, n: 9, metric, w: 64, h: 48, t: 2.3, drift: 2 }), S = vo.seeds
      const dist = (x: number, y: number, i: number) => blockDistance(x - S[2 * i], y - S[2 * i + 1], metric)
      const rand = rng(17)
      for (let k = 0; k < 400; k++) {
        const x = 1 + rand() * 62, y = 1 + rand() * 46, ord = Array.from({ length: 9 }, (_, i) => i).sort((p, q) => dist(x, y, p) - dist(x, y, q) || p - q), i = ord[0], j = ord[1]
        // bisect towards seed j onto the i | j boundary
        let ax = x, ay = y, bx = S[2 * j], by = S[2 * j + 1]
        for (let it = 0; it < 50; it++) { const mx = (ax + bx) / 2, my = (ay + by) / 2; if (dist(mx, my, i) <= dist(mx, my, j)) { ax = mx; ay = my } else { bx = mx; by = my } }
        const h = 1e-4, f = (px: number, py: number) => dist(px, py, i) - dist(px, py, j), gx = f(ax + h, ay) - f(ax - h, ay), gy = f(ax, ay + h) - f(ax, ay - h)
        if (Math.abs(gx) < 1e-9 && Math.abs(gy) < 1e-9) continue
        total++
        if (!(Math.abs(gx) < 1e-6 || Math.abs(gy) < 1e-6 || Math.abs(Math.abs(gx) - Math.abs(gy)) < 1e-6)) off++
      }
    }
    assert('squares: linf edges (L∞ and L1 Voronoi: every edge runs along an axis or at 45°; ≤ 2% of probes sit on a vertex)', total > 600 && off / total <= .02, `${off}/${total} off-angle`)
    const v1 = blockVoronoi({ seed: 5, n: 14, w: 48, h: 40, t: 3.1, drift: 3 }), v2 = blockVoronoi({ seed: 5, n: 14, w: 48, h: 40, t: 3.1, drift: 3 })
    assert('squares: block voronoi determinism (same seed and t: bit-equal regions)', v1.id.every((x, i) => x === v2.id[i]) && v1.area.reduce((s, x) => s + x, 0) === 48 * 40)

    // Q3.3 schotter: determinism, and disorder grows by row (offsets ≤ d / 2 on quarter cells, turns only when d > 0)
    const s1 = schotter({ seed: 7, k: .8 }), s2 = schotter({ seed: 7, k: .8 }), s3 = schotter({ seed: 7, k: .4 })
    const sameS = s1.length === 264 && s1.every((q, i) => q.x === s2[i].x && q.y === s2[i].y && q.rot === s2[i].rot)
    let mono = true, quarter = true
    for (let r = 1; r < 22; r++) mono &&= s1[r * 12].d >= s1[(r - 1) * 12].d
    for (const q of s1) {
      const dx = q.x - q.col - .5, dy = q.y - q.row - .5
      quarter &&= Math.abs(dx * 4 - Math.round(dx * 4)) < 1e-9 && Math.abs(dy * 4 - Math.round(dy * 4)) < 1e-9 && Math.abs(dx) <= q.d / 2 + .125 && Math.abs(dy) <= q.d / 2 + .125 && (q.d > 0 || (q.rot === 0 && dx === 0 && dy === 0))
    }
    const turns = (s: typeof s1) => s.filter(q => q.rot).length
    assert('squares: schotter determinism and order (bit-equal; disorder monotone by row; offsets on quarter cells within d / 2; more k, more turns)', sameS && mono && quarter && turns(s1) >= turns(s3) && s1.slice(0, 12).every(q => q.rot === 0), `${turns(s1)} turned at k .8, ${turns(s3)} at .4`)

    // Q3.4 pixel sort: runs sorted, values kept as a multiset, ties in index order
    const rand = rng(29), W = 40, H = 12, data = Float32Array.from({ length: W * H }, () => Math.round(rand() * 8) / 8), src = Float32Array.from(data)
    const runs = pixelSortData(data, W, H, { lo: .25, hi: .75 })
    let sortedOk = true
    for (const r of runs) for (let i = 1; i < r.length; i++) sortedOk &&= data[r.line * W + r.start + i - 1] <= data[r.line * W + r.start + i]
    const multiset = [...src].sort().join() === [...data].sort().join(), outside = [...src].every((v, i) => (v >= .25 && v <= .75) || data[i] === v)
    // stability: sort by a key that only sees the integer part, so ties must keep the fractional order they came in
    const tie = Float64Array.from([.31, .52, .33, .54, .35]), tied = Float64Array.from(tie)
    pixelSortData(tied, 5, 1, { lo: 0, hi: 1, key: v => (v > .5 ? 1 : 0) })
    assert('squares: sort stable (runs sorted, the multiset of values kept, cells outside every run untouched, equal keys keep their order)', sortedOk && multiset && outside && runs.length > 10 && [...tied].join() === '0.31,0.33,0.35,0.52,0.54', `${runs.length} runs`)
    const gl1 = glitchBlocks({ seed: 5, step: 3, blocks: 6, maxShift: 9, cols: 68, rows: 67 }), gl2 = glitchBlocks({ seed: 5, step: 3, blocks: 6, maxShift: 9, cols: 68, rows: 67 })
    const f0: Field = (u, v) => u * v
    assert('squares: block glitch (deterministic per step; step < 0 is the identity; shifts are whole cells)', JSON.stringify(gl1) === JSON.stringify(gl2) && blockGlitch(f0, { seed: 5, step: -1, blocks: 6, maxShift: 9, cols: 68, rows: 67 }) === f0 && gl1.every(b => Number.isInteger(b.shift) && b.shift !== 0))

    // Q3.5 truchet: the inversion flips per level (a tile's ink is its motif XOR odd level), placement is breadth first
    const ts = truchetTiles({ seed: 6, cols: 3, rows: 2, size: 24, split: [.85, .5] })
    let parity = 0, bfs = true
    for (let i = 1; i < ts.length; i++) bfs &&= ts[i].level >= ts[i - 1].level
    for (const t of ts) {
      if (t.child >= 0) continue
      const px = t.x + t.size * .5 + .25, py = t.y + t.size * .25 + .25, on = truchetInk(ts, 3, 2, px, py)
      if ((on === 1) !== (motifAt(t.kind, (px - t.x) / t.size, (py - t.y) / t.size) !== ((t.level & 1) === 1))) parity++
    }
    assert('squares: truchet levels (ink = motif XOR odd level on every leaf; tiles placed level by level; three levels present)', parity === 0 && bfs && new Set(ts.map(t => t.level)).size === 3, `${ts.length} tiles, ${parity} parity errors`)
    const det = detLint(['src/engine/algo/linfVoronoi', 'src/engine/algo/schotter', 'src/engine/algo/pixelSort', 'src/engine/algo/glitch', 'src/engine/algo/truchet', 'src/engine/squares/form', 'src/engine/squares/morph'])
    assert('det: no engine-specific Math in the Q3 field pack, form and morph (registered with the determinism lint)', !det.violations.length && det.scanned.length >= 7, det.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') || `${det.scanned.length} files`)
  }
}
