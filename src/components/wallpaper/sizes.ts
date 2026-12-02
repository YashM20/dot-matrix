/** The wallpaper maker's size presets (#133) and the custom size's limits. No DOM: the Node checks read these. */
import type { WallSize } from './wall'

export interface SizePreset extends WallSize { id: string; label: string; group: 'Phone' | 'Screen' }

/** Screen sizes in device pixels, portrait for phones. A video rounds an odd side up to even (4:2:0 needs it). */
export const SIZES: readonly SizePreset[] = [
  { id: 'iphone', label: 'iPhone 16', w: 1179, h: 2556, group: 'Phone' },
  { id: 'iphone-max', label: 'iPhone 16 Pro Max', w: 1320, h: 2868, group: 'Phone' },
  { id: 'pixel', label: 'Pixel 9', w: 1080, h: 2424, group: 'Phone' },
  { id: 'galaxy', label: 'Galaxy S25', w: 1080, h: 2340, group: 'Phone' },
  { id: '1080p', label: '1080p', w: 1920, h: 1080, group: 'Screen' },
  { id: '1440p', label: '1440p', w: 2560, h: 1440, group: 'Screen' },
  { id: '4k', label: '4K', w: 3840, h: 2160, group: 'Screen' },
]
export const CUSTOM = 'custom'

/** A custom side: 240 to 7680 px. */
export const MIN_SIDE = 240, MAX_SIDE = 7680
/** At most 4096 × 4096 px in all: the largest canvas iOS Safari draws. */
export const MAX_AREA = 4096 * 4096

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)
/** A typed custom size made safe: whole, even, each side in range, and shrunk to fit the area cap (aspect kept). */
export function customSize(w: unknown, h: unknown): WallSize {
  const side = (v: unknown, d: number) => {
    const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN
    return Number.isFinite(n) ? Math.min(MAX_SIDE, Math.max(MIN_SIDE, n)) : d
  }
  let a = side(w, 1920), b = side(h, 1080)
  const over = Math.sqrt((a * b) / MAX_AREA)
  if (over > 1) { a /= over; b /= over }
  // rounding to even can step back over the cap: shave one even step off each side until it fits
  let W = even(Math.max(MIN_SIDE, a)), H = even(Math.max(MIN_SIDE, b))
  while (W * H > MAX_AREA) { W -= 2; H -= 2 }
  return { w: W, h: H }
}

/** The size a preset id (or custom) stands for. */
export const sizeOf = (id: string, custom: WallSize): WallSize => SIZES.find(s => s.id === id) ?? customSize(custom.w, custom.h)

/** The GIF fallback is a smaller file: at most this many px on the long side. */
export const GIF_LONG_SIDE = 1080
export const gifSize = ({ w, h }: WallSize): WallSize => {
  const k = Math.min(1, GIF_LONG_SIDE / Math.max(w, h))
  return { w: even(w * k), h: even(h * k) }
}
