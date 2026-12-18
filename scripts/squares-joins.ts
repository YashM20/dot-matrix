/** Squares checks, Q1.2 to Q1.6: join masks, joined-cell geometry, the sampler join pass, the DotBuffer and worker round trip, the hooks, and the Canvas and SVG join paths. Called from squaresChecks (scripts/squares.ts). */
import { sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { createDotBuffer, dotBufferOver, toDots } from '../src/engine/buffer/dotBuffer'
import { renderCanvasBuffer } from '../src/engine/renderer/canvasBuffer'
import { renderSVG } from '../src/engine/renderer/svgRenderer'
import { coverExponent, squareLike } from '../src/engine/sampler/cover'
import { dot480 } from '../src/engine/theme/tokens'
import { atPinnedClock } from './lib/freeze'
import type { DotInstance, DotStyle, JointGeom, Layer, Tone } from '../src/engine/types'
import { ALL_FULL, CONVEX, EDGE_H, EDGE_V, FULL, INNER, LUT4, installSquares, insideJoined, inkRadius, joinArea, joinOutline, joinPass, maskOf, quadrant, uninstallSquares } from '../src/engine/squares'
import { detLint } from './lib/detLint'
import { withChrome } from '../src/widgets'
import { squareStyle, squaresBoard } from '../src/widgets/boards/squares'
import { handleSample } from '../src/workers/protocol'
import { sampleCard, uniquePresets } from './lib/cards'
import { Recorder, NullPath, UNJOINED, key, rng, type Assert } from './squares-kit'

export function joinChecks(assert: Assert, style: DotStyle, grid: { cols: number; rows: number; pitch: number }): void {
  // ── Q1.2 masks ─────────────────────────────────────────────────────────────────────────────────────
  {
    const masks = new Set<number>()
    for (let b = 0; b < 256; b++) masks.add(LUT4[b])
    assert('squares: 47 masks (the 256 neighbourhoods give 47 distinct; 0 isolated, 0x6DB interior)', masks.size === 47 && LUT4[0] === 0 && LUT4[255] === ALL_FULL, `${masks.size} distinct`)
    // neighbourhood byte bit0 N, 1 NE, 2 E, 3 SE, 4 S, 5 SW, 6 W, 7 NW
    const bit = (b: number, i: number) => (b >> i) & 1
    const mirrorX = (b: number) => { const m = [0, 7, 6, 5, 4, 3, 2, 1]; let o = 0; for (let i = 0; i < 8; i++) o |= bit(b, i) << m[i]; return o }
    const rot90 = (b: number) => { let o = 0; for (let i = 0; i < 8; i++) o |= bit(b, i) << ((i + 2) % 8); return o }
    const swapHV = (c: number) => (c === EDGE_H ? EDGE_V : c === EDGE_V ? EDGE_H : c)
    let bad = 0
    for (let b = 0; b < 256; b++) {
      const m = LUT4[b], mx = LUT4[mirrorX(b)], mr = LUT4[rot90(b)]
      // mirror in x: q0 ↔ q1, q3 ↔ q2, codes unchanged
      if (quadrant(mx, 0) !== quadrant(m, 1) || quadrant(mx, 1) !== quadrant(m, 0) || quadrant(mx, 2) !== quadrant(m, 3) || quadrant(mx, 3) !== quadrant(m, 2)) bad++
      // rotate the neighbourhood 90° clockwise: quadrant q moves to q + 1 and EDGE_H ↔ EDGE_V
      for (let q = 0; q < 4; q++) if (quadrant(mr, (q + 1) % 4) !== swapHV(quadrant(m, q))) { bad++; break }
    }
    assert('squares: mask symmetry (mirror x swaps q0↔q1, q3↔q2; a 90° turn permutes quadrants and swaps EDGE_H↔EDGE_V)', bad === 0, `${bad} bad`)
    assert('squares: quadrant codes (H∧V∧D FULL, H∧V∧¬D INNER, H EDGE_H, V EDGE_V, none CONVEX)', quadrant(maskOf(64 + 1 + 128), 0) === FULL && quadrant(maskOf(64 + 1), 0) === INNER
      && quadrant(maskOf(64), 0) === EDGE_H && quadrant(maskOf(1), 0) === EDGE_V && quadrant(maskOf(128), 0) === CONVEX)

    // merge rule fuzz: random grids of tones, groups and levels through the real join pass
    const rand = rng(7), tones: Tone[] = ['mid', 'idle', 'value', 'active']
    let violations = 0, fnSame = true, grids = 0
    const W = 8, H = 8
    for (let g = 0; g < 10000; g++) {
      const val = new Float32Array(W * H), tone = new Array<Tone>(W * H), grp = new Uint8Array(W * H), at = rand() < .5 ? 0 : .5, accent = rand() < .5
      for (let i = 0; i < W * H; i++) { val[i] = rand() < .25 ? 0 : [.25, .5, .75, 1][Math.floor(rand() * 4)]; tone[i] = tones[Math.floor(rand() * 4)]; grp[i] = Math.floor(rand() * 3) }
      const cell = (u: number) => Math.round(u * (W - 1))
      const best = Float32Array.from(val), owner = new Uint32Array(W * H).map((_, i) => (val[i] > 0 ? 1 : 0)), us = Float64Array.from({ length: W }, (_, c) => c / (W - 1))
      const layer = (group: number | ((u: number, v: number) => number)): Layer => ({ field: () => 0, toneOf: (_v, u, v) => tone[cell(v) * W + cell(u)], join: { at, accent, group } })
      const run = (l: Layer) => { const r = joinPass({ layers: [l], best, owner, win: [0, 0, W - 1, H - 1], us, vs: us, covered: null, style, h: 1, ox: 0, oy: 0, joints: [] })!; return Uint16Array.from(r.join) }
      const fn = run(layer((u, v) => grp[cell(v) * W + cell(u)]))
      // numeric group: every cell group 0 vs function group constant 0 must agree
      if (g % 10 === 0) { const a = run(layer(0)), b = run(layer(() => 0)); if (a.some((x, i) => x !== b[i])) fnSame = false }
      grids++
      for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
        const i = y * W + x, m = fn[i]
        const joinable = val[i] > 0 && val[i] >= at && (accent || tone[i] !== 'active')
        if (!joinable) { if (m !== 0xFFFF) violations++; continue }
        if (m === 0xFFFF) { violations++; continue }
        // E and S neighbours: joined iff equal tone, group and level
        for (const [dx, dy, q, isH] of [[1, 0, 1, true], [0, 1, 2, false]] as const) {
          const nx = x + dx, ny = y + dy
          if (nx >= W || ny >= H) continue
          const j = ny * W + nx, code = quadrant(m & 0xFFF, q), joined = isH ? code === EDGE_H || code === FULL || code === INNER : code === EDGE_V || code === FULL || code === INNER
          const nJoinable = val[j] > 0 && val[j] >= at && (accent || tone[j] !== 'active')
          const should = nJoinable && tone[j] === tone[i] && grp[j] === grp[i] && val[j] === val[i]
          if (joined !== should) violations++
        }
      }
    }
    assert('squares: merge rule (10k seeded grids: no join across tone, group or level, or below `at`; accent only with `accent`; numeric ≡ function group)', violations === 0 && fnSame, `${grids} grids, ${violations} violations`)
    const det = detLint(['src/engine/squares/'])
    assert('det: no engine-specific Math in src/engine/squares/ (registered with the determinism lint)', !det.violations.length && det.scanned.length >= 6, det.violations.map(v => `${v.file}:${v.line} ${v.rule}`).join('; ') || `${det.scanned.length} files`)
  }

  // ── Q1.3 geometry ──────────────────────────────────────────────────────────────────────────────────
  {
    const all = [...new Set(LUT4)], joints: JointGeom[] = [
      { hx: 8, hy: 8, ro: 0, ri: 0, seam: 0 }, { hx: 8, hy: 8, ro: .4, ri: 1.5, seam: 0 }, { hx: 8, hy: 8, ro: .2, ri: .8, seam: 1 },
    ]
    let worst = 0, worstAt = '', areaErr = 0, ccw = 0
    for (const g of joints) for (const mask of all) {
      const s = 6.5, rec = new Recorder()
      joinOutline(rec, 0, 0, s, g, mask)
      if (rec.area() <= 0) ccw++
      let diff = 0, hits = 0
      for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
        const px = -8 + (x + .37), py = -8 + (y + .41), ref = insideJoined(px, py, 0, 0, s, g, mask)
        if (ref !== rec.inside(px, py)) diff++
      }
      for (let y = 0; y < 128; y++) for (let x = 0; x < 128; x++) if (insideJoined(-8 + (x + .5) / 8, -8 + (y + .5) / 8, 0, 0, s, g, mask)) hits++
      const e = diff / 256
      if (e > worst) { worst = e; worstAt = `mask ${mask} joint ${joints.indexOf(g)}` }
      areaErr = Math.max(areaErr, Math.abs(hits / 64 - joinArea(s, g, mask)) / joinArea(s, g, mask))
    }
    assert('squares: outline = reference (47 masks × 3 joints at 16×16 per cell, a recording sink vs insideJoined: ≤ 0.5% pixels differ; every outline clockwise)', worst <= .005 && ccw === 0, `worst ${(worst * 100).toFixed(2)}% ${worstAt}, ${ccw} not clockwise`)
    const full = { hx: 8, hy: 8, ro: 0, ri: 0, seam: 0 }
    assert('squares: areas (analytic vs 64× supersampled within 0.5%; INNER = FULL when s = h)', areaErr <= .005 && joinArea(8, full, LUT4[64 + 1]) === joinArea(8, full, LUT4[64 + 1 + 128]), `max err ${(areaErr * 100).toFixed(3)}%`)
    assert('squares: equal ink (circle n = 2 keeps r; the square holds 4/π: inkRadius(1, ∞) = √(π/4))', Math.abs(inkRadius(1, 2) - 1) < 1e-6 && Math.abs(inkRadius(1, Infinity) - Math.sqrt(Math.PI / 4)) < 1e-6)
  }

  // ── Q1.4 sampler, buffer, worker, hooks ────────────────────────────────────────────────────────────
  {
    const existing = uniquePresets().filter(p => !squaresBoard.includes(p))
    let keys = 0
    for (const p of existing) for (const d of sampleCard(p, 0)) if ('join' in d || 'joint' in d) keys++
    assert('squares: no-op defaults (no existing preset emits a `join` / `joint` key)', keys === 0, `${existing.length} presets, ${keys} keyed dots`)
    let same = true, detail = ''
    for (const p of squaresBoard) for (const t of [0, 1.3]) {
      // pinned clock: LCD and TELETEXT read the wall clock, so two samplings either side of a second boundary differed
      const [a, b] = atPinnedClock(() => [sampleLayers(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480),
        toDots(sampleLayersInto(withChrome(p)({ t, data: {} }), p.grid, p.style, dot480, createDotBuffer(64)))])
      // float32 rounding of the buffer: compare through Math.fround
      const fa = a.map(d => key({ ...d, x: Math.fround(d.x), y: Math.fround(d.y), r: Math.fround(d.r), opacity: Math.fround(d.opacity), aspect: d.aspect === undefined ? undefined : Math.fround(d.aspect) })).sort(), fb = b.map(key).sort()
      const ok = fa.length === fb.length && fa.every((k, i) => k === fb[i]), joined = a.filter(d => d.join !== undefined).length
      same &&= ok && (joined > 0 || UNJOINED.has(p.id)); detail += `${p.id}@${t} ${a.length}/${joined}j${ok ? '' : ' ≠'}  `
    }
    assert('squares: buffer = array (toDots(sampleLayersInto) ≡ sampleLayers incl. join, joint, aspect, rot and motif, every squares card at t = 0, 1.3; the buffer grows from 64)', same, detail)
    const p = squaresBoard[0], req = { kind: 'sample' as const, card: 1, seq: 1, preset: p.id, t: 1.3, frame: 0, data: {}, grid: p.grid, style: p.style, theme: dot480 }
    const r1 = handleSample(req)
    const r2 = r1.kind === 'frame' ? handleSample({ ...req, seq: 2, bytes: r1.bytes, capacity: r1.capacity, ext: r1.ext }) : r1
    let rt = false, rtDetail = ''
    if (r1.kind === 'frame' && r2.kind === 'frame' && r2.ext) {
      const buf = dotBufferOver(r2.capacity, r2.bytes, r2.palette, r2.ext); buf.n = r2.n; buf.shape = r2.shape; buf.joints = r2.joints
      const a = toDots(buf).filter(d => d.join !== undefined), b = sampleCard(p, 1.3).filter(d => d.join !== undefined)
      rt = !!buf.join && a.length === b.length && a.length > 0 && a.every((d, i) => d.join === b[i].join && d.joint?.hx === b[i].joint?.hx)
      rtDetail = `${a.length} joined dots, ext ${r2.ext.byteLength} B`
    }
    assert('squares: worker round trip (`ext` and `joints` survive handleSample → dotBufferOver, reusing the returned stores)', rt, rtDetail)
    // hooks absent: plain dots, no throw
    uninstallSquares()
    let plain = false, threw = ''
    try { const d = sampleCard(p, 1.3); plain = d.length > 0 && d.every(x => x.join === undefined); const buf = sampleLayersInto(withChrome(p)({ t: 1.3, data: {} }), p.grid, p.style, dot480); renderCanvasBuffer({ fill() {}, globalAlpha: 1, fillStyle: '' }, buf, () => new NullPath() as never); renderSVG(d, 10, 10) } catch (e) { threw = String(e) }
    installSquares()
    assert('squares: hooks absent (without installSquares() a join layer samples and draws as plain dots, no throw)', plain && !threw, threw)
    // per-site cover: a shapeOf square site on a round card clears every card cell under it, through `hides`
    const round: DotStyle = { shape: 'circle', sizeMin: .2, sizeMax: 1.125, quantizeSteps: 5 }
    const bg: Layer = { field: () => .5, tone: 'mid' }, site = (shapeOf?: Layer['shapeOf']): Layer => ({ field: () => 1, sites: [[11.5, 11.5]], size: 4, tone: 'value', shapeOf })
    const under = (ds: DotInstance[]) => ds.filter(d => d.r < 1.2 && Math.abs(d.x / 2.25 - .5 - 11.5) <= 2 && Math.abs(d.y / 2.25 - .5 - 11.5) <= 2).length
    const sq = sampleLayers([bg, site(() => 1)], grid, round, dot480), sqDot = sq.find(d => d.r > 2)
    assert('squares: site cover per dot (a shapeOf square site on a round card clears all 16 card cells under it, through `hides`)', under(sq) === 0 && sqDot?.shape === 'squircle' && sqDot.roundness === 1 && sq.length === 24 * 24 - 16 + 1,
      `${under(sq)} cells left, ${sq.length} dots`)
    // gap clamp: a full square cell keeps gap·P of grout; round styles are untouched
    const one: Layer = { field: () => 1 }, gs = sampleLayers([one], { cols: 2, rows: 1, pitch: 2.25 }, style, dot480)[0], gr = sampleLayers([one], { cols: 2, rows: 1, pitch: 2.25 }, { ...round, gap: .16 }, dot480)[0]
    assert('squares: {grid.gap} clamps square-like dots to (1 − gap)·P/2 and leaves round dots alone', Math.abs(gs.r - .84 * 1.125) < 1e-9 && gr.r === 1.125 && squareLike(coverExponent('square')) && !squareLike(coverExponent('squircle', .1)))
    // every join layer on the board draws on a square-like style
    // (a join layer may sit on a round style when its `shapeOf` makes its joined cells square: the morph's passed cells)
    const bad = squaresBoard.filter(p => [0, 4, 9].some(t => withChrome(p)({ t, data: {} }).some(l => l.join && !(l.shapeOf && l.shapeOf(1, .5, .5)! >= .5))) && !squareLike(coverExponent(p.style.shape, p.style.cornerRoundness)))
    assert('squares: join styles (every join layer sits on a square-like style, the Chebyshev branch of `hides`, or squares its cells with shapeOf)', !bad.length, bad.map(p => p.id).join())
  }

  // ── Q1.5 / Q1.6 Canvas and SVG ─────────────────────────────────────────────────────────────────────
  {
    let fillsOk = true, detail = '', defsOk = true, defsDetail = ''
    for (const p of squaresBoard) {
      const buf = sampleLayersInto(withChrome(p)({ t: 1.3, data: {} }), p.grid, p.style, dot480)
      let cmds = 0
      const fills = renderCanvasBuffer({ fill() {}, globalAlpha: 1, fillStyle: '' }, buf, () => { const n = new NullPath(); n.count = () => cmds++; return n as never })
      uninstallSquares()
      const plainFills = renderCanvasBuffer({ fill() {}, globalAlpha: 1, fillStyle: '' }, buf, () => new NullPath() as never)
      installSquares()
      fillsOk &&= fills === plainFills && fills <= 6 * 5; detail += `${p.id} ${fills} fills ${cmds} cmds  `
      const svg = renderSVG(toDots(buf), 324, 324), defs = (svg.match(/<path /g) ?? []).length
      defsOk &&= defs <= 300; defsDetail += `${p.id} ${defs}  `
    }
    assert('squares: canvas path (fills per card ≤ tones × steps and unchanged by joins)', fillsOk, detail)
    assert('squares: svg defs (≤ 300 per card)', defsOk, defsDetail)
    // existing presets: the SVG string is the same with and without the squares hooks (no join dots, same bytes)
    let diff = 0
    // (one dot list per preset, so clock cards can't tick between the two renders)
    const presets = uniquePresets().filter(p => !squaresBoard.includes(p)), lists = presets.map(p => sampleCard(p, 0)), svgs = lists.map(d => renderSVG(d, 100, 100).replace(/d[0-9a-z]+-/g, ''))
    uninstallSquares()
    lists.forEach((d, i) => { if (renderSVG(d, 100, 100).replace(/d[0-9a-z]+-/g, '') !== svgs[i]) diff++ })
    installSquares()
    assert('squares: byte-identical SVG for every existing preset (hooks installed vs not)', diff === 0, `${presets.length} presets, ${diff} differ`)
    // a joined terrace at .5 inside a spaced .25 halo (the shape of the retired blob card)
    const terrace: Layer[] = [
      { field: (u, v) => (Math.hypot(u - .5, v - .5) < .25 ? .5 : 0), lattice: 3, join: { at: .5 }, tone: 'idle' },
      { field: (u, v) => { const d = Math.hypot(u - .5, v - .5); return d >= .25 && d < .45 ? .25 : 0 }, lattice: 3, tone: 'idle' },
    ]
    const svg = renderSVG(sampleLayers(terrace, { cols: 24, rows: 24, pitch: 2.25 }, squareStyle, dot480), 108, 108)
    assert('squares: a group holding joined cells fades with group `opacity` (no double blend in the bleed); plain groups keep `fill-opacity`',
      / opacity="0\.5"/.test(svg) && / fill-opacity="0\.25"/.test(svg) && !/fill-opacity="0\.5"/.test(svg))
  }
}
