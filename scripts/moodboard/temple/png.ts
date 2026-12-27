import { deflateSync } from 'node:zlib'
import { writeFileSync } from 'node:fs'

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1)
  crcTable[n] = c >>> 0
}

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function chunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.allocUnsafe(12 + data.length)
  out.writeUInt32BE(data.length, 0)
  out.write(type, 4, 4, 'ascii')
  out.set(data, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
  return out
}

/** Encode RGB (3 bytes/px) buffer to a PNG file. */
export function writePngRgb(path: string, w: number, h: number, rgb: Uint8Array): void {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])
  const ihdr = Buffer.allocUnsafe(13)
  ihdr.writeUInt32BE(w, 0)
  ihdr.writeUInt32BE(h, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  ihdr[10] = 0
  ihdr[11] = 0
  ihdr[12] = 0

  const rowBytes = w * 3
  const raw = Buffer.allocUnsafe(h * (rowBytes + 1))
  for (let y = 0; y < h; y++) {
    const dst = y * (rowBytes + 1)
    raw[dst] = 1
    const src = y * rowBytes
    raw[dst + 1] = rgb[src]
    raw[dst + 2] = rgb[src + 1]
    raw[dst + 3] = rgb[src + 2]
    for (let x = 3; x < rowBytes; x++) {
      raw[dst + 1 + x] = (rgb[src + x] - rgb[src + x - 3]) & 0xff
    }
  }
  const idat = deflateSync(raw, { level: 6 })
  const png = Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))])
  writeFileSync(path, png)
}

/**
 * Exact fractional-coverage area downsample in linear light (zero integer-box moiré beat).
 * Accurately simulates how Chrome / iOS / X renders a 3200×1800 PNG at 380 px wide.
 */
export function downsampleRgb(src: Uint8Array, sw: number, sh: number, dw: number, dh: number): Uint8Array {
  const dst = new Uint8Array(dw * dh * 3)
  const s2l = new Float32Array(256)
  for (let i = 0; i < 256; i++) s2l[i] = Math.pow(i / 255, 2.2)

  const sxScale = sw / dw
  const syScale = sh / dh

  for (let y = 0; y < dh; y++) {
    const fy0 = y * syScale
    const fy1 = (y + 1) * syScale
    const iy0 = Math.floor(fy0)
    const iy1 = Math.min(sh - 1, Math.floor(fy1))

    for (let x = 0; x < dw; x++) {
      const fx0 = x * sxScale
      const fx1 = (x + 1) * sxScale
      const ix0 = Math.floor(fx0)
      const ix1 = Math.min(sw - 1, Math.floor(fx1))

      let r = 0, g = 0, b = 0, wSum = 0
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, fy1) - Math.max(sy, fy0)
        if (wy <= 0) continue
        const row = sy * sw
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, fx1) - Math.max(sx, fx0)
          if (wx <= 0) continue
          const w = wx * wy
          const i = (row + sx) * 3
          r += s2l[src[i]] * w
          g += s2l[src[i + 1]] * w
          b += s2l[src[i + 2]] * w
          wSum += w
        }
      }
      const inv = 1 / Math.max(1e-9, wSum)
      const o = (y * dw + x) * 3
      dst[o] = Math.min(255, Math.round(Math.pow(r * inv, 1 / 2.2) * 255))
      dst[o + 1] = Math.min(255, Math.round(Math.pow(g * inv, 1 / 2.2) * 255))
      dst[o + 2] = Math.min(255, Math.round(Math.pow(b * inv, 1 / 2.2) * 255))
    }
  }
  return dst
}

/** Crop a sub-rectangle out of an RGB buffer for 1:1 inspection. */
export function cropRgb(src: Uint8Array, sw: number, x0: number, y0: number, cw: number, ch: number): Uint8Array {
  const out = new Uint8Array(cw * ch * 3)
  for (let y = 0; y < ch; y++) {
    const s = ((y0 + y) * sw + x0) * 3
    out.set(src.subarray(s, s + cw * 3), y * cw * 3)
  }
  return out
}
