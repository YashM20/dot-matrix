/**
 * The wallpaper maker's render path (#133). No React and no DOM, so the Node checks run it (scripts/verify/wallpaper.ts).
 *
 * A wallpaper is a new dot grid at the target size. The card keeps its own cell grid, so its text and glyphs stay on
 * their dots, and is sampled again at a pitch picked for the target (the engine's density lever: pitch × k, dot sizes
 * × k, as `DotWidget` does). By default the backdrop is plain, the card's own surface colour, as on the page (#678).
 * With the dot grid on, an empty dot shows behind it on every cell of the wallpaper, the card's cells too, on the same
 * pitch and lined up with the card's cells (`emptyGrid`), so the image reads as one larger dot display. Field → Grid
 * Sampler → Renderer at the output size, never a scaled picture.
 */
import type { CellBounds, DotInstance, DotStyle, GridConfig, JointGeom, Layer, ThemeTokens } from '../../engine/types'
import { sampleField, sampleLayers } from '../../engine/sampler/gridSampler'
import { renderCanvas } from '../../engine/renderer/canvasRenderer'
import { dot480 } from '../../engine/theme/tokens'
import type { WidgetContext } from '../../widgets/types'
import type { ClipSource } from '../../export/record'
import { themeTones } from '../../export/source'
import { generateHue } from '../../site/theme/accents'
import { PAPER } from '../../site/theme/dots'
import { tokensOf } from '../../site/theme/tokens'
import type { AccentChoice, Scheme } from '../../site/theme/names'

/** What the maker draws: a card's layers, its own grid and dot style, and its data. */
export interface WallCard {
  layers: (ctx: WidgetContext) => Layer[]
  grid: GridConfig
  style: DotStyle
  data: Record<string, number>
}
export interface WallSize { w: number; h: number }

/** CARD SIZE: the share of the wallpaper's width or height the card may take (whichever runs out first). */
export const FILLS = { s: .5, m: .7, l: .9 } as const
export type Fill = keyof typeof FILLS

/** Where the card sits on the wallpaper grid, all in output px; `left` / `top` are the backdrop cells before the card. */
export interface WallPlan {
  width: number; height: number
  /** Output px per cell, a whole number so every dot sits on the pixel grid. */
  pitch: number
  /** `pitch` over the card's native pitch: dot sizes scale by it. */
  k: number
  /** The card's top left corner. */
  x: number; y: number
  /** Where the corner sits with no offset (centred: the card's box, or its lit cells with `lit`); `x - cx` is the offset. */
  cx: number; cy: number
  cols: number; rows: number
  /** Backdrop cells: `left` + `cols` + right = `across`, `top` + `rows` + bottom = `down`. */
  left: number; top: number; across: number; down: number
}

/**
 * Size and place picked in the maker (#680). `pitch` is the card's output px per cell (unset: the CARD SIZE quick
 * pick's), clamped to `pitchRange`. `dx` / `dy` move the card from its centred place, in output px: whole px, and whole
 * pitches with `snap` (DOT GRID on, so the backdrop's dots stay where they were). `lit` ([c0, r0, c1, r1] card cells)
 * centres those cells instead of the card's box (FIT CONTENT, with the label row left out).
 */
export interface WallPlace { pitch?: number; dx?: number; dy?: number; snap?: boolean; lit?: CellBounds }

/** The smallest card is a third of the largest that fits, and never under 3 px a dot (the 5 × 7 text stops reading). */
export const MIN_PITCH = 3
/** The pitches a card can take on a wallpaper: from the smallest legible to the largest that fits, whole px each. */
export function pitchRange(grid: GridConfig, size: WallSize): { min: number; max: number } {
  const max = Math.max(1, Math.floor(Math.min(size.w / grid.cols, size.h / grid.rows)))
  return { min: Math.min(max, Math.max(MIN_PITCH, Math.ceil(max / 3))), max }
}
/** The pitch of a CARD SIZE quick pick: the card takes `fill` of the width or height, whichever runs out first. */
export const fillPitch = (grid: GridConfig, native: number, size: WallSize, fill: number) =>
  Math.max(1, Math.floor(native * Math.min((size.w * fill) / (grid.cols * native), (size.h * fill) / (grid.rows * native))))

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))
/**
 * One side's corner: the centred place `c`, moved by `d`, whole px (whole pitches with `snap`), kept on the wallpaper
 * (`room` = wallpaper side − card side). The maker's drag preview and the committed plan both call this.
 */
