/**
 * The wallpaper maker's render path (#133). No React and no DOM, so the Node checks run it (scripts/verify/wallpaper.ts).
 *
 * A wallpaper is a new dot grid at the target size. The card keeps its own cell grid, so its text and glyphs stay on
 * their dots, and is sampled again at a pitch picked for the target (the engine's density lever: pitch × k, dot sizes
 * × k, as `DotWidget` does). The cells around it continue the card's empty dots to the edges, sampled on the same
 * pitch and lined up with the card's cells. Field → Grid Sampler → Renderer at the output size, never a scaled picture.
 */
import type { DotInstance, DotStyle, GridConfig, JointGeom, Layer, ThemeTokens } from '../../engine/types'
import { sampleField, sampleLayers } from '../../engine/sampler/gridSampler'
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
  cols: number; rows: number
  /** Backdrop cells: `left` + `cols` + right = `across`, `top` + `rows` + bottom = `down`. */
  left: number; top: number; across: number; down: number
}

export function planWall(grid: GridConfig, native: number, size: WallSize, fill: number): WallPlan {
  const fit = Math.min((size.w * fill) / (grid.cols * native), (size.h * fill) / (grid.rows * native))
  const pitch = Math.max(1, Math.floor(native * fit))
  const x = Math.round((size.w - grid.cols * pitch) / 2), y = Math.round((size.h - grid.rows * pitch) / 2)
  const left = Math.max(0, Math.ceil(x / pitch)), top = Math.max(0, Math.ceil(y / pitch))
  const right = Math.max(0, Math.ceil((size.w - x - grid.cols * pitch) / pitch)), bottom = Math.max(0, Math.ceil((size.h - y - grid.rows * pitch) / pitch))
  return { width: size.w, height: size.h, pitch, k: pitch / native, x, y, cols: grid.cols, rows: grid.rows, left, top, across: left + grid.cols + right, down: top + grid.rows + bottom }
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

/** The empty cells around the card: a field of 0 on the wallpaper grid, minus the cells the card covers. Never changes. */
function backdrop(p: WallPlan, style: DotStyle, theme: ThemeTokens): DotInstance[] {
  const dots = sampleField(() => 0, { cols: p.across, rows: p.down, pitch: p.pitch }, style, theme)
  const out = dots.filter(d => {
    const c = Math.floor(d.x / p.pitch), r = Math.floor(d.y / p.pitch)
    return c < p.left || c >= p.left + p.cols || r < p.top || r >= p.top + p.rows
  })
  return shift(out, p.x - p.left * p.pitch, p.y - p.top * p.pitch)
}

/** The wallpaper as a clip source (`recordClip`, `stillPNG` at scale 1 with no pad): dots in output px. A frame is the
 * `backdrop` dots first, then the card's. */
export function wallSource(card: WallCard, theme: ThemeTokens, p: WallPlan): ClipSource & { backdrop: number } {
  const style = scaledStyle(card.style, p.k), grid = { ...card.grid, pitch: p.pitch }
  const back = backdrop(p, style, theme)
  return {
    width: p.width, height: p.height, background: theme.surface, tones: themeTones(theme), backdrop: back.length,
    frame: t => back.concat(shift(sampleLayers(card.layers({ t, data: card.data }), grid, style, theme), p.x, p.y)),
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
