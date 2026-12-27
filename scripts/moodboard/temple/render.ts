import { resolve } from 'node:path'
import { blueNoise, BLUE_NOISE_SIZE } from '../../../src/engine/halftone/mask'
import { quantize } from '../../../src/engine/sampler/quantize'
import { bitmapFont, GLYPH_ADVANCE, GLYPH_H, GLYPH_W } from '../../../src/engine/fields/bitmapFont'
import { renderSanctuary, MAT_WATER, type SceneBuffers } from './scene'
import { writePngRgb, downsampleRgb, cropRgb } from './png'

// Dot/480 palette: near-black background, 5 perceptually calibrated monochrome dot states (including off),
// and ONE Signal Red (#FF3B30) accent.
// Each lit level's physical emitted light (dotArea * sRGB^2.2) matches (k/4)^2.2 -> exact perceptual [0, 0.25, 0.50, 0.75, 1.00]!
const BG_RGB: [number, number, number] = [7, 8, 9] // #070809
const RED_RGB: [number, number, number] = [255, 59, 48] // #FF3B30

export interface DotLevel {
  rgb: [number, number, number]
  /** Dot squircle radius as a fraction of cell pitch (0 = off). */
  radius: number
}

export const LEVELS: DotLevel[] = [
  { rgb: [7, 8, 9], radius: 0.0 },        // Level 0: OFF (pure obsidian black)
  { rgb: [74, 79, 88], radius: 0.345 },   // Level 1: Faint slate dot (~0.25 perceived)
  { rgb: [137, 143, 154], radius: 0.39 }, // Level 2: Mid cool grey dot (~0.50 perceived)
  { rgb: [193, 198, 206], radius: 0.43 }, // Level 3: Luminous silver dot (~0.75 perceived)
  { rgb: [244, 246, 248], radius: 0.465 },// Level 4: Peak Dot/480 white (#F4F6F8, 1.00 perceived)
]

const clamp01 = (x: number) => (x < 0 ? 0 : x > 1 ? 1 : x)
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a))
  return t * t * (3 - 2 * t)
}

/**
 * Compute per-dot edge-safe dither amplitude `amp[k] ∈ [0, 1]`.
 * Zeroes dither along true 3D geometric silhouettes (material boundaries, depth discontinuities,
 * crisp normal creases) and strong luminance edges, while preserving full void-and-cluster blue-noise
 * dither across smooth curved marble, billowing cloth, volumetric light shafts, smoke, and water.
 */
function computeEdgeSafeAmplitude(buf: SceneBuffers): Float32Array {
  const { w, h, lum, mat, depth, nx, ny, nz } = buf
  const rawEdge = new Float32Array(w * h)

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const m0 = mat[i]
      const d0 = depth[i]
      const n0x = nx[i], n0y = ny[i], n0z = nz[i]
      let e = 0

      const nbrs = [
        x > 0 ? i - 1 : i,
        x < w - 1 ? i + 1 : i,
        y > 0 ? i - w : i,
        y < h - 1 ? i + w : i,
      ]
      for (let q = 0; q < 4; q++) {
        const j = nbrs[q]
        if (j === i) continue
        if (mat[j] !== m0) {
          e = 1.0
          break
        }
        const d1 = depth[j]
        const relDepth = Math.abs(d0 - d1) / (Math.min(d0, d1) + 0.25)
        if (relDepth > 0.08) {
          e = Math.max(e, smoothstep(0.08, 0.18, relDepth))
        }
        if (m0 !== MAT_WATER) {
          const ndot = n0x * nx[j] + n0y * ny[j] + n0z * nz[j]
          if (ndot < 0.72) {
            e = Math.max(e, smoothstep(0.72, 0.42, ndot))
          }
        }
      }

      // Luminance gradient edge protection (keeps hard cast shadows & crisp specular rims sharp)
      const lx = lum[y * w + Math.min(w - 1, x + 1)] - lum[y * w + Math.max(0, x - 1)]
      const ly = lum[Math.min(h - 1, y + 1) * w + x] - lum[Math.max(0, y - 1) * w + x]
      const grad = Math.hypot(lx, ly) * 0.5
      e = Math.max(e, 0.90 * smoothstep(0.14, 0.30, grad))

      rawEdge[i] = e
    }
  }

  // Dilate hard geometric silhouette edges by 1 dot so blue-noise never fuzzes across an outline
  const amp = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      let e = rawEdge[i]
      if (e < 0.85) {
        const maxN = Math.max(
          x > 0 ? rawEdge[i - 1] : 0,
          x < w - 1 ? rawEdge[i + 1] : 0,
          y > 0 ? rawEdge[i - w] : 0,
          y < h - 1 ? rawEdge[i + w] : 0
        )
        if (maxN > 0.92) e = Math.max(e, 0.88)
      }
      amp[i] = 1.0 - clamp01(e)
    }
  }
  return amp
}

