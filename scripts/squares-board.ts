/** Squares checks, Q1.9 to Q1.11: the Squares board (Tetris sim, quads, the cards at t = 0, one accent, loop seams, ink, frame budget). Called from squaresChecks (scripts/squares.ts). */
import { sampleLayers, sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import type { DotStyle } from '../src/engine/types'
import { joinOutline, joinPass } from '../src/engine/squares'
import { tetris, GARBAGE, EMPTY, ROTATIONS } from '../src/engine/squares/tetris'
import { boards, widgetById, withChrome, type WidgetPreset } from '../src/widgets'
import { squaresBoard, squaresSources as Q } from '../src/widgets/boards/squares'
import { hatFloor } from '../src/widgets/boards/squaresHat'
import { packSources as QP } from '../src/widgets/boards/squaresPack'
import { describe } from '../src/engine/describe'
import { sampleCard } from './lib/cards'
import { freezeWallClock } from './lib/freeze'
import { fmtLoaded, medianLoaded, onceLoaded } from './lib/load'
import { NullPath, UNJOINED, components, inkOf, key, median, time, type Assert } from './squares-kit'

export function boardChecks(assert: Assert, style: DotStyle, load: number): void {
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
