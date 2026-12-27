import { spawn } from 'node:child_process'
import { statSync } from 'node:fs'
import { resolve } from 'node:path'
import { blueNoise } from '../../../src/engine/halftone/mask'
import { renderSanctuary } from './scene'
import { quantizeSanctuaryFrame, rasterizeDotMatrix } from './render'

const FFMPEG = process.env.FFMPEG ?? 'ffmpeg'
const RED_RGB: [number, number, number] = [255, 59, 48] // #FF3B30

const smoothstep = (x: number) => {
  const t = Math.max(0, Math.min(1, x))
  return t * t * (3 - 2 * t)
}

/**
 * Seamless 8-second wipe curve starting & ending at 0.50 (so Frame 0 is already the iconic 50/50 split!):
 * 0.00..0.12 hold 0.50 -> 0.12..0.36 sweep to 0.08 (full blue-noise glory) -> 0.36..0.52 hold 0.08
 * -> 0.52..0.78 sweep to 0.92 (expose harsh 5-tone contour stripes) -> 0.78..0.88 hold 0.92
 * -> 0.88..1.00 glide back to 0.50 (exact seamless loop!).
 */
function splitFractionAt(u: number): number {
  if (u < 0.12) return 0.50
  if (u < 0.36) return 0.50 + (0.08 - 0.50) * smoothstep((u - 0.12) / 0.24)
  if (u < 0.52) return 0.08
  if (u < 0.78) return 0.08 + (0.92 - 0.08) * smoothstep((u - 0.52) / 0.26)
  if (u < 0.88) return 0.92
  return 0.92 + (0.50 - 0.92) * smoothstep((u - 0.88) / 0.12)
}

async function main(): Promise<void> {
  const t0 = performance.now()
  const GRID_W = 384
  const GRID_H = 216
  const PITCH = 5 // Exact 1920×1080!
  const W = GRID_W * PITCH
  const H = GRID_H * PITCH
  const FPS = 30
  const DURATION_S = 8
  const TOTAL_FRAMES = FPS * DURATION_S // 240 frames

  const bn = blueNoise()
  console.log(`Raymarching 3D sanctuary for video (${GRID_W}x${GRID_H} dots -> ${W}x${H})...`)
  const buf = renderSanctuary(GRID_W, GRID_H, 0)
  console.log(`Raymarch done in ${((performance.now() - t0) / 1000).toFixed(2)}s`)

  // Pre-rasterize exact full NO-DITHER frame and exact full EDGE-SAFE BLUE-NOISE frame (with matching corner labels)
  const leftQ = quantizeSanctuaryFrame(buf, GRID_W, bn, true) // all columns < GRID_W => NO DITHER
  const rightQ = quantizeSanctuaryFrame(buf, 0, bn, true)     // all columns >= 0 => EDGE-SAFE BLUE NOISE
  const leftRgb = rasterizeDotMatrix(GRID_W, GRID_H, PITCH, leftQ.levels, leftQ.redMask, -1)
  const rightRgb = rasterizeDotMatrix(GRID_W, GRID_H, PITCH, rightQ.levels, rightQ.redMask, -1)

  const outPath = resolve('scripts/moodboard/temple/final.mp4')
  const ff = spawn(FFMPEG, [
    '-y',
    '-f', 'rawvideo',
    '-vcodec', 'rawvideo',
    '-pix_fmt', 'rgb24',
    '-s', `${W}x${H}`,
    '-r', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-profile:v', 'high',
    '-crf', '16',
    '-preset', 'medium',
    '-movflags', '+faststart',
    outPath,
  ], { stdio: ['pipe', 'ignore', 'pipe'] })

  let stderr = ''
  ff.stderr.on('data', (chunk: Buffer) => { stderr += chunk.toString() })

  const frameBuf = Buffer.allocUnsafe(W * H * 3)
  const rowBytes = W * 3

  for (let f = 0; f < TOTAL_FRAMES; f++) {
    const u = f / TOTAL_FRAMES
    const splitCol = Math.round(splitFractionAt(u) * GRID_W)
    const splitPx = splitCol * PITCH
    const leftBytes = splitPx * 3

    for (let y = 0; y < H; y++) {
      const off = y * rowBytes
      if (leftBytes > 0) frameBuf.set(leftRgb.subarray(off, off + leftBytes), off)
      if (leftBytes < rowBytes) frameBuf.set(rightRgb.subarray(off + leftBytes, off + rowBytes), off + leftBytes)

      // Razor-thin Signal Red (#FF3B30) vertical wipe hairline cleanly between dot columns
      if (splitPx > 0 && splitPx < W) {
        const alpha = (y < PITCH * 3 || y > H - PITCH * 3) ? 0.96 : 0.72
        for (let dx = -1; dx <= 0; dx++) {
          const px = splitPx + dx
          if (px < 0 || px >= W) continue
          const o = off + px * 3
          frameBuf[o] = Math.round(frameBuf[o] * (1 - alpha) + RED_RGB[0] * alpha)
          frameBuf[o + 1] = Math.round(frameBuf[o + 1] * (1 - alpha) + RED_RGB[1] * alpha)
          frameBuf[o + 2] = Math.round(frameBuf[o + 2] * (1 - alpha) + RED_RGB[2] * alpha)
        }
      }
    }

    if (!ff.stdin.write(frameBuf)) {
      await new Promise<void>((res) => ff.stdin.once('drain', res))
    }
  }

  ff.stdin.end()
  const code = await new Promise<number | null>((res) => ff.on('close', res))
  if (code !== 0) {
    console.error(stderr)
    process.exit(1)
  }

  const sizeMB = statSync(outPath).size / (1024 * 1024)
  console.log(`Wrote ${outPath} (${W}x${H}, ${DURATION_S}s @ ${FPS}fps, ${sizeMB.toFixed(2)} MB) in ${((performance.now() - t0) / 1000).toFixed(2)}s`)
}

main()