function drawBitmapLabel(
  levels: Uint8Array,
  redMask: Uint8Array,
  gridW: number,
  gridH: number,
  text: string,
  col0: number,
  row0: number,
  toneLevel: number
): void {
  const chars = [...text.toUpperCase()]
  let cx = col0
  for (const ch of chars) {
    const g = bitmapFont[ch] ?? bitmapFont[' ']
    for (let ry = 0; ry < GLYPH_H; ry++) {
      const y = row0 + ry
      if (y < 0 || y >= gridH) continue
      for (let rx = 0; rx < GLYPH_W; rx++) {
        const x = cx + rx
        if (x < 0 || x >= gridW) continue
        if (g[ry][rx]) {
          // 1-dot quiet halo around each stroke only (never cuts a boxy black sticker rectangle!)
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx, ny = y + dy
              if (nx >= 0 && nx < gridW && ny >= 0 && ny < gridH) {
                const nIdx = ny * gridW + nx
                if (levels[nIdx] > 1) levels[nIdx] = 0
              }
            }
          }
        }
      }
    }
    cx += GLYPH_ADVANCE
  }
  cx = col0
  for (const ch of chars) {
    const g = bitmapFont[ch] ?? bitmapFont[' ']
    for (let ry = 0; ry < GLYPH_H; ry++) {
      const y = row0 + ry
      if (y < 0 || y >= gridH) continue
      for (let rx = 0; rx < GLYPH_W; rx++) {
        const x = cx + rx
        if (x < 0 || x >= gridW) continue
        if (g[ry][rx]) {
          const idx = y * gridW + x
          levels[idx] = toneLevel
          redMask[idx] = 0
        }
      }
    }
    cx += GLYPH_ADVANCE
  }
}

export function quantizeSanctuaryFrame(
  buf: SceneBuffers,
  splitCol: number,
  bnTable: Float32Array,
  addLabels = true
): { levels: Uint8Array; redMask: Uint8Array } {
  const { w, h, lum, red } = buf
  const edgeAmp = computeEdgeSafeAmplitude(buf)
  const levels = new Uint8Array(w * h)
  const redMask = new Uint8Array(w * h)
  const bnMask = BLUE_NOISE_SIZE - 1

  for (let y = 0; y < h; y++) {
    const bnRow = (y & bnMask) * BLUE_NOISE_SIZE
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (red[i] > 0.5) {
        redMask[i] = 1
        levels[i] = 4
        continue
      }
      // Honest comparison: EXACT same source luminance `lum[i]`, EXACT same 5-step `quantize(..., 5)`.
      // Left of splitCol: amp = 0 (NO DITHER). Right of splitCol: amp = edgeAmp[i] (EDGE-SAFE BLUE NOISE).
      const s = lum[i]
      const amp = x < splitCol ? 0.0 : edgeAmp[i]
      const bn = bnTable[bnRow + (x & bnMask)]
      const qNorm = quantize(s + (amp * (bn - 0.5)) / 4, 5)
      levels[i] = Math.round(qNorm * 4)
    }
  }

  if (addLabels) {
    // Minimal, balanced gallery typography tucked cleanly into the pure obsidian corners
    const leftTop = 'NO DITHER'
    const rightTop = 'BLUE NOISE'
    const rightTopW = rightTop.length * GLYPH_ADVANCE - 1
    drawBitmapLabel(levels, redMask, w, h, leftTop, 8, 7, 3)
    drawBitmapLabel(levels, redMask, w, h, rightTop, w - 8 - rightTopW, 7, 3)

    const toneTag = '5 TONES'
    const toneW = toneTag.length * GLYPH_ADVANCE - 1
    drawBitmapLabel(levels, redMask, w, h, toneTag, 8, h - 14, 2)
    drawBitmapLabel(levels, redMask, w, h, toneTag, w - 8 - toneW, h - 14, 2)
  }

  return { levels, redMask }
}