export function placeAxis(c: number, d: number, room: number, pitch: number, snap: boolean): number {
  const at = clamp(Math.round(c), 0, Math.max(0, room))
  if (!snap) return clamp(at + Math.round(d), 0, Math.max(0, room))
  // whole pitches from the centred place, the furthest still inside (0 always is: `at` is inside)
  const n = clamp(Math.round(d / pitch), Math.ceil(-at / pitch), Math.floor((room - at) / pitch))
  return at + n * pitch
}

export function planWall(grid: GridConfig, native: number, size: WallSize, fill: number, place: WallPlace = {}): WallPlan {
  const range = pitchRange(grid, size)
  const pitch = place.pitch === undefined ? fillPitch(grid, native, size, fill) : clamp(Math.round(place.pitch), range.min, range.max)
  const cw = grid.cols * pitch, ch = grid.rows * pitch, lit = place.lit
  // centred: the card's box, or the middle of its lit cells
  const cx = Math.round(lit ? size.w / 2 - ((lit[0] + lit[2] + 1) / 2) * pitch : (size.w - cw) / 2)
  const cy = Math.round(lit ? size.h / 2 - ((lit[1] + lit[3] + 1) / 2) * pitch : (size.h - ch) / 2)
  const x = placeAxis(cx, place.dx ?? 0, size.w - cw, pitch, !!place.snap), y = placeAxis(cy, place.dy ?? 0, size.h - ch, pitch, !!place.snap)
  const left = Math.max(0, Math.ceil(x / pitch)), top = Math.max(0, Math.ceil(y / pitch))
  const right = Math.max(0, Math.ceil((size.w - x - cw) / pitch)), bottom = Math.max(0, Math.ceil((size.h - y - ch) / pitch))
  return {
    width: size.w, height: size.h, pitch, k: pitch / native, x, y, cx: clamp(cx, 0, Math.max(0, size.w - cw)), cy: clamp(cy, 0, Math.max(0, size.h - ch)),
    cols: grid.cols, rows: grid.rows, left, top, across: left + grid.cols + right, down: top + grid.rows + bottom,
  }
}

/** The card's layers as the wallpaper draws them: with LABEL off, every layer tagged as the label row goes (#680). */
export const wallLayers = (card: WallCard, label: boolean) => (ctx: WidgetContext): Layer[] => {
  const ls = card.layers(ctx)
  return label ? ls : ls.filter(l => l.part !== 'label')
}

/** The card cells its dots light at t = 0 on its own grid ([c0, r0, c1, r1]), for FIT CONTENT; none lit: undefined. */
export function litCells(card: WallCard, theme: ThemeTokens, label: boolean): CellBounds | undefined {
  const P = card.grid.pitch ?? theme.gridPx, b: CellBounds = [Infinity, Infinity, -Infinity, -Infinity]
  for (const d of sampleLayers(wallLayers(card, label)({ t: 0, data: card.data, pure: true }), card.grid, card.style, theme)) {
    if (!(d.opacity > .05) || d.r < .25) continue
    const c = Math.floor(d.x / P), r = Math.floor(d.y / P)
    b[0] = Math.min(b[0], c); b[1] = Math.min(b[1], r); b[2] = Math.max(b[2], c); b[3] = Math.max(b[3], r)
  }
  return b[0] <= b[2] ? [clamp(b[0], 0, card.grid.cols - 1), clamp(b[1], 0, card.grid.rows - 1), clamp(b[2], 0, card.grid.cols - 1), clamp(b[3], 0, card.grid.rows - 1)] : undefined
}

