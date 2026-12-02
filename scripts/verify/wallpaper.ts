/**
 * WALLPAPER (#133), the maker's render path without a browser (src/components/wallpaper/wall.ts, sizes.ts):
 *  - every size preset gives a wallpaper of exactly that size, the card centred, its dots and the backdrop's on one
 *    lattice of whole-px cells, no backdrop dot under the card, nothing drawn off the edges;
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
import { widgetById, withChrome } from '../../src/widgets'
import { dot480 } from '../../src/engine/theme/tokens'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { FILLS, findLoop, frameSig, loopSource, planWall, rolesToTokens, wallSource, wallTheme, type WallCard } from '../../src/components/wallpaper/wall'
import { MAX_AREA, MAX_SIDE, MIN_SIDE, SIZES, customSize, gifSize } from '../../src/components/wallpaper/sizes'
import { ACCENT_SPECS, customCss, generate, generateHue } from '../../src/site/theme/accents'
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
    const native = card.grid.pitch ?? dot480.gridPx, p = planWall(card.grid, native, s, f), src = wallSource(card, dot480, p), dots = src.frame(1.3)
    const where = `${id}@${s.id}/${f}`
    if (src.width !== s.w || src.height !== s.h) bad.push(`${where}: ${src.width}×${src.height}`)
    if (!Number.isInteger(p.pitch) || p.pitch < 1) bad.push(`${where}: pitch ${p.pitch}`)
    // the card fits inside its share and sits in the middle (to a pixel)
    const cw = p.cols * p.pitch, ch = p.rows * p.pitch
    if (cw > s.w * f + 1e-9 || ch > s.h * f + 1e-9 || Math.abs(p.x - (s.w - cw) / 2) > .5 || Math.abs(p.y - (s.h - ch) / 2) > .5) bad.push(`${where}: card at ${p.x},${p.y} ${cw}×${ch}`)
    // one lattice: every backdrop dot centre is a cell centre measured from the card's corner (the card's own lattice
    // layers and dot sites sit where the card puts them)
    const off = dots.slice(0, src.backdrop).find(d => [(d.x - p.x) / p.pitch - .5, (d.y - p.y) / p.pitch - .5].some(v => Math.abs(v - Math.round(v)) > 1e-6))
    if (off) bad.push(`${where}: dot off the lattice at ${off.x},${off.y}`)
    if (dots.some(d => d.x < -p.pitch / 2 || d.y < -p.pitch / 2 || d.x > s.w + p.pitch / 2 || d.y > s.h + p.pitch / 2)) bad.push(`${where}: a dot past the edge`)
  }
  assert('wallpaper: every size preset renders at exactly its size, the card centred in its share, all dots on one whole-px lattice', !bad.length, bad.slice(0, 4).join('; '))
  {
    const card = cards[0][1], native = card.grid.pitch ?? 4, p = planWall(card.grid, native, SIZES[0], FILLS.m), src = wallSource(card, dot480, p)
    const back = src.frame(0).slice(0, src.backdrop)
    const under = back.filter(d => d.x > p.x && d.x < p.x + p.cols * p.pitch && d.y > p.y && d.y < p.y + p.rows * p.pitch)
    // the card's own dots equal the card sampled at the wallpaper pitch, moved to its corner (nothing else touches them)
    const own = sampleLayers(card.layers({ t: 0, data: card.data }), { ...card.grid, pitch: p.pitch }, { ...card.style, sizeMin: card.style.sizeMin * p.k, sizeMax: card.style.sizeMax * p.k }, dot480)
    const moved = own.map(d => ({ ...d, x: d.x + p.x, y: d.y + p.y }))
    assert('wallpaper: the backdrop leaves the card\'s cells alone, and the card is its own sampler output at the new pitch', under.length === 0 && frameSig(src.frame(0).slice(back.length)) === frameSig(moved), `${under.length} under, ${own.length} card dots, pitch ${p.pitch}`)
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
  const seam = (src: ReturnType<typeof wallOf>, frames: number) => frameSig(src.frame(frames / fps)) === frameSig(src.frame(0)) && frameSig(src.frame(Math.round(frames / 3) / fps)) !== frameSig(src.frame(0))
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
