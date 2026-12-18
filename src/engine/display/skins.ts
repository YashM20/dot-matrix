/**
 * Display skins (WEB-PLAN C7): the physical display a board is shown on. A skin is a post-raster stage:
 * it changes the physics of the light (persistence, bloom, meshes), never the palette roles. VFD glows in the
 * theme's accent (the caller passes it in) and keeps the accent dots exact; the CRT's phosphor stays white and
 * Nixie's neon orange, by physics (docs/LAYOUT-THEME-PLAN.md §4, owner decision 4): the CRT passes every colour,
 * Nixie only a red accent (under another accent the tube is all neon).
 * Plain data here; the canvas stage is `stage.ts`.
 */
import type { SkinName } from './names'

export { SKIN_NAMES, SKINS, isSkinName, pickSkin, type SkinInfo, type SkinName } from './names'

/** Emissive tint for neutral light: [r, g, b] a white dot becomes (0..1, sRGB). The accent itself is kept. */
export type Phosphor = readonly [number, number, number]

export const SKIN_PHYSICS = {
  /** τ = phosphor decay (s), v′ = max(v, old·e^(−Δt/τ)); bloom = alpha per mip level (¼, ⅟₁₆); curvature k of the glass. */
  crt: { tau: .085, bloom: [.42, .24] as const, scanline: .42, curvature: .05, onS: .62 },
  /** `white` = how far the accent-tinted phosphor is lifted towards white (a white dot glows hotter than an accent dot). */
  vfd: { white: .3, bloom: [.55, .3] as const, mesh: .34, onS: .75 },
  nixie: { phosphor: [1, .5, .14] as Phosphor, bloom: [.7, .42, .26] as const, mesh: .3, onS: .85 },
} as const

/** The skin whose light is the theme accent (VFD phosphor); every other skin keeps a physical hue. */
export type AccentLit = 'vfd'
export const accentLit = (skin: SkinName): skin is AccentLit => skin === 'vfd'

/** '#RRGGBB' → sRGB 0..1. */
export const rgbOf = (hex: string): Phosphor => { const c = (i: number) => parseInt(hex.slice(i, i + 2), 16) / 255; return [c(1), c(3), c(5)] }

/**
 * The colour neutral light becomes on `skin`: VFD takes the accent's hue at full drive (max channel 1),
 * lifted a little towards white so a white dot reads hotter than an accent dot. (Nixie keeps `SKIN_PHYSICS.nixie.phosphor`.)
 */
export function skinPhosphor(skin: AccentLit, accent: Phosphor): Phosphor {
  const m = Math.max(accent[0], accent[1], accent[2], 1e-3), w = SKIN_PHYSICS[skin].white
  const lift = (c: number) => c / m + (1 - c / m) * w
  return [lift(accent[0]), lift(accent[1]), lift(accent[2])]
}

/**
 * feColorMatrix (sRGB) that sends neutral light to `phosphor` and passes `accent` through unchanged:
 * M·(1,1,1) = phosphor, M·accent = accent, with M = [accent phosphor]·pinv([accent 1]) (a colour between the
 * two lands between their images). Only for a phosphor of the accent's own hue (VFD): with a far hue
 * (Nixie's neon under a blue accent) the projection throws off-plane tones out of gamut. Without an accent
 * (or a grey one) the red column passes: M·(1,0,0) = (1,0,0), the Nixie matrix.
 */
export function phosphorMatrix(phosphor: Phosphor, accent?: Phosphor): number[] {
  const [pr, pg, pb] = phosphor
  if (accent) {
    const aa = accent[0] ** 2 + accent[1] ** 2 + accent[2] ** 2, sa = accent[0] + accent[1] + accent[2], det = 3 * aa - sa * sa
    if (det > 1e-6) {
      const u = accent.map(c => (3 * c - sa) / det), v = accent.map(c => (aa - sa * c) / det)
      const row = (i: number) => [0, 1, 2].map(j => accent[i] * u[j] + phosphor[i] * v[j])
      return [...row(0), 0, 0, ...row(1), 0, 0, ...row(2), 0, 0, 0, 0, 0, 1, 0]
    }
  }
  const hr = (pr - 1) / 2, hg = pg / 2, hb = pb / 2
  return [
    1, hr, hr, 0, 0,
    0, hg, hg, 0, 0,
    0, hb, hb, 0, 0,
    0, 0, 0, 1, 0,
  ]
}
/** Apply a 4×5 colour matrix to one sRGB colour (0..1): the CPU reference of the SVG filter. */
export function applyMatrix(m: number[], [r, g, b]: readonly [number, number, number]): [number, number, number] {
  const c = (i: number) => Math.max(0, Math.min(1, m[i] * r + m[i + 1] * g + m[i + 2] * b + m[i + 4]))
  return [c(0), c(5), c(10)]
}