/** The card's dot style at `k` × its pitch: radii are px tuned for the native pitch (as `cardLook` in DotWidget). */
export const scaledStyle = (s: DotStyle, k: number): DotStyle => ({ ...s, sizeMin: s.sizeMin * k, sizeMax: s.sizeMax * k })

/** Dots moved by (dx, dy). A joined square's geometry moves too (one copy per layer's shared object). */
function shift(dots: DotInstance[], dx: number, dy: number): DotInstance[] {
  const moved = new Map<JointGeom, JointGeom>()
  return dots.map(d => {
    if (!d.joint) return { ...d, x: d.x + dx, y: d.y + dy }
    let j = moved.get(d.joint)
    if (!j) moved.set(d.joint, j = { ...d.joint, ...(d.joint.ox !== undefined && { ox: d.joint.ox + dx }), ...(d.joint.oy !== undefined && { oy: d.joint.oy + dy }) })
    return { ...d, x: d.x + dx, y: d.y + dy, joint: j }
  })
}

/**
 * The empty dot's size: the card's lowest quantized step (5 steps if it has none) whose radius is at least `EMPTY_R`
 * of the pitch. A value-0 dot is a hairline at 0 opacity, which left the backdrop blank; this one shows, on the card's
 * own size ladder.
 */
export const EMPTY_R = .15
export function emptyLevel(s: DotStyle, native: number): number {
  const steps = s.quantizeSteps && s.quantizeSteps >= 2 ? s.quantizeSteps : 5
  for (let i = 1; i < steps; i++) {
    const v = i / (steps - 1), e = s.sizeCurve ? s.sizeCurve(v) : v
    if (s.sizeMin + (s.sizeMax - s.sizeMin) * e >= EMPTY_R * native) return v
  }
  return 1
}

/**
 * The empty grid: one dot per wallpaper cell, card cells too, in `dotFaint` (the site's off-dot tone, DESIGN.md Dot
 * Faint) at full opacity, so the whole wallpaper reads as one dot display. `out` is the cells around the card, `inner`
 * the card's own cells by index (row × cols + col), `dot` one cell's dot at its cell's corner + pitch / 2. Never changes.
 */
function emptyGrid(p: WallPlan, card: DotStyle, native: number, theme: ThemeTokens) {
  const look: DotStyle = { ...scaledStyle(card, p.k), opacityMode: 'constant', jitter: 0 }, faint = theme.dotFaint ?? theme.dotIdle, level = emptyLevel(card, native)
  const ox = p.x - p.left * p.pitch, oy = p.y - p.top * p.pitch
  const dots = shift(sampleField(() => level, { cols: p.across, rows: p.down, pitch: p.pitch }, look, theme, () => faint), ox, oy)
  const out: DotInstance[] = [], inner: DotInstance[] = new Array(p.cols * p.rows)
  for (const d of dots) {
    const c = Math.floor((d.x - p.x) / p.pitch), r = Math.floor((d.y - p.y) / p.pitch)
    if (c < 0 || c >= p.cols || r < 0 || r >= p.rows) out.push(d); else inner[r * p.cols + c] = d
  }
  return { out, inner, ox, oy, dot: { ...dots[0], x: p.pitch / 2, y: p.pitch / 2 } }
}

/** The card cells under a big card dot (a coarse lattice or a dot site wider than a cell), by index: their empty dot
 * stays off, so a translucent big dot never shows the fine grid through it. */
function underBig(p: WallPlan, card: readonly DotInstance[]): number[] {
  const out = new Set<number>(), P = p.pitch
  for (const d of card) {
    if (d.r <= P / 2 || !(d.opacity > 0)) continue
    const c0 = Math.max(0, Math.ceil((d.x - p.x - d.r) / P - .5)), c1 = Math.min(p.cols - 1, Math.floor((d.x - p.x + d.r) / P - .5))
    const r0 = Math.max(0, Math.ceil((d.y - p.y - d.r) / P - .5)), r1 = Math.min(p.rows - 1, Math.floor((d.y - p.y + d.r) / P - .5))
    for (let r = r0; r <= r1; r++) for (let c = c0; c <= c1; c++) {
      if (Math.hypot(p.x + (c + .5) * P - d.x, p.y + (r + .5) * P - d.y) <= d.r) out.add(r * p.cols + c)
    }
  }
  return [...out]
}

