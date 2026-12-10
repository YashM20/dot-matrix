/**
 * WALLPAPER (#133), the maker's render path without a browser (src/components/wallpaper/wall.ts, sizes.ts):
 *  - every size preset gives a wallpaper of exactly that size, the card centred, its dots and the empty grid's on one
 *    lattice of whole-px cells, nothing drawn off the edges;
 *  - the empty grid shows: an opaque `dotFaint` dot on every cell, the card's too (none under a big card dot), at least
 *    1.35:1 on the surface and `2 × EMPTY_R` of the pitch wide, in both schemes and every accent;
 *  - DOT GRID (#678): off, nothing but the card's own dots on its surface colour (no pattern, every dot over the card's
 *    cells), the same card dots as with it on; on, the output is the one from before the toggle, dot for dot (pinned
 *    fingerprints of a fixed card);
 *  - SIZE AND PLACE (#680): every pitch step is whole and fits, from the smallest legible to the largest; any offset
 *    keeps the card on the wallpaper on whole px (whole pitches with the dot grid on); the drag preview's place
 *    (`placeAxis`) is the committed plan's; a moved card is the same dots moved; FIT CONTENT centres the lit cells;
 *  - LABEL (#680): off drops every layer tagged as the label row and nothing else (scripts/verify/label-row.ts keeps
 *    the tags complete);
 *  - a typed custom size is made safe (whole, even, 240 to 7680 px a side, at most 4096² px);
 *  - a 4K wallpaper's frame samples within its budget (the PNG's encode is the browser's: scripts/site/wallpaper-browser.ts);
 *  - the video is a whole loop: a card with a known period gets a whole number of periods, its last frame leads back
 *    into frame 0; a card that never repeats bounces (forward, then back) and ends on frame 0 too; a still card is PNG only;
 *  - the maker's theme tokens are the site's (the generated table, and the custom hue's own CSS);
 *  - first load holds none of it: the command layer imports the maker lazily, CardRow only names the action.
 * On its own: `npx tsx scripts/verify/wallpaper.ts`.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'
import type { Layer } from '../../src/engine/types'
import type { ClipSource } from '../../src/export/record'
import { widgetById, withChrome } from '../../src/widgets'
import { dot480 } from '../../src/engine/theme/tokens'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { EMPTY_R, FILLS, MIN_PITCH, fillPitch, findLoop, frameSig, litCells, loopSource, pitchRange, placeAxis, planWall, rolesToTokens, wallLayers, wallSource, wallTheme, type WallCard } from '../../src/components/wallpaper/wall'
import { MAX_AREA, MAX_SIDE, MIN_SIDE, SIZES, customSize, gifSize } from '../../src/components/wallpaper/sizes'
import { ACCENT_SPECS, customCss, generate, generateHue } from '../../src/site/theme/accents'
import { wcag } from '../../src/site/theme/color'
import { tokensOf } from '../../src/site/theme/tokens'
import { ACCENTS, SCHEMES } from '../../src/site/theme/names'

const cardOf = (id: string): WallCard => {
  const p = widgetById(id)
  if (!p) throw new Error(`no card ${id}`)
  return { layers: withChrome(p), grid: p.grid, style: p.style, data: { ...p.defaults } }
}

export async function wallpaperChecks(assert: Assert) {
  // ── sizes: every preset, three card shapes, three card sizes ──
  const cards = ['timer', 'messages', 'sq-stack'].map(id => [id, cardOf(id)] as const)
  const bad: string[] = []
  for (const s of SIZES) for (const [id, card] of cards) for (const f of Object.values(FILLS)) {
    const native = card.grid.pitch ?? dot480.gridPx, p = planWall(card.grid, native, s, f), src = wallSource(card, dot480, p), { back } = src.parts(1.3), dots = src.frame(1.3)
    const where = `${id}@${s.id}/${f}`
    if (src.width !== s.w || src.height !== s.h) bad.push(`${where}: ${src.width}×${src.height}`)
    if (!Number.isInteger(p.pitch) || p.pitch < 1) bad.push(`${where}: pitch ${p.pitch}`)
    // the card fits inside its share and sits in the middle (to a pixel)
    const cw = p.cols * p.pitch, ch = p.rows * p.pitch
    if (cw > s.w * f + 1e-9 || ch > s.h * f + 1e-9 || Math.abs(p.x - (s.w - cw) / 2) > .5 || Math.abs(p.y - (s.h - ch) / 2) > .5) bad.push(`${where}: card at ${p.x},${p.y} ${cw}×${ch}`)
    // one lattice: every backdrop dot centre is a cell centre measured from the card's corner (the card's own lattice
    // layers and dot sites sit where the card puts them)
    const off = back.find(d => [(d.x - p.x) / p.pitch - .5, (d.y - p.y) / p.pitch - .5].some(v => Math.abs(v - Math.round(v)) > 1e-6))
    if (off) bad.push(`${where}: dot off the lattice at ${off.x},${off.y}`)
    if (dots.some(d => d.x < -p.pitch / 2 || d.y < -p.pitch / 2 || d.x > s.w + p.pitch / 2 || d.y > s.h + p.pitch / 2)) bad.push(`${where}: a dot past the edge`)
  }
  assert('wallpaper: every size preset renders at exactly its size, the card centred in its share, all dots on one whole-px lattice', !bad.length, bad.slice(0, 4).join('; '))
  {
    const card = cards[0][1], native = card.grid.pitch ?? 4, p = planWall(card.grid, native, SIZES[0], FILLS.m), src = wallSource(card, dot480, p)
    const { back, card: own } = src.parts(0)
    // the card's own dots equal the card sampled at the wallpaper pitch, moved to its corner (nothing else touches them)
    const want = sampleLayers(card.layers({ t: 0, data: card.data }), { ...card.grid, pitch: p.pitch }, { ...card.style, sizeMin: card.style.sizeMin * p.k, sizeMax: card.style.sizeMax * p.k }, dot480)
    const moved = want.map(d => ({ ...d, x: d.x + p.x, y: d.y + p.y }))
    // a drawn frame is the card's dots over the empty grid's pattern, after a surface dot on each cleared cell
    const drawn = src.frame(0), cleared = drawn.slice(0, drawn.length - own.length), cells = p.across * p.down
    assert('wallpaper: the card is its own sampler output at the new pitch, drawn over the empty grid',
      frameSig(own) === frameSig(moved) && frameSig(drawn.slice(cleared.length)) === frameSig(own) && cleared.length === cells - back.length && cleared.every(d => d.color === dot480.surface),
      `${own.length} card dots, ${cleared.length} cleared, pitch ${p.pitch}`)
  }

  // ── the empty grid: it shows in both schemes (a light phone wallpaper once read as a plain sheet: value-0 dots are
  // transparent hairlines) ──
  {
    const MIN_EMPTY = 1.35, hex = (h: string, i: number) => parseInt(h.slice(1 + 2 * i, 3 + 2 * i), 16)
    const over = (c: string, bg: string, a: number) => `#${[0, 1, 2].map(i => Math.round(hex(c, i) * a + hex(bg, i) * (1 - a)).toString(16).padStart(2, '0')).join('')}`
    // tone: every scheme and accent (the custom hue at three hues); the dots' look is one per wallpaper, so the set of
    // looks is small
    const bad: string[] = [], timer = cards[0][1], phone = SIZES[0], wide = SIZES.find(z => z.id === '1440p')!
    let lowest = Infinity
    for (const s of SCHEMES) for (const a of [...ACCENTS, 'custom'] as const) for (const h of a === 'custom' ? [0, 137, 290] : [0]) {
      const theme = wallTheme(s, a, h), src = wallSource(timer, theme, planWall(timer.grid, timer.grid.pitch ?? 4, phone, FILLS.m))
      for (const look of new Set(src.parts(0).back.map(d => `${d.color}|${d.opacity}`))) {
        const [color, op] = look.split('|'), cr = wcag(over(color, src.background, +op), src.background)
        lowest = Math.min(lowest, cr)
        if (cr < MIN_EMPTY || color !== theme.dotFaint) bad.push(`${s}_${a}${a === 'custom' ? h : ''}: ${color} at ${op}, ${cr.toFixed(2)}:1`)
      }
    }
    // size and coverage: card shapes (a square ladder, LEVEL 03's big digits), phone and screen, both schemes
    for (const [id, card] of [...cards, ['level-03', cardOf('level-03')] as const]) for (const size of [phone, wide]) for (const s of SCHEMES) {
      const p = planWall(card.grid, card.grid.pitch ?? 4, size, FILLS.m), { back, card: own } = wallSource(card, wallTheme(s, 'signal'), p).parts(1), where = `${id}@${size.id}/${s}`
      const inside = (d: { x: number; y: number }) => d.x > p.x && d.x < p.x + p.cols * p.pitch && d.y > p.y && d.y < p.y + p.rows * p.pitch
      const big = own.filter(d => d.r > p.pitch / 2 && d.opacity > 0), inCard = back.filter(inside)
      // every cell outside the card has its dot; inside, only a cell under a big card dot goes without
      if (back.length - inCard.length !== p.across * p.down - p.cols * p.rows || inCard.length > p.cols * p.rows || (!big.length && inCard.length !== p.cols * p.rows)) bad.push(`${where}: ${back.length} empty dots, ${inCard.length} in the card`)
      const narrow = back.find(d => d.r < EMPTY_R * p.pitch - 1e-9 || 2 * d.r < 1.5)
      if (narrow) bad.push(`${where}: ${(2 * narrow.r).toFixed(2)} px wide on a ${p.pitch} px pitch`)
      if (big.some(d => inCard.some(e => Math.abs(e.x - d.x) <= d.r && Math.abs(e.y - d.y) <= d.r && Math.hypot(e.x - d.x, e.y - d.y) <= d.r))) bad.push(`${where}: an empty dot under a big card dot`)
    }
    assert(`wallpaper: the empty grid shows in both schemes and every accent: opaque dotFaint at ≥ ${MIN_EMPTY}:1 on the surface, at least ${2 * EMPTY_R} of the pitch wide, on every cell but those under a big card dot`,
      !bad.length, `${bad.slice(0, 3).join('; ')} (lowest ${lowest.toFixed(2)}:1)`)
  }

  // ── DOT GRID (#678) ──
  {
    // on: today's output, pinned. A fixed card (not a catalogue one, which may change) with big dots, so the cleared
    // cells under them count too; two sizes, two schemes. Fingerprints taken before the toggle existed.
    const grid = { cols: 16, rows: 8, pitch: 4 }
    const style = { shape: 'squircle', sizeMin: .2, sizeMax: 2.6, cornerRoundness: .1, opacityMode: 'fromValue', quantizeSteps: 5 } as const
    const fixed: WallCard = { grid, style, data: {}, layers: ({ t }) => [{ field: (u, v) => (Math.abs(u - (t % 1)) < .2 ? 1 : v * .5) }] }
    const PINNED = [
      '288:1274732549 108:4253379569 156:1408117281', '1200:3906104917 108:3510980621 156:2486284669',
      '288:887030981 108:3551996295 156:2474738135', '1200:1864275013 108:3025386727 156:748061239',
    ]
    const got: string[] = []
    for (const theme of [dot480, wallTheme('light', 'signal')]) for (const size of [{ w: 640, h: 360 }, { w: 1080, h: 2400 }]) for (const look of [undefined, { grid: true }]) {
      const src = wallSource(fixed, theme, planWall(grid, 4, size, FILLS.m), look), { back, card } = src.parts(.3)
      got.push(`${frameSig(back)} ${frameSig(card)} ${frameSig(src.frame(.3))}${src.underlay ? '' : ' (no pattern)'}`)
    }
    assert('wallpaper: DOT GRID on draws what the maker drew before the toggle, dot for dot (and is what an unset look means)',
      got.every((g, i) => g === PINNED[i >> 1]), got.filter((g, i) => g !== PINNED[i >> 1]).join(' | '))

    // off: the card's dots alone on the surface, at every size the checks use, card shapes with big dots included
    const bad: string[] = []
    for (const [id, card] of [...cards, ['level-03', cardOf('level-03')] as const]) for (const size of [SIZES[0], SIZES.find(z => z.id === '1440p')!]) for (const s of SCHEMES) {
      const theme = wallTheme(s, 'signal'), p = planWall(card.grid, card.grid.pitch ?? 4, size, FILLS.m), where = `${id}@${size.id}/${s}`
      const off = wallSource(card, theme, p, { grid: false }), on = wallSource(card, theme, p, { grid: true })
      const { back, card: own } = off.parts(1), drawn = off.frame(1), withGrid = on.frame(1)
      if (back.length || off.underlay) bad.push(`${where}: ${back.length} backdrop dots${off.underlay ? ', a pattern' : ''}`)
      if (off.background !== theme.surface || off.width !== size.w || off.height !== size.h) bad.push(`${where}: ${off.background} ${off.width}×${off.height}`)
      if (frameSig(drawn) !== frameSig(own) || frameSig(own) !== frameSig(on.parts(1).card) || frameSig(withGrid.slice(withGrid.length - drawn.length)) !== frameSig(drawn)) bad.push(`${where}: the card's dots differ from the grid-on card`)
      const out = drawn.find(d => d.x < p.x || d.y < p.y || d.x > p.x + p.cols * p.pitch || d.y > p.y + p.rows * p.pitch)
      if (out) bad.push(`${where}: a dot outside the card at ${out.x},${out.y}`)
      if (!Number.isInteger(p.pitch) || !Number.isInteger(p.x) || !Number.isInteger(p.y)) bad.push(`${where}: off whole px (${p.x},${p.y} pitch ${p.pitch})`)
    }
    assert('wallpaper: DOT GRID off draws only the card\'s own dots (the same as with it on, all over the card\'s cells) on its surface colour, on whole px, no pattern',
      !bad.length, bad.slice(0, 4).join('; '))
  }

  // ── SIZE AND PLACE (#680) ──
  {
    const bad: string[] = []
    let rnd = 7
    const r = () => ((rnd = (rnd * 16807) % 2147483647) / 2147483647) * 2 - 1
    for (const s of SIZES) for (const [id, card] of cards) {
      const native = card.grid.pitch ?? dot480.gridPx, range = pitchRange(card.grid, s), where = `${id}@${s.id}`
      if (!Number.isInteger(range.min) || !Number.isInteger(range.max) || range.min > range.max || (range.max >= MIN_PITCH && range.min < MIN_PITCH)
        || card.grid.cols * range.max > s.w || card.grid.rows * range.max > s.h || card.grid.cols * (range.max + 1) <= s.w && card.grid.rows * (range.max + 1) <= s.h) bad.push(`${where}: range ${range.min}..${range.max}`)
      // no place: the quick pick's plan, as before #680
      const fill = planWall(card.grid, native, s, FILLS.m), none = planWall(card.grid, native, s, FILLS.m, {})
      if (JSON.stringify(fill) !== JSON.stringify(none) || fill.pitch !== fillPitch(card.grid, native, s, FILLS.m) || fill.x !== fill.cx || fill.y !== fill.cy) bad.push(`${where}: the default plan moved`)
      for (let pitch = range.min - 2; pitch <= range.max + 2; pitch++) for (const snap of [false, true]) for (let i = 0; i < 6; i++) {
        const dx = r() * s.w, dy = r() * s.h, p = planWall(card.grid, native, s, FILLS.m, { pitch, dx, dy, snap }), cw = p.cols * p.pitch, ch = p.rows * p.pitch
        const at = `${where} pitch ${pitch} ${snap ? 'snap' : ''} (${dx.toFixed(0)}, ${dy.toFixed(0)})`
        if (p.pitch < range.min || p.pitch > range.max || !Number.isInteger(p.pitch)) bad.push(`${at}: pitch ${p.pitch}`)
        if (!Number.isInteger(p.x) || !Number.isInteger(p.y) || p.x < 0 || p.y < 0 || p.x + cw > s.w || p.y + ch > s.h) bad.push(`${at}: card at ${p.x},${p.y} ${cw}×${ch} leaves the wallpaper`)
        if (snap && ((p.x - p.cx) % p.pitch || (p.y - p.cy) % p.pitch)) bad.push(`${at}: off the grid by ${(p.x - p.cx) % p.pitch},${(p.y - p.cy) % p.pitch}`)
        // the drag preview: from this plan, a move of (mx, my) lands where the plan committed with that offset puts it
        const mx = r() * 200, my = r() * 200, live = [placeAxis(p.cx, p.x - p.cx + mx, s.w - cw, p.pitch, snap), placeAxis(p.cy, p.y - p.cy + my, s.h - ch, p.pitch, snap)]
        const done = planWall(card.grid, native, s, FILLS.m, { pitch: p.pitch, dx: live[0] - p.cx, dy: live[1] - p.cy, snap })
        if (done.x !== live[0] || done.y !== live[1]) bad.push(`${at}: the drag showed ${live} and committed ${done.x},${done.y}`)
      }
    }
    assert('wallpaper: every card size is a whole pitch from the smallest legible to the largest that fits; any offset keeps the card on the wallpaper, on whole px (whole pitches with DOT GRID); the drag lands where the commit puts it; no place is the quick pick',
      !bad.length, bad.slice(0, 4).join('; '))

    // a moved card is the same dots, moved; the export reads the plan, so preview and export draw the same frame
    const card = cards[0][1], size = SIZES[0], native = card.grid.pitch ?? 4, a = planWall(card.grid, native, size, FILLS.m), b = planWall(card.grid, native, size, FILLS.m, { dx: -97, dy: 311 })
    const moved = wallSource(card, dot480, a, { grid: false }).frame(.5).map(d => ({ ...d, x: d.x + b.x - a.x, y: d.y + b.y - a.y }))
    const there = wallSource(card, dot480, b, { grid: false })
    assert('wallpaper: a moved card is the same dots moved, and its source is the one the download draws',
      b.x - a.x === -97 && b.y - a.y === 311 && frameSig(there.frame(.5)) === frameSig(moved) && frameSig(there.frame(.5)) === frameSig(wallSource(card, dot480, planWall(card.grid, native, size, FILLS.m, { dx: -97, dy: 311 }), { grid: false }).frame(.5)),
      `${b.x - a.x},${b.y - a.y}`)
  }
  // ── LABEL (#680) ──
  {
    const bad: string[] = []
    for (const [id, card] of [...cards, ['afterlight', cardOf('afterlight')] as const]) {
      const ctx = { t: 1, data: card.data, pure: true }, all = card.layers(ctx), kept = wallLayers(card, false)(ctx)
      if (!all.some(l => l.part === 'label') || kept.some(l => l.part === 'label') || kept.length !== all.filter(l => l.part !== 'label').length) bad.push(`${id}: ${all.length} layers, ${kept.length} kept`)
      const p = planWall(card.grid, card.grid.pitch ?? 4, SIZES[0], FILLS.m), on = wallSource(card, dot480, p, { grid: false }), unset = wallSource(card, dot480, p, { grid: false, label: true }), off = wallSource(card, dot480, p, { grid: false, label: false })
      const want = sampleLayers(kept, { ...card.grid, pitch: p.pitch }, { ...card.style, sizeMin: card.style.sizeMin * p.k, sizeMax: card.style.sizeMax * p.k }, dot480).map(d => ({ ...d, x: d.x + p.x, y: d.y + p.y }))
      if (frameSig(on.frame(1)) !== frameSig(unset.frame(1)) || frameSig(off.frame(1)) !== frameSig(want) || frameSig(off.frame(1)) === frameSig(on.frame(1))) bad.push(`${id}: the frame with LABEL off is not the card without its label`)
      // FIT CONTENT: the lit cells' middle is the wallpaper's (to a pitch), and they stay on it
      const lit = litCells(card, dot480, false), fit = lit && planWall(card.grid, card.grid.pitch ?? 4, SIZES[0], FILLS.m, { lit })
      if (!lit || !fit) bad.push(`${id}: nothing lit`)
      else {
        const mx = fit.x + ((lit[0] + lit[2] + 1) / 2) * fit.pitch, my = fit.y + ((lit[1] + lit[3] + 1) / 2) * fit.pitch
        if (Math.abs(mx - SIZES[0].w / 2) > fit.pitch || Math.abs(my - SIZES[0].h / 2) > fit.pitch) bad.push(`${id}: lit ${lit} centred at ${mx},${my}`)
      }
    }
    assert('wallpaper: LABEL off drops the layers tagged as the label row and nothing else (unset keeps them); FIT CONTENT centres the lit cells',
      !bad.length, bad.slice(0, 4).join('; '))
  }

  // ── custom sizes ──
  const cs = [customSize('abc', ''), customSize(10, 10), customSize(1e9, 1e9), customSize(7680, 7680), customSize(1081, 2341), customSize(3840, 2160)]
  const csOk = cs.every(s => s.w % 2 === 0 && s.h % 2 === 0 && s.w >= MIN_SIDE && s.h >= MIN_SIDE && s.w <= MAX_SIDE && s.h <= MAX_SIDE && s.w * s.h <= MAX_AREA)
  assert('wallpaper: a custom size is whole, even, 240 to 7680 px a side and at most 4096² px; junk falls back to 1920 × 1080; 4K passes as is',
    csOk && cs[0].w === 1920 && cs[0].h === 1080 && cs[1].w === MIN_SIDE && cs[5].w === 3840 && cs[5].h === 2160, cs.map(s => `${s.w}×${s.h}`).join(' '))
  const g = gifSize({ w: 3840, h: 2160 })
  assert('wallpaper: the GIF fallback keeps the shape at 1080 px on the long side', g.w === 1080 && g.h === 608, `${g.w}×${g.h}`)

  // ── 4K: the engine half of the PNG (plan, backdrop, the card's frame) ──
  {
    const k4 = SIZES.find(s => s.id === '4k')!, times: string[] = []
    let worst = 0
    for (const [id, card] of cards) {
      const t0 = performance.now(), src = wallSource(card, dot480, planWall(card.grid, card.grid.pitch ?? 4, k4, FILLS.l)), n = src.frame(2).length, ms = performance.now() - t0
      worst = Math.max(worst, ms); times.push(`${id} ${n} dots ${ms.toFixed(0)} ms`)
    }
    assert('wallpaper: a 4K frame (plan, backdrop and card) samples within budget ≤ 400 ms', worst <= 400, times.join(', '))
  }

  // ── loops ──
  const fps = 30, grid = { cols: 16, rows: 8, pitch: 4 }, style = { ...cardOf('timer').style }
  // a dot runs across the card once every `period` s: a loop of exactly period × fps frames
  const runner = (period: number) => (ctx: { t: number }): Layer[] => {
    const c = Math.floor(((ctx.t / period) % 1) * grid.cols + 1e-9)
    return [{ field: (u, v) => (Math.round(u * (grid.cols - 1)) === c && v < .5 ? 1 : 0) }]
  }
  const frameOf = (layers: (ctx: { t: number }) => Layer[]) => (t: number) => sampleLayers(layers({ t }), grid, style, dot480)
  const l15 = await findLoop(frameOf(runner(1.5)), { fps }), l3 = await findLoop(frameOf(runner(3)), { fps })
  const drift = await findLoop(frameOf(ctx => [{ field: u => (Math.abs(u - (Math.sqrt(ctx.t + 1) % 1)) < .07 ? 1 : 0) }]), { fps, maxSeconds: 6 })
  const still = await findLoop(frameOf(() => [{ field: u => u }]), { fps })
  assert('wallpaper: a 1.5 s loop is 2 whole loops (3 s, 90 frames); a 3 s loop is one (90 frames)',
    l15.exact && l15.period === 45 && l15.frames === 90 && l3.exact && l3.period === 90 && l3.frames === 90, JSON.stringify({ l15, l3 }))
  assert('wallpaper: a card that never repeats bounces: forward 3 s, back, 178 frames; a card that holds still is still', drift.bounce && !drift.exact && drift.frames === 178 && still.still, JSON.stringify({ drift, still }))
  // the clip's last frame leads into its first: frame `frames` (the one after the clip) is frame 0
  const wallOf = (layers: WallCard['layers']) => wallSource({ layers, grid, style, data: {} }, dot480, planWall(grid, 4, { w: 640, h: 360 }, FILLS.m))
  const seam = (src: ClipSource, frames: number) => frameSig(src.frame(frames / fps)) === frameSig(src.frame(0)) && frameSig(src.frame(Math.round(frames / 3) / fps)) !== frameSig(src.frame(0))
  const bounced = loopSource(wallOf(ctx => [{ field: u => (Math.abs(u - (Math.sqrt(ctx.t + 1) % 1)) < .07 ? 1 : 0) }]), drift, fps)
  assert('wallpaper: the video is a whole loop: its next frame is frame 0 again, for a looping card and a bouncing one',
    seam(wallOf(runner(1.5) as WallCard['layers']), l15.frames) && seam(bounced, drift.frames) && frameSig(bounced.frame(1 / fps)) === frameSig(bounced.frame((drift.frames - 1) / fps)))
  {
    // real cards: MEDICAL MONITOR's trace loops every 2.8 s, so its clip ends where it starts; MESSAGES never repeats
    // (a shorter look once took a 3 s match for a 9 s loop), so it bounces
    const loopOf = (card: WallCard) => findLoop(t => sampleLayers(card.layers({ t, data: card.data }), card.grid, card.style, dot480), { fps, budgetMs: 1e5 })
    const med = cardOf('medical-monitor'), l = await loopOf(med), msg = await loopOf(cardOf('messages'))
    const src = wallSource(med, dot480, planWall(med.grid, med.grid.pitch ?? 4, { w: 1080, h: 2400 }, FILLS.m))
    assert('wallpaper: MEDICAL MONITOR loops every 84 frames, its clip is a whole number of loops ending on frame 0; MESSAGES bounces',
      l.exact && l.period === 84 && l.frames % l.period === 0 && frameSig(src.frame(l.frames / fps)) === frameSig(src.frame(0)) && msg.bounce, JSON.stringify({ l, msg }))
  }

  // ── theme ──
  const mismatch: string[] = []
  for (const s of SCHEMES) for (const a of ACCENTS) {
    if (s === 'dark' && a === 'signal') continue // dot480 itself
    const want = tokensOf(s, a), got = rolesToTokens(generate(s, a).roles) as Record<string, string>
    for (const k of ['surface', 'dotActive', 'dotActiveDim', 'value'] as const) if (got[k]?.toLowerCase() !== String(want[k]).toLowerCase()) mismatch.push(`${s}_${a}.${k} ${got[k]}≠${want[k]}`)
  }
  const hueOk = SCHEMES.every(s => [0, 137, 290].every(h => { const red = wallTheme(s, 'custom', h).dotActive; return red === generateHue(s, h).roles.red && customCss(h).toLowerCase().includes(red.toLowerCase()) }))
  assert('wallpaper: the maker\'s tokens are the site\'s: the roles map onto the generated table, and a custom hue\'s accent is the one its theme CSS paints',
    !mismatch.length && hueOk && wallTheme('light', 'cobalt') === tokensOf('light', 'cobalt') && !!ACCENT_SPECS.cobalt, mismatch.slice(0, 3).join(', '))

  // ── first load ──
  const layer = readFileSync('src/components/palette/CommandLayer.tsx', 'utf8'), row = readFileSync('src/components/CardRow.tsx', 'utf8')
  const statics = [...layer.matchAll(/^import (?!type )[^\n]*wallpaper[^\n]*$/gm)].length
  assert('wallpaper: the maker loads lazily (a dynamic import in the command layer, a type import only), and the card menu only names it',
    statics === 0 && layer.includes("import('../wallpaper/WallpaperMaker')") && !/from '\.\/wallpaper/.test(row) && row.includes("['wallpaper', 'Make wallpaper']"))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/wallpaper.ts')) {
  const { assert, done } = checker('wallpaper')
  await wallpaperChecks(assert)
  done('wallpaper checks passed')
}
