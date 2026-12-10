/**
 * Checks for the squares track, phase Q1 (docs/living-matter/Q-squares.md §2.7): join masks, joined-cell geometry,
 * the sampler's join pass and its hook points, the DotBuffer channels and worker round trip, the Canvas and SVG
 * join paths, and the Squares board (Tetris sim, quads, blob accent, ink, frame budget).
 * Called from verify.ts (`squaresChecks(assert)`); also runnable alone: `npx tsx scripts/squares.ts`.
 * Pixel parity across SVG / Canvas / WebGL lives in the browser probe `scripts/squares-browser.ts`.
 * Timings are printed; budgets scale by a measured load factor so a busy box doesn't fail them.
 */
import { latticeGrid, sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { gpuValues, layerPass } from '../src/engine/renderer/webgl/passes'
import { sextantBits, sextantChar, teletextLayers, type TtCell } from '../src/engine/squares/teletext'
import { createDotBuffer, dotBufferOver, toDots } from '../src/engine/buffer/dotBuffer'
import { renderCanvasBuffer } from '../src/engine/renderer/canvasBuffer'
import { renderSVG } from '../src/engine/renderer/svgRenderer'
import { coverExponent, squareLike } from '../src/engine/sampler/cover'
import { dot480 } from '../src/engine/theme/tokens'
import { atPinnedClock } from './lib/freeze'
import type { DotInstance, DotStyle, Field, JoinSpec, JointGeom, Layer, Tone } from '../src/engine/types'
import {
  ALL_FULL, CONVEX, EDGE_H, EDGE_V, FULL, INNER, LUT4, installSquares, insideJoined, insideRect, inkRadius, joinArea, joinOutline,
  joinPass, maskOf, quadrant, rectOutline, uninstallSquares, type OutlineSink,
} from '../src/engine/squares'
import { tetris, GARBAGE, EMPTY, ROTATIONS } from '../src/engine/squares/tetris'
import { BEAD, STITCH, STUD, drawnArea, formArea, formOutline, inkOf as formInk, insideForm, shapeExponent, snapRot } from '../src/engine/squares/form'
import { squareMorph } from '../src/engine/squares/morph'
import { blockDistance, blockVoronoi } from '../src/engine/algo/linfVoronoi'
import { schotter } from '../src/engine/algo/schotter'
import { pixelSortData } from '../src/engine/algo/pixelSort'
import { blockGlitch, glitchBlocks } from '../src/engine/algo/glitch'
import { motifAt, truchetInk, truchetTiles } from '../src/engine/algo/truchet'
import { dotKey, legacyKey } from './lib/goldenKey'
import { detLint } from './lib/detLint'
import { boards, widgetById, withChrome, type WidgetPreset } from '../src/widgets'
import { squareStyle, squaresBoard, squaresSources as Q } from '../src/widgets/boards/squares'
import { hatFloor } from '../src/widgets/boards/squaresHat'
import { packSources as QP } from '../src/widgets/boards/squaresPack'
import { describe } from '../src/engine/describe'
import { handleSample } from '../src/workers/protocol'
import { renderCardFull, sampleCard, uniquePresets } from './lib/cards'
import { freezeWallClock } from './lib/freeze'
import { fmtLoaded, medianLoaded, onceLoaded } from './lib/load'

type Assert = (name: string, cond: boolean, detail?: string) => void
const median = (xs: number[]) => { const s = [...xs].sort((a, b) => a - b); return s[s.length >> 1] }
const time = <T>(f: () => T): [number, T] => { const a = performance.now(), r = f(); return [performance.now() - a, r] }
function loadFactor(): number {
  const run = () => { let s = 0; for (let i = 0; i < 1e7; i++) s += (i & 7) * .5; return s }
  run()
  return Math.max(1, median([0, 1, 2].map(() => time(run)[0])) / 12)
}
/** Deterministic PRNG for the fuzzers (mulberry32). */
const rng = (seed: number) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
const key = (d: DotInstance) => `${d.x},${d.y},${d.r},${d.opacity},${d.color},${d.shape},${d.roundness},${d.join},${d.joint ? JSON.stringify(d.joint) : ''},${d.aspect},${d.rot},${d.motif}`
const lumaOf = (c: string) => { const m = /^#([0-9a-f]{6})$/i.exec(c); if (!m) return .5; const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255); return .2126 * v[0] + .7152 * v[1] + .0722 * v[2] }
/** Ink of a card: mean luma above the card surface over the snap raster (px 1, dot480; joined cells through `insideJoined`). */
function inkOf(p: WidgetPreset, t = 0): number {
  const { raster } = renderCardFull(p, { px: 1, t }), d = raster.data, surf = lumaOf(dot480.surface)
  let s = 0
  for (let i = 0; i < d.length; i += 3) s += Math.max(0, (.2126 * d[i] + .7152 * d[i + 1] + .0722 * d[i + 2]) / 255 - surf)
  return s / (d.length / 3)
}
/** Records the outline commands (and rasterizes them with a nonzero even-odd-free scanline test). */
class Recorder implements OutlineSink {
  cmds: (['M' | 'L', number, number] | ['A', number, number, number, number, number, boolean] | ['R', number, number, number, number] | ['Z'])[] = []
  moveTo(x: number, y: number) { this.cmds.push(['M', x, y]) }
  lineTo(x: number, y: number) { this.cmds.push(['L', x, y]) }
  arc(cx: number, cy: number, r: number, a0: number, a1: number, ccw: boolean) { this.cmds.push(['A', cx, cy, r, a0, a1, ccw]) }
  rect(x: number, y: number, w: number, h: number) { this.cmds.push(['R', x, y, w, h]) }
  closePath() { this.cmds.push(['Z']) }
  /** The outline as polygons (arcs flattened to 32 segments). */
  polys(): [number, number][][] {
    const out: [number, number][][] = []
    let cur: [number, number][] = []
    for (const c of this.cmds) {
      if (c[0] === 'M') { if (cur.length) out.push(cur); cur = [[c[1], c[2]]] }
      else if (c[0] === 'L') cur.push([c[1], c[2]])
      else if (c[0] === 'A') { const [, cx, cy, r, a0, a1] = c; for (let i = 1; i <= 32; i++) { const a = a0 + (a1 - a0) * i / 32; cur.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]) } }
      else if (c[0] === 'R') { if (cur.length) out.push(cur); out.push([[c[1], c[2]], [c[1] + c[3], c[2]], [c[1] + c[3], c[2] + c[4]], [c[1], c[2] + c[4]]]); cur = [] }
    }
    if (cur.length) out.push(cur)
    return out
  }
  /** Signed area (shoelace, y down: clockwise on screen > 0). */
  area(): number { let a = 0; for (const p of this.polys()) for (let i = 0; i < p.length; i++) { const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]; a += x0 * y1 - x1 * y0 } return a / 2 }
  inside(x: number, y: number): boolean {
    let wind = 0
    for (const p of this.polys()) for (let i = 0; i < p.length; i++) {
      const [x0, y0] = p[i], [x1, y1] = p[(i + 1) % p.length]
      if (y0 <= y ? y1 > y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) > 0 : y1 <= y && (x1 - x0) * (y - y0) - (x - x0) * (y1 - y0) < 0) wind += y0 <= y ? 1 : -1
    }
    return wind !== 0
  }
}