/** A frame's two parts as dots: the empty grid the wallpaper shows (behind) and the card's dots. */
export interface WallFrame { back: DotInstance[]; card: DotInstance[] }

/**
 * What sits behind the card: `grid` draws the empty dot grid (the maker's DOT GRID option); off, the plain surface.
 * `label` false leaves out the card's label row (the maker's LABEL option, #680); unset keeps it.
 */
export interface WallLook { grid: boolean; label?: boolean }

/**
 * The wallpaper as a clip source (`recordClip`, `stillPNG` at scale 1 with no pad): dots in output px, on the card's
 * surface. Grid off: the card's dots and nothing else. Grid on: the empty grid never changes, so it is drawn as a
 * pattern (`underlay`: one cell's sampled dot, tiled on the lattice) instead of 100 000 dots a frame; a frame is then
 * surface dots over the empty dots under a big card dot, and the card's dots. `parts` gives the same picture as dots,
 * for the checks.
 */
export function wallSource(card: WallCard, theme: ThemeTokens, p: WallPlan, look: WallLook = { grid: true }): ClipSource & { parts: (t: number) => WallFrame } {
  const style = scaledStyle(card.style, p.k), grid = { ...card.grid, pitch: p.pitch }
  const layers = wallLayers(card, look.label ?? true)
  const own = (t: number) => shift(sampleLayers(layers({ t, data: card.data, pure: true }), grid, style, theme), p.x, p.y)
  if (!look.grid) return { width: p.width, height: p.height, background: theme.surface, tones: themeTones(theme), parts: t => ({ back: [], card: own(t) }), frame: own }
  const empty = emptyGrid(p, card.style, card.grid.pitch ?? theme.gridPx, theme)
  // a cleared cell: the surface over its empty dot, half a pixel wider for the dot's soft edge
  const clear = (i: number): DotInstance => ({ ...empty.inner[i], r: empty.inner[i].r + .5, color: theme.surface })
  const patterns = new WeakMap<object, CanvasPattern | null>()
  let tile: HTMLCanvasElement | OffscreenCanvas | undefined
  return {
    width: p.width, height: p.height, background: theme.surface, tones: themeTones(theme),
    parts: t => {
      const dots = own(t), off = new Set(underBig(p, dots))
      return { back: empty.out.concat(empty.inner.filter((_, i) => !off.has(i))), card: dots }
    },
    frame: t => { const dots = own(t); return underBig(p, dots).map(clear).concat(dots) },
    underlay(ctx) {
      if (!tile) {
        tile = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(p.pitch, p.pitch) : Object.assign(document.createElement('canvas'), { width: p.pitch, height: p.pitch })
        renderCanvas(tile.getContext('2d') as CanvasRenderingContext2D, [empty.dot])
      }
      if (!patterns.has(ctx)) patterns.set(ctx, ctx.createPattern(tile, 'repeat'))
      const pat = patterns.get(ctx)
      if (!pat) return
      ctx.save(); ctx.translate(empty.ox, empty.oy); ctx.fillStyle = pat; ctx.fillRect(0, 0, p.across * p.pitch, p.down * p.pitch); ctx.restore()
    },
  }
}

/**
 * Engine tokens for a scheme and accent: a preset from the generated table (`tokensOf`), or a custom hue run through
 * the same generator the site's custom accent uses (`generateHue`), mapped as `themeTokens()` reads the theme CSS.
 */
export function wallTheme(scheme: Scheme, accent: AccentChoice, hue = 0): ThemeTokens {
  if (accent !== 'custom') return tokensOf(scheme, accent)
  return { ...(scheme === 'dark' ? dot480 : PAPER), ...rolesToTokens(generateHue(scheme, hue).roles) }
}
/** Theme roles → engine tokens (theme.ts `VARS`: the CSS variable each token is read from). */
export const rolesToTokens = (r: ReturnType<typeof generateHue>['roles']): Partial<ThemeTokens> => ({
  bg: r.bg, surface: r.surface, surfaceRaised: r.raised, hairline: r.line, dotIdle: r['dot-idle'], dotMid: r['dot-mid'], dotFaint: r['dot-faint'],
  value: r.value, dotActive: r.red, dotActiveDim: r['red-dim'],
})