export function rasterizeDotMatrix(
  gridW: number,
  gridH: number,
  pitch: number,
  levels: Uint8Array,
  redMask: Uint8Array,
  splitCol: number
): Uint8Array {
  const W = gridW * pitch
  const H = gridH * pitch
  const rgb = new Uint8Array(W * H * 3)

  for (let i = 0; i < W * H; i++) {
    rgb[i * 3] = BG_RGB[0]
    rgb[i * 3 + 1] = BG_RGB[1]
    rgb[i * 3 + 2] = BG_RGB[2]
  }

  const buildStamp = (radiusFrac: number): Float32Array => {
    const stamp = new Float32Array(pitch * pitch)
    if (radiusFrac <= 0) return stamp
    const r = radiusFrac * pitch
    const half = pitch * 0.5
    const nExp = 2.4
    const sub = 4
    const invSub2 = 1 / (sub * sub)
    for (let py = 0; py < pitch; py++) {
      for (let px = 0; px < pitch; px++) {
        let hit = 0
        for (let sy = 0; sy < sub; sy++) {
          const dy = Math.abs(py + (sy + 0.5) / sub - half) / r
          const dyN = Math.pow(dy, nExp)
          for (let sx = 0; sx < sub; sx++) {
            const dx = Math.abs(px + (sx + 0.5) / sub - half) / r
            if (Math.pow(dx, nExp) + dyN <= 1.0) hit++
          }
        }
        stamp[py * pitch + px] = hit * invSub2
      }
    }
    return stamp
  }

  const stamps = LEVELS.map((lv) => buildStamp(lv.radius))
  const redStamp = buildStamp(0.46)

  for (let gy = 0; gy < gridH; gy++) {
    const baseY = gy * pitch
    for (let gx = 0; gx < gridW; gx++) {
      const idx = gy * gridW + gx
      const isRed = redMask[idx] > 0
      const lv = levels[idx]
      if (!isRed && lv === 0) continue

      const stamp = isRed ? redStamp : stamps[lv]
      const col = isRed ? RED_RGB : LEVELS[lv].rgb
      const baseX = gx * pitch

      for (let py = 0; py < pitch; py++) {
        const rowOff = ((baseY + py) * W + baseX) * 3
        const sOff = py * pitch
        for (let px = 0; px < pitch; px++) {
          const cov = stamp[sOff + px]
          if (cov <= 0) continue
          const o = rowOff + px * 3
          rgb[o] = Math.round(BG_RGB[0] + (col[0] - BG_RGB[0]) * cov)
          rgb[o + 1] = Math.round(BG_RGB[1] + (col[1] - BG_RGB[1]) * cov)
          rgb[o + 2] = Math.round(BG_RGB[2] + (col[2] - BG_RGB[2]) * cov)
        }
      }
    }
  }

  // Crisp Signal Red (#FF3B30) vertical split hairline cleanly between dot columns
  if (splitCol > 0 && splitCol < gridW) {
    const sx = splitCol * pitch
    const halfW = pitch >= 8 ? 1 : 0
    for (let y = 0; y < H; y++) {
      const alpha = (y < pitch * 3 || y > H - pitch * 3) ? 0.96 : 0.70
      for (let dx = -halfW; dx <= 0; dx++) {
        const px = sx + dx
        if (px < 0 || px >= W) continue
        const o = (y * W + px) * 3
        rgb[o] = Math.round(rgb[o] * (1 - alpha) + RED_RGB[0] * alpha)
        rgb[o + 1] = Math.round(rgb[o + 1] * (1 - alpha) + RED_RGB[1] * alpha)
        rgb[o + 2] = Math.round(rgb[o + 2] * (1 - alpha) + RED_RGB[2] * alpha)
      }
    }
  }

  return rgb
}

const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('/render.ts')
if (isMain) {
  const t0 = performance.now()
  const GRID_W = 400
  const GRID_H = 225
  const PITCH = 8 // 3200×1800 exact!
  const SPLIT_COL = 200

  const bn = blueNoise()
  console.log(`Raymarching 3D sanctuary (${GRID_W}x${GRID_H} dots)...`)
  const buf = renderSanctuary(GRID_W, GRID_H, 0)
  console.log(`Raymarch done in ${((performance.now() - t0) / 1000).toFixed(2)}s`)

  // Diagnostic histogram of the 5 tones
  const { levels, redMask } = quantizeSanctuaryFrame(buf, SPLIT_COL, bn, true)
  const hist = [0, 0, 0, 0, 0]
  for (let i = 0; i < levels.length; i++) hist[levels[i]]++
  console.log('5-tone distribution:', hist.map((c, k) => `L${k}=${((c / levels.length) * 100).toFixed(1)}%`).join(' '))

  const rgb = rasterizeDotMatrix(GRID_W, GRID_H, PITCH, levels, redMask, SPLIT_COL)

  const outDir = resolve('scripts/moodboard/temple')
  const finalPath = resolve(outDir, 'final.png')
  writePngRgb(finalPath, GRID_W * PITCH, GRID_H * PITCH, rgb)
  console.log(`Wrote ${finalPath}`)

  const thumb = downsampleRgb(rgb, GRID_W * PITCH, GRID_H * PITCH, 380, 214)
  writePngRgb(resolve(outDir, 'preview-380.png'), 380, 214, thumb)

  // 1:1 crop right across the marble sphere, silk veil fold, astrolabe ring, and Signal Red core orb
  const crop = cropRgb(rgb, GRID_W * PITCH, 1180, 420, 1000, 720)
  writePngRgb(resolve(outDir, 'preview-crop.png'), 1000, 720, crop)

  console.log(`Total time: ${((performance.now() - t0) / 1000).toFixed(2)}s`)
}