/** Cards with no join layer at all (spaced squares, rotated sites, motifs). */
const UNJOINED = new Set(['sq-gameboy', 'sq-schotter', 'sq-stitch'])
export function squaresChecks(assert: Assert): void {
  installSquares()
  const load = loadFactor()
  console.log(`  squares: load factor ${load.toFixed(2)} (timing budgets scale by it)`)
  const style: DotStyle = squareStyle, grid = { cols: 24, rows: 24, pitch: 2.25 }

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

  // ── Q2 rect cells, teletext, line screens ──────────────────────────────────────────────────────────
  {
    const P = 2.25, G = { cols: 40, rows: 40, pitch: P }
    // rect cover: a lit [kx, ky] cell clears exactly the card cells whose centre lies inside it, per axis (fractional factors too)
    let coverBad = 0, coverN = 0
    for (const kx of [1.5, 1.8, 2, 3]) for (const ky of [1.5, 1.8, 2, 3]) for (const [ox, oy] of [[0, 0], [1, 2], [.5, 1.5]] as const) {
      const sub = latticeGrid(G, [kx, ky], [ox, oy]), c = 3, r = 4
      const one: Field = (u, v) => (Math.round(u * (sub.cols - 1)) === c && Math.round(v * (sub.rows - 1)) === r ? 1 : 0)
      const ds = sampleLayers([{ field: () => .5, tone: 'mid' }, { field: one, lattice: [kx, ky], origin: [ox, oy], tone: 'value' }], G, style, dot480)
      const inside = (a: number, k: number, o: number, i: number) => a + .5 >= o + i * k && a + .5 < o + (i + 1) * k
      let want = 0
      for (let y = 0; y < G.rows; y++) for (let x = 0; x < G.cols; x++) if (inside(x, kx, ox, c) && inside(y, ky, oy, r)) want++
      const got = G.cols * G.rows - (ds.length - 1)
      coverN++; if (got !== want) coverBad++
    }
    const six = sampleLayers([{ field: () => .5 }, { field: (u, v) => (u === 0 && v === 0 ? 1 : 0), lattice: [2, 3] }], G, style, dot480)
    assert('squares: rect cover (a [2, 3] cell clears exactly the 6 card cells under it; fuzz over kx, ky ∈ {1.5, 1.8, 2, 3} and origins: the centre-inside rule per axis)',
      coverBad === 0 && six.length === G.cols * G.rows - 6 + 1, `${coverBad}/${coverN} off, [2, 3] cleared ${G.cols * G.rows - six.length + 1}`)

    // rect geometry: half sides from kx and ky (each clamped to its gutter); a bar / line keeps one side full and is solid
    const at = (l: Partial<Layer>, v = 1) => sampleLayers([{ field: (u, w) => (u === 0 && w === 0 ? v : 0), ...l }], { cols: 12, rows: 12, pitch: P }, style, dot480)[0]
    const full = (k: number) => (1 - style.gap!) * k * P / 2, ramp = (v: number) => style.sizeMin + (style.sizeMax - style.sizeMin) * v
    const both = at({ lattice: [2, 3] }), ly = at({ lattice: [1, 3], sizeAxis: 'y' }, .5), lx = at({ lattice: [3, 1], sizeAxis: 'x' }, .5), sq = at({ lattice: 2 })
    const close = (a: number, b: number) => Math.abs(a - b) < 1e-9
    assert('squares: rect aspect (r = rx, aspect = ry / rx; both sides gap-clamped; sizeAxis y: rx full, x: ry full, solid; square lattices carry no aspect)',
      close(both.r, full(2)) && close(both.r * both.aspect!, full(3)) && close(ly.r, full(1)) && close(ly.r * ly.aspect!, ramp(.5) * 3) && ly.opacity === 1
      && close(lx.r, ramp(.5) * 3) && close(lx.r * lx.aspect!, full(1)) && lx.opacity === 1 && sq.aspect === undefined,
      `[2,3] ${both.r.toFixed(3)}×${(both.r * both.aspect!).toFixed(3)}, y ${ly.r.toFixed(3)}×${(ly.r * ly.aspect!).toFixed(3)} α${ly.opacity}, x ${lx.r.toFixed(3)}×${(lx.r * lx.aspect!).toFixed(3)}`)

    // GPU passes refuse rect layers (CPU instances, like sites, join and shapeOf)
    const gf = gpuValues(() => 1), grid = { cols: 24, rows: 24, pitch: P }, plain: DotStyle = { ...style, gap: undefined }
    assert('squares: GPU passes refuse rect cells (lattice [kx, ky], sizeAxis) as they refuse join / shapeOf / gap',
      layerPass({ field: gf, lattice: 2 }, grid, plain, P) !== null && layerPass({ field: gf, lattice: [2, 3] }, grid, plain, P) === null && layerPass({ field: gf, lattice: 2, sizeAxis: 'y' }, grid, plain, P) === null
      && layerPass({ field: gf, lattice: 2, join: true }, grid, plain, P) === null)

    // line joins: a 'y' line fuses along x across levels, never along y; an 'x' bar the other way
    const lvl = (u: number, v: number) => [.25, .5, .75, 1][(Math.round(u * 11) + Math.round(v * 7)) % 4]
    const lines = sampleLayers([{ field: lvl, lattice: [1, 3], sizeAxis: 'y', join: true, tone: 'idle' }], { cols: 12, rows: 24, pitch: P }, style, dot480)
    const bars = sampleLayers([{ field: lvl, lattice: [3, 1], sizeAxis: 'x', join: true, tone: 'idle' }], { cols: 24, rows: 12, pitch: P }, style, dot480)
    const onlyAlong = (ds: DotInstance[], keep: number) => ds.every(d => d.join !== undefined && [0, 1, 2, 3].every(q => [CONVEX, keep].includes(quadrant(d.join!, q))))
    const runs = (ds: DotInstance[], dx: number, dy: number) => ds.filter(d => ds.some(e => close(e.x, d.x + dx) && close(e.y, d.y + dy))).every(d => quadrant(d.join!, dx ? 1 : 2) !== CONVEX)
    assert('squares: line joins (sizeAxis y: one stroke along x across levels, no join along y; sizeAxis x: along y only)',
      onlyAlong(lines, EDGE_H) && runs(lines, P, 0) && onlyAlong(bars, EDGE_V) && runs(bars, 0, P), `${lines.length} line cells, ${bars.length} bar cells`)

    // rect geometry = reference: a recording sink of rectOutline / joinOutline (hs ≠ s) against insideRect / insideJoined
    let worst = 0
    for (const n of [Infinity, 32, 9.5, 4, 2]) {
      const rec = new Recorder(), b = new Recorder()
      rectOutline(Object.assign(rec, { bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number) { flatten(rec, ax, ay, bx, by, x, y) } }), 0, 0, 7, 3.5, n)
      let diff = 0
      for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) { const px = -8 + (x + .37) / 2, py = -8 + (y + .41) / 2; if (insideRect(px, py, 0, 0, 7, 3.5, n) !== rec.inside(px, py)) diff++ }
      worst = Math.max(worst, diff / 1024)
      void b
    }
    let jWorst = 0
    const g: JointGeom = { hx: 8, hy: 12, ro: .4, ri: 1.5, seam: 0 }
    for (const mask of new Set(LUT4)) {
      const rec = new Recorder()
      joinOutline(rec, 0, 0, 6.5, g, mask, 0, true, 9)
      let diff = 0
      for (let y = 0; y < 24; y++) for (let x = 0; x < 16; x++) { const px = -8 + x + .37, py = -12 + y + .41; if (insideJoined(px, py, 0, 0, 6.5, g, mask, 9) !== rec.inside(px, py)) diff++ }
      jWorst = Math.max(jWorst, diff / 384)
    }
    assert('squares: rect outline = reference (plain rect cells n ∈ {∞, 32, 9.5, 4, 2} and 47 joined masks on a 16 × 24 cell: ≤ 1% of pixels differ)', worst <= .01 && jWorst <= .005, `plain ${(worst * 100).toFixed(2)}%, joined ${(jWorst * 100).toFixed(2)}%`)

    // buffer = array for rect cells (aspect channel)
    const rl: Layer[] = [{ field: lvl, lattice: [1, 3], sizeAxis: 'y', join: true, tone: 'idle' }, { field: (u, v) => lvl(v, u) * .75, lattice: [2, 3], origin: [0, 1], tone: 'mid' }]
    const ra = sampleLayers(rl, { cols: 24, rows: 24, pitch: P }, style, dot480), rb = toDots(sampleLayersInto(rl, { cols: 24, rows: 24, pitch: P }, style, dot480, createDotBuffer(16)))
    const fa = ra.map(d => key({ ...d, x: Math.fround(d.x), y: Math.fround(d.y), r: Math.fround(d.r), opacity: Math.fround(d.opacity), aspect: d.aspect === undefined ? undefined : Math.fround(d.aspect) })).sort(), fb = rb.map(key).sort()
    assert('squares: rect buffer = array (the aspect channel survives toDots; Float32)', fa.length === fb.length && fa.every((k, i) => k === fb[i]) && ra.some(d => d.aspect !== undefined), `${ra.length} dots`)

    // SVG: rect defs by aspect; Canvas: one sub-path per rect cell
    const svg = renderSVG(ra, 54, 54)
    assert('squares: rect svg (rect cells drawn through the squares SVG with their own defs)', ra.filter(d => d.aspect !== undefined && d.join === undefined).length > 0 && /<path id="q/.test(svg))

    // teletext
    const chars = new Set<string>()
    let rt = 0
    for (let b = 0; b < 64; b++) { const c = sextantChar(b); chars.add(c); if (sextantBits(c) === b) rt++ }
    assert('squares: sextant map (64 ↔ 64: distinct characters, U+1FB00…1FB3B plus space, ▌, ▐, █; round trip)', chars.size === 64 && rt === 64 && sextantChar(1) === '\u{1FB00}' && sextantChar(62) === '\u{1FB3B}', `${chars.size} distinct, ${rt} round trip`)
    const page = (sep: boolean): (TtCell | null)[][] => [[{ sextant: 63, fg: 'idle', sep }, { sextant: 63, fg: 'idle', sep }]]
    const tt = (sep: boolean) => sampleLayers(teletextLayers(page(sep), { grid: { cols: 24, rows: 18, pitch: P }, cols: 2, rows: 1, origin: [0, 0], cell: [6, 9], mode: 'contiguous' }), { cols: 24, rows: 18, pitch: P }, style, dot480)
    const con = tt(false), sepd = tt(true)
    assert('squares: teletext contiguous fuses (2 adjacent full-mosaic cells give one joined component; separated stays spaced)',
      con.length === 12 && con.every(d => d.join !== undefined) && components(con, 3 * P) === 1 && con.filter(d => d.join === ALL_FULL).length === 2 && quadrant(con.find(d => Math.abs(d.x - 2.5 * 3 * P) < 1e-9 && Math.abs(d.y - .5 * 3 * P) < 1e-9)!.join!, 1) === EDGE_H
      && sepd.length === 12 && sepd.every(d => d.join === undefined), `${con.length} sub-cells, ${components(con, 3 * P)} component(s)`)

    // the line card: every pair of horizontally adjacent lit cells of a line is joined (one stroke per run)
    const ln = sampleCard(widgetById('sq-lines')!, 0).filter(d => d.aspect !== undefined && d.join !== undefined && d.color === dot480.dotIdle)
    let breaks = 0
    for (const d of ln) { const e = ln.find(x => close(x.y, d.y) && close(x.x, d.x + P)); if (e && quadrant(d.join!, 1) !== EDGE_H) breaks++ }
    assert('squares: line continuity (sq-lines: every equal-row neighbour pair of a line is joined, across levels)', breaks === 0 && ln.length > 1000, `${ln.length} line cells, ${breaks} breaks`)
  }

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

  // ── Q1.9–Q1.11 the board ───────────────────────────────────────────────────────────────────────────
  {
    // Tetris sim
    // the load is sampled next to each timing (scripts/lib/load.ts): a factor from the top of the script goes stale
    const pre = onceLoaded(() => tetris({ w: 10, h: 18, seed: 3, max: 400, garbage: 6, rise: 12 })), a = pre.value, b = tetris({ w: 10, h: 18, seed: 3, max: 400, garbage: 6, rise: 12 })
    const eq = (x: ArrayLike<number>, y: ArrayLike<number>) => x.length === y.length && Array.prototype.every.call(x, (v: number, i: number) => v === y[i])
    assert('squares: tetris determinism (two fresh sims are bit-equal)', eq(a.boards, b.boards) && eq(a.locked, b.locked) && eq(a.colour, b.colour) && eq(a.score, b.score) && a.count === b.count, `${a.count} placements, ${a.lines[a.count]} lines`)
    let illegal = 0
    const wh = 180
    for (let k = 0; k < a.count; k++) {
      const pl = a.placements[k], before = a.boards.subarray(k * wh, (k + 1) * wh), lock = a.locked.subarray(k * wh, (k + 1) * wh), cells = ROTATIONS[pl.kind][pl.rot]
      // no overlap: the piece's cells were empty, and it rests (a cell under it is the floor or filled)
      if (cells.some(([cx, cy]) => before[(pl.y + cy) * 10 + pl.x + cx] !== EMPTY)) illegal++
      if (!cells.some(([cx, cy]) => pl.y + cy === 17 || before[(pl.y + cy + 1) * 10 + pl.x + cx] !== EMPTY && !cells.some(([ox, oy]) => ox === cx && oy === cy + 1))) illegal++
      for (const r of pl.cleared) for (let c = 0; c < 10; c++) if (lock[r * 10 + c] === EMPTY) illegal++
    }
    assert('squares: tetris legality (no overlap, every piece rests, a cleared line has 10 cells)', illegal === 0 && a.count === 400, `${illegal} illegal, ${a.count} placements`)
    let clash = 0
    for (let k = 0; k <= a.count; k++) for (const board of [a.boards.subarray(k * wh, (k + 1) * wh), ...(k ? [a.locked.subarray((k - 1) * wh, k * wh)] : [])])
      for (let r = 0; r < 18; r++) for (let c = 0; c < 10; c++) {
        const id = board[r * 10 + c]
        if (id < 0) continue
        for (const j of [c + 1 < 10 ? board[r * 10 + c + 1] : -1, r + 1 < 18 ? board[(r + 1) * 10 + c] : -1]) if (j >= 0 && j !== id && a.colour[j] === a.colour[id]) clash++
      }
    assert('squares: tetris colouring (no two touching pieces share a group)', clash === 0, `${Math.max(...a.colour) + 1} groups, ${clash} clashes; garbage ${GARBAGE}`)
    assert('squares: tetris precompute ≤ 30 ms (once, cached)', pre.ms <= 30 * pre.load, fmtLoaded(pre, 1))
    const qt = onceLoaded(() => Q.quadTree())
    assert('squares: quads precompute ≤ 30 ms (once, cached)', qt.ms <= 30 * qt.load, fmtLoaded(qt, 1))

    // the cards
    const lit = squaresBoard.map(p => { const d = sampleCard(p, 0); return [p.id, d.filter(x => x.opacity > 0).length, d.filter(x => x.join !== undefined).length] as const })
    assert('squares: t=0 picture (every card is a finished picture at t = 0; the join cards join)', lit.every(([id, n, j]) => n > 500 && (UNJOINED.has(id) || j > 10)), lit.map(([id, n, j]) => `${id} ${n}/${j}j`).join(', '))
    // (under a frozen wall clock: the LCD and teletext headers read the time)
    const RealNow = Date
    freezeWallClock()
    let pure: boolean
    try { pure = squaresBoard.every(p => { const x = sampleCard(p, 7.3).map(key).join(), _ = sampleCard(p, 2.1), y = sampleCard(p, 7.3).map(key).join(); return x === y && !!_ }) } finally { globalThis.Date = RealNow }
    assert('squares: pure in t (a frame is a function of t: the same t samples the same dots after other frames)', pure)
    // accents: one red element per card frame (the falling piece, the newest split's 4 quads, the colon)
    // (teletext: the red is the header's two seconds digits: every red dot sits in that 2-character box)
    const PITCH: Record<string, number> = { 'sq-stack': 6, 'sq-quads': 2, 'sq-gameboy': 2, 'sq-teletext': 1, 'sq-lines': 1, 'sq-schotter': 5, 'sq-blocks': 3, 'sq-truchet': 2, 'sq-stitch': 3, 'sq-hat': 1, 'sq-ammann': 1, 'sq-arctic': 2, 'sq-sandpile': 2, 'sq-ascii': 1 }
    // the truchet's live tile is one tile whose motif may cut its ink into up to 6 pieces (arcs, stubs, inverted corners)
    // the hat floor's red is the set of mirrored hats (the tiling's one exception, about 1 hat in 7.85): one piece each
    // the arctic red is the edge of the frozen corners (one ring, which can break where the edge touches the rim);
    // the sandpile red is the toppling front, which runs in from all four sides at once with the grid's symmetry
    const ALLOW: Record<string, number> = { 'sq-gameboy': 2, 'sq-truchet': 6, 'sq-hat': hatFloor().shownMirrored, 'sq-arctic': 8, 'sq-sandpile': 48 }
    const reds = squaresBoard.map(p => [p.id, [0, 1.3, 5.7].map(t => { const r = sampleCard(p, t).filter(x => x.color === dot480.dotActive); return p.id === 'sq-teletext' ? (r.length && r.every(d => d.x > 132 * 2.25 && d.y < 9 * 2.25) ? 1 : 99) : components(r, PITCH[p.id] * 2.25) })] as const)
    assert('squares: one accent per card (the red is one live element: ≤ 1 connected piece; 2 for the LCD colon dots; the teletext seconds digits)', reds.every(([id, n]) => n.every(x => x <= (ALLOW[id] ?? 1))), reds.map(([id, n]) => `${id} ${n.join('/')}`).join(', '))
    // #234: the loop seams play back instead of cutting the picture: over one 16 s loop at 0.05 s steps, the quads' splits
    // and the truchet's placed tiles never move by more than a tenth of their total in one step (the old wrap went from
    // every split to none, and from 62 tiles to one)
    const jump = (at: (t: number) => number, total: number) => {
      let worst = 0
      for (let i = 1; i <= 320; i++) worst = Math.max(worst, Math.abs(at(i * .05) - at((i - 1) * .05)) / total)
      return worst
    }
    const nTiles = QP.tiles().length, splits = Q.quadTree().splits
    const seams = [['sq-quads', jump(t => Q.quadsAt(t, splits).k, splits)], ['sq-truchet', jump(t => QP.truchetAt(t, nTiles).placed, nTiles)]] as const
    assert('squares: loop seams (quads, truchet: no step moves a tenth of the splits or tiles over a loop)', seams.every(([, f]) => f < .1), seams.map(([id, f]) => `${id} ${(f * 100).toFixed(1)}%`).join(', '))
    // #234: the LCD's time and date are pixels, so its layer names them for describe()
    const lcdSays = ['sq-gameboy'].map(id => [id, describe(widgetById(id)!, { t: 1 }).text.join(' | ')] as const)
    assert('squares: LCD text (sq-gameboy describes the time and date)', lcdSays.every(([, s]) => /\d\d:\d\d [A-Z]{3} \d\d [A-Z]{3}/.test(s)), lcdSays.map(([id, s]) => `${id}: ${s}`).join('; '))
    // #234: the teletext banner's stepped glyphs: every lit font pixel has a lit edge neighbour (contiguous sextants join)
    const loose = Object.entries(Q.TT_BANNER).flatMap(([ch, rows]) => rows.flatMap((row, y) => [...row].map((on, x) => (on === '1' && ![[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]].some(([u, v]) => rows[v]?.[u] === '1') ? `${ch}(${x},${y})` : '')))).filter(Boolean)
    assert('squares: teletext banner glyphs (no lit pixel joins its letter only by a corner)', loose.length === 0, loose.join(' ') || 'Q, R stepped')
    // #234: no one-cell notch or stub in the line screen: every run of one level in a line is at least two cells long
    const LV = Q.lineLevels(), LW = Q.LINES.w
    let singles = 0
    for (let r = 0; r < Q.LINES.lines; r++) for (let c = 0; c < LW; c++) {
      const v = LV[r * LW + c], l = c > 0 ? LV[r * LW + c - 1] : NaN, rr = c < LW - 1 ? LV[r * LW + c + 1] : NaN
      if (v !== l && v !== rr) singles++
    }
    assert('squares: line runs (sq-lines: no one-cell run in any line)', singles === 0, `${singles} one-cell runs`)
    // #234: no one-cell spur in the blocks: no cell has fewer than two edge neighbours (or card edges) in its own region
    // while another region holds two or more of them (a junction of three or four regions is not a spur)
    let spurs = 0
    const { w: BW2, h: BH2 } = QP.BLOCKS
    for (const t of [0, 3, 7.5, 12, 19]) {
      const ids = QP.blocksFrame(t).ids
      for (let r = 0; r < BH2; r++) for (let c = 0; c < BW2; c++) {
        const j = r * BW2 + c, own = ids[j]
        const same = (c > 0 ? +(ids[j - 1] === own) : 1) + (c < BW2 - 1 ? +(ids[j + 1] === own) : 1) + (r > 0 ? +(ids[j - BW2] === own) : 1) + (r < BH2 - 1 ? +(ids[j + BW2] === own) : 1)
        const nb = [c > 0 ? ids[j - 1] : -1, c < BW2 - 1 ? ids[j + 1] : -1, r > 0 ? ids[j - BW2] : -1, r < BH2 - 1 ? ids[j + BW2] : -1].filter(k => k >= 0 && k !== own)
        if (same < 2 && nb.some(k => nb.filter(x => x === k).length >= 2)) spurs++
      }
    }
    assert('squares: block edges (sq-blocks: no one-cell spur at five times)', spurs === 0, `${spurs} spur cells`)
    // ink: ≤ 1.2 × the inkiest liked reference card (level-03, afterlight, mosaic, components); 1.2 since the tag and footer
    // stat moved from faint to mid (#225: faint text can't be read), which lifts every card's ink a little
    // (deviation from Q-squares §2.5: the median of the liked cards is dominated by the sparse components board, so the
    // gate is the inkiest liked full-frame card, the afterlight face; the median ratio is printed alongside)
    const refs = [widgetById('level-03')!, widgetById('afterlight')!, ...boards.find(b => b.id === 'mosaic')!.items, ...boards.find(b => b.id === 'components')!.items]
    // at the goldens' frozen wall clock (09:41): the LCD card draws HH:MM and the date, so its ink moves with the time of day
    const RealDate = Date
    freezeWallClock()
    let refInks: number[], inks: (readonly [string, number])[]
    try { refInks = refs.map(p => inkOf(p)); inks = squaresBoard.map(p => [p.id, inkOf(p)] as const) } finally { globalThis.Date = RealDate }
    const refMedian = median(refInks), refMax = Math.max(...refInks)
    assert('squares: ink (snap raster, px 1: each card ≤ 1.2 × the inkiest liked reference card)', inks.every(([, x]) => x <= 1.2 * refMax),
      `liked max ${refMax.toFixed(4)}, median ${refMedian.toFixed(4)}; ` + inks.map(([id, x]) => `${id} ${x.toFixed(4)} (${(x / refMax).toFixed(2)}× max, ${(x / refMedian).toFixed(2)}× median)`).join(', '))

    // performance
    const big = squaresBoard[1], bl = withChrome(big)({ t: 0, data: {} })
    const N = 144, best = new Float32Array(N * N).fill(1), owner = new Uint32Array(N * N).fill(1), us = Float64Array.from({ length: N }, (_, c) => c / (N - 1))
    const pass = (n: number) => () => joinPass({ layers: [{ field: () => 1, join: { group: (u, v) => ((u * 7) | 0) + ((v * 5) | 0) } }], best: best.subarray(0, n * n), owner: owner.subarray(0, n * n), win: [0, 0, n - 1, n - 1], us: us.subarray(0, n), vs: us.subarray(0, n), covered: null, style, h: 1, ox: 0, oy: 0, joints: [] })
    for (let i = 0; i < 5; i++) { pass(144)(); pass(48)() }
    const m144 = median(Array.from({ length: 15 }, () => time(pass(144))[0])), m48 = median(Array.from({ length: 31 }, () => time(pass(48))[0]))
    // The §2.9 micro budgets assume a desktop where a bare 8-neighbour scan of 144² takes ~0.1 ms; this box's scan is
    // measured here and the budgets scale by it (never below the load factor), so they test the code, not the machine.
    const ring = new Uint16Array(146 * 146).fill(1), ringOut = new Uint16Array(144 * 144), scan = () => {
      for (let y = 0; y < 144; y++) for (let x = 0, j = (y + 1) * 146 + 1; x < 144; x++, j++) { const k = ring[j]; ringOut[y * 144 + x] = (ring[j - 146] === k ? 1 : 0) | (ring[j - 145] === k ? 2 : 0) | (ring[j + 1] === k ? 4 : 0) | (ring[j + 147] === k ? 8 : 0) | (ring[j + 146] === k ? 16 : 0) | (ring[j + 145] === k ? 32 : 0) | (ring[j - 1] === k ? 64 : 0) | (ring[j - 147] === k ? 128 : 0) }
    }
    for (let i = 0; i < 20; i++) scan()
    const speed = Math.max(load, median(Array.from({ length: 31 }, () => time(scan)[0])) / .1)
    // report only: on the shared 2-core box these swing 2–4× run to run; the hard gate is the card frame below
    console.log(`  squares: join pass (budget 144² ≤ 0.25 ms, 48² ≤ 0.04 ms on a desktop): ${m144.toFixed(3)} / ${m48.toFixed(4)} ms; machine speed factor ${speed.toFixed(1)}`)
    const dots = sampleLayers(bl, big.grid, big.style, dot480).filter(d => d.join !== undefined), path = new NullPath()
    for (let i = 0; i < 3; i++) for (const d of dots) joinOutline(path, d.x, d.y, d.r, d.joint!, d.join!, 0, false)
    const each = median(Array.from({ length: 9 }, () => time(() => { for (const d of dots) joinOutline(path, d.x, d.y, d.r, d.joint!, d.join!, 0, false) })[0])) / Math.max(1, dots.length)
    console.log(`  squares: Canvas path build (budget ≤ 1.2 ms per 5k join dots on a desktop): ${(each * 5000).toFixed(3)} ms per 5k (${dots.length} in sq-quads)`)
    const frame = (p: WidgetPreset, t: number) => { const ls = withChrome(p)({ t, data: {} }); return sampleLayersInto(ls, p.grid, p.style, dot480) }
    const warm = (p: WidgetPreset) => { for (let i = 0; i < 4; i++) frame(p, i / 12); return medianLoaded(i => frame(p, 5.5 + i / 12), 13) }
    const rows = squaresBoard.map(p => [p.id, warm(p)] as const)
    assert('squares: frame ≤ 4 ms (layers + sample, median warm × load)', rows.every(([, r]) => r.ms <= 4 * r.load), rows.map(([id, r]) => `${id} ${fmtLoaded(r)}`).join(', '))
  }
}