/** A frame's fingerprint: every dot's place, size, opacity and colour, rounded past float noise. */
export function frameSig(dots: readonly DotInstance[]): string {
  let h = 0x811c9dc5
  const mix = (n: number) => { h = Math.imul(h ^ n, 0x01000193) }
  for (const d of dots) {
    mix(Math.round(d.x * 4)); mix(Math.round(d.y * 4)); mix(Math.round(d.r * 100)); mix(Math.round(d.opacity * 100))
    for (let i = 0; i < d.color.length; i++) mix(d.color.charCodeAt(i))
  }
  return `${dots.length}:${h >>> 0}`
}

/**
 * A video's length: `frames` at the clip's fps. `exact`: a whole number of the card's own loops (`period` frames each).
 * `bounce`: the card never repeats, so the clip plays forward and then back, which loops too. `still`: nothing moves.
 */
export interface Loop { frames: number; period: number; exact: boolean; bounce: boolean; still: boolean }
export interface LoopOptions { fps: number; maxSeconds?: number; minSeconds?: number; bounceSeconds?: number; budgetMs?: number }
const tick = () => new Promise<void>(r => setTimeout(r, 0))
/** How long the maker looks for a loop; how much of a loop must be seen repeating; how far a bounce clip runs forward. */
export const LOOP_SEARCH_S = 24, LOOP_SEEN_S = 4, BOUNCE_S = 3

/**
 * The card's loop, read off its frames: the shortest period `n` (in frames) after which every frame seen so far
 * repeats, seen repeating for a whole period or `LOOP_SEEN_S`, whichever is shorter (a shorter look took a long loop
 * for a short one). Repeated until the clip lasts `minSeconds`, so the clip is always a whole number of loops. A card
 * that never repeats within `maxSeconds` (noise, a simulation) bounces: `bounceSeconds` forward, then back to the start.
 */
export async function findLoop(frame: (t: number) => readonly DotInstance[], o: LoopOptions): Promise<Loop> {
  const { fps, maxSeconds = LOOP_SEARCH_S, minSeconds = 2, bounceSeconds = BOUNCE_S, budgetMs = 5000 } = o
  const maxN = Math.round(maxSeconds * fps), sigs: string[] = [], t0 = performance.now()
  for (let i = 0; i <= maxN + 2; i++) {
    sigs.push(frameSig(frame(i / fps)))
    if (i % 12 === 11) { if (performance.now() - t0 > budgetMs) break; await tick() }
  }
  if (sigs.every(s => s === sigs[0])) return { frames: 1, period: 1, exact: true, bounce: false, still: true }
  const seen = (n: number) => Math.max(3, Math.min(n, Math.round(LOOP_SEEN_S * fps)))
  for (let n = 1; n + seen(n) <= sigs.length; n++) {
    let ok = true
    for (let j = 0; ok && n + j < sigs.length; j++) ok = sigs[j] === sigs[n + j]
    if (ok) return { frames: n * Math.ceil((minSeconds * fps) / n), period: n, exact: true, bounce: false, still: false }
  }
  const frames = 2 * Math.round(bounceSeconds * fps) - 2
  return { frames, period: frames, exact: false, bounce: true, still: false }
}

/** The clip's own time at `t`: as is, or for a bounce, forward for half the clip and back for the rest (frame i ↔ frames − i). */
export function loopTime(l: Loop, fps: number, t: number): number {
  if (!l.bounce) return t
  const i = Math.round(t * fps), half = l.frames / 2
  return (i <= half ? i : l.frames - i) / fps
}
/** A clip source that plays `l`: frame `l.frames` is frame 0 again, so the video loops without a jump. */
export const loopSource = (src: ClipSource, l: Loop, fps: number): ClipSource => (l.bounce ? { ...src, frame: t => src.frame(loopTime(l, fps, t)) } : src)