/** A cubic Bézier flattened to 16 line segments into a recorder (the rect outline's soft shapes). */
function flatten(rec: { cmds: unknown[]; lineTo(x: number, y: number): void }, ax: number, ay: number, bx: number, by: number, x: number, y: number) {
  const last = rec.cmds[rec.cmds.length - 1] as [string, number, number] | undefined, ord = rec.cmds.slice().reverse().find(c => (c as string[])[0] === 'M' || (c as string[])[0] === 'L') as [string, number, number]
  const [x0, y0] = last && (last[0] === 'M' || last[0] === 'L') ? [last[1], last[2]] : [ord[1], ord[2]]
  for (let i = 1; i <= 16; i++) {
    const t = i / 16, m = 1 - t
    rec.lineTo(m * m * m * x0 + 3 * m * m * t * ax + 3 * m * t * t * bx + t * t * t * x, m * m * m * y0 + 3 * m * m * t * ay + 3 * m * t * t * by + t * t * t * y)
  }
}
/** Path sink that only counts commands (headless Canvas path). */
class NullPath {
  count = () => {}
  moveTo() { this.count() } lineTo() { this.count() } arc() { this.count() } rect() { this.count() } closePath() { this.count() } arcTo() { this.count() } bezierCurveTo() { this.count() }
}
/** 4-connected components among dots on a lattice of pitch `P` (centres one pitch apart are neighbours). */
function components(dots: DotInstance[], P: number): number {
  const at = new Map(dots.map((d, i) => [`${Math.round(d.x / P * 2)},${Math.round(d.y / P * 2)}`, i])), seen = new Set<number>()
  let n = 0
  for (let i = 0; i < dots.length; i++) {
    if (seen.has(i)) continue
    n++
    const stack = [i]; seen.add(i)
    while (stack.length) {
      const d = dots[stack.pop()!], x = Math.round(d.x / P * 2), y = Math.round(d.y / P * 2)
      for (const [dx, dy] of [[2, 0], [-2, 0], [0, 2], [0, -2]]) { const j = at.get(`${x + dx},${y + dy}`); if (j !== undefined && !seen.has(j)) { seen.add(j); stack.push(j) } }
    }
  }
  return n
}


const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('squares')
  squaresChecks(assert)
  done()
}
