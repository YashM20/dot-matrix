/**
 * PNG in and out, and the card diff for `./browsers.ts` (#590): no dependencies, Node built-ins only.
 * `decodePng` reads the 8-bit, non-interlaced PNGs browsers write for screenshots (grey, RGB, palette, grey + alpha,
 * RGBA; every row filter) into RGBA. `compareShots` holds two shots of one card against each other with a tolerance
 * for anti-aliasing: both are box-blurred first, so an edge that moved by a fraction of a pixel stays under the
 * threshold while a missing, moved or recoloured dot does not. `selfTest` checks both on synthetic images.
 */
import { deflateSync, inflateSync } from 'node:zlib'

export interface Img { w: number; h: number; /** RGBA, 4 bytes a pixel */ data: Uint8Array }

const SIG = [137, 80, 78, 71, 13, 10, 26, 10]
const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }

export function decodePng(buf: Uint8Array): Img {
  if (!SIG.every((v, i) => buf[i] === v)) throw new Error('not a PNG')
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength), idat: Uint8Array[] = []
  let o = 8, w = 0, h = 0, depth = 0, type = 0, interlace = 0, plte: Uint8Array | null = null, trns: Uint8Array | null = null
  while (o + 8 <= buf.length) {
    const len = dv.getUint32(o), name = String.fromCharCode(...buf.subarray(o + 4, o + 8)), body = buf.subarray(o + 8, o + 8 + len)
    if (name === 'IHDR') { w = dv.getUint32(o + 8); h = dv.getUint32(o + 12); depth = body[8]; type = body[9]; interlace = body[12] }
    else if (name === 'PLTE') plte = body
    else if (name === 'tRNS') trns = body
    else if (name === 'IDAT') idat.push(body)
    else if (name === 'IEND') break
    o += 12 + len
  }
  const ch = CHANNELS[type]
  if (depth !== 8 || !ch || interlace !== 0) throw new Error(`PNG not supported: bit depth ${depth}, colour type ${type}, interlace ${interlace}`)
  if (type === 3 && !plte) throw new Error('palette PNG without PLTE')
  const raw = inflateSync(Buffer.concat(idat)), stride = w * ch, px = new Uint8Array(stride * h)
  if (raw.length < (stride + 1) * h) throw new Error(`PNG data short: ${raw.length} < ${(stride + 1) * h}`)
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], src = y * (stride + 1) + 1, row = y * stride, up = row - stride
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[row + x - ch] : 0, b = y ? px[up + x] : 0, c = x >= ch && y ? px[up + x - ch] : 0
      let p: number
      if (f === 0) p = 0
      else if (f === 1) p = a
      else if (f === 2) p = b
      else if (f === 3) p = (a + b) >> 1
      else if (f === 4) { const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c); p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
      else throw new Error(`PNG row filter ${f} at row ${y}`)
      px[row + x] = (raw[src + x] + p) & 255
    }
  }
  const data = new Uint8Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const s = i * ch, d = i * 4
    if (type === 6) { data[d] = px[s]; data[d + 1] = px[s + 1]; data[d + 2] = px[s + 2]; data[d + 3] = px[s + 3] }
    else if (type === 2) { data[d] = px[s]; data[d + 1] = px[s + 1]; data[d + 2] = px[s + 2]; data[d + 3] = 255 }
    else if (type === 3) { const k = px[s]; data[d] = plte![k * 3]; data[d + 1] = plte![k * 3 + 1]; data[d + 2] = plte![k * 3 + 2]; data[d + 3] = trns && k < trns.length ? trns[k] : 255 }
    else { data[d] = data[d + 1] = data[d + 2] = px[s]; data[d + 3] = type === 4 ? px[s + 1] : 255 }
  }
  return { w, h, data }
}

const CRC = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function chunk(name: string, body: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + body.length)
  out.writeUInt32BE(body.length, 0); out.write(name, 4, 'latin1'); out.set(body, 8)
  out.writeUInt32BE(crc32(out.subarray(4, 8 + body.length)), 8 + body.length)
  return out
}

/** RGBA → PNG (colour type 6). `filterOf(y)` picks each row's filter (0 to 4); the self-test uses it to cover them all. */
export function encodePng(img: Img, filterOf: (y: number) => number = () => 0): Buffer {
  const { w, h, data } = img, stride = w * 4, raw = Buffer.alloc((stride + 1) * h)
  for (let y = 0; y < h; y++) {
    const f = filterOf(y) % 5, row = y * stride
    raw[y * (stride + 1)] = f
    for (let x = 0; x < stride; x++) {
      const a = x >= 4 ? data[row + x - 4] : 0, b = y ? data[row - stride + x] : 0, c = x >= 4 && y ? data[row - stride + x - 4] : 0
      const q = a + b - c, pa = Math.abs(q - a), pb = Math.abs(q - b), pc = Math.abs(q - c)
      const p = f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : f === 4 ? (pa <= pb && pa <= pc ? a : pb <= pc ? b : c) : 0
      raw[y * (stride + 1) + 1 + x] = (data[row + x] - p) & 255
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr.set([8, 6, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from(SIG), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))])
}

export interface Tolerance {
  /** Box blur radius in device px, applied to both shots before they are compared. */
  blur: number
  /** A pixel differs when a channel differs by more than this after the blur (0 to 255). */
  pixel: number
  /** The card fails when more than this % of its pixels differ... */
  pct: number
  /** ...or when one tile (`tile` device px square) has more than this share of its pixels differing. */
  tileShare: number
  tile: number
  /** The two surfaces may differ in size by this many device px (layout rounding); more fails. */
  size: number
}
export const toleranceFor = (dpr: number): Tolerance => ({ blur: Math.max(1, Math.round(dpr / 2)), pixel: 48, pct: .5, tileShare: .5, tile: Math.max(6, Math.round(4 * dpr)), size: 2 })

export interface Diff { w: number; h: number; sizeDelta: number; mean: number; max: number; badPct: number; worstTile: number; fail: boolean; why: string; diff: Img }

function blurred(img: Img, w: number, h: number, r: number): Float32Array {
  const src = new Float32Array(w * h * 3), tmp = new Float32Array(w * h * 3), out = new Float32Array(w * h * 3)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) src[(y * w + x) * 3 + k] = img.data[(y * img.w + x) * 4 + k]
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) {
      let s = 0, n = 0
      for (let d = -r; d <= r; d++) {
        const xx = horizontal ? x + d : x, yy = horizontal ? y : y + d
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue
        s += from[(yy * w + xx) * 3 + k]; n++
      }
      to[(y * w + x) * 3 + k] = s / n
    }
  }
  pass(src, tmp, true); pass(tmp, out, false)
  return out
}

/** `a` (the SVG card) against `b` (the same card on canvas), cropped to their common size. */
export function compareShots(a: Img, b: Img, t: Tolerance): Diff {
  const w = Math.min(a.w, b.w), h = Math.min(a.h, b.h), sizeDelta = Math.max(Math.abs(a.w - b.w), Math.abs(a.h - b.h))
  const A = blurred(a, w, h, t.blur), B = blurred(b, w, h, t.blur), diff: Img = { w, h, data: new Uint8Array(w * h * 4) }
  // half-tile cells; a tile is any 2×2 block of cells, so a dot that straddles a tile edge still fills one tile
  const c = Math.max(1, Math.ceil(t.tile / 2)), tw = Math.ceil(w / c), th = Math.ceil(h / c), tileBad = new Uint32Array(tw * th), tileN = new Uint32Array(tw * th)
  let sum = 0, max = 0, bad = 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x
    let d = 0
    for (let k = 0; k < 3; k++) d = Math.max(d, Math.abs(A[i * 3 + k] - B[i * 3 + k]))
    sum += d; max = Math.max(max, d)
    const ti = Math.floor(y / c) * tw + Math.floor(x / c)
    tileN[ti]++
    if (d > t.pixel) { bad++; tileBad[ti]++ }
    const v = Math.min(255, Math.round(d * 4)), over = d > t.pixel
    diff.data.set(over ? [255, Math.max(0, 255 - v), 0, 255] : [v, v, v, 255], i * 4)
  }
  let worstTile = 0
  // a tile cut by the edge counts only when it holds at least half a tile, so a sliver can't fail the card alone
  for (let ty = 0; ty < Math.max(1, th - 1); ty++) for (let tx = 0; tx < Math.max(1, tw - 1); tx++) {
    let nb = 0, nn = 0
    for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (tx + dx < tw && ty + dy < th) { nb += tileBad[(ty + dy) * tw + tx + dx]; nn += tileN[(ty + dy) * tw + tx + dx] }
    if (nn * 2 >= 4 * c * c) worstTile = Math.max(worstTile, nb / nn)
  }
  const n = Math.max(1, w * h), badPct = bad / n * 100, mean = sum / n
  const why = sizeDelta > t.size ? `size ${a.w}x${a.h} vs ${b.w}x${b.h}` : badPct > t.pct ? `${badPct.toFixed(2)}% of pixels differ` : worstTile > t.tileShare ? `a ${t.tile} px tile is ${Math.round(worstTile * 100)}% different` : ''
  return { w, h, sizeDelta, mean: +mean.toFixed(3), max: Math.round(max), badPct: +badPct.toFixed(3), worstTile: +worstTile.toFixed(3), fail: !!why, why, diff }
}

/** Discs on a background (radius 6, pitch 16 device px: a small card dot at DPR 2), 4×4 supersampled; `skip` leaves one
 *  out, `dx` shifts them all. For the self-test. */
export function discs(w: number, h: number, o: { dx?: number; skip?: number; color?: number[] } = {}): Img {
  const data = new Uint8Array(w * h * 4), bg = [20, 20, 22], fg = o.color ?? [255, 110, 40], centres: number[][] = []
  for (let cy = 10; cy < h - 8; cy += 16) for (let cx = 10; cx < w - 8; cx += 16) centres.push([cx + (o.dx ?? 0), cy])
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let cover = 0
    for (const [k, [cx, cy]] of centres.entries()) {
      if (k === o.skip || Math.abs(x - cx) > 8 || Math.abs(y - cy) > 8) continue
      for (let sy = 0; sy < 4; sy++) for (let sx = 0; sx < 4; sx++) if ((x + (sx + .5) / 4 - cx) ** 2 + (y + (sy + .5) / 4 - cy) ** 2 <= 36) cover++
    }
    const a = Math.min(1, cover / 16)
    for (let k = 0; k < 3; k++) data[(y * w + x) * 4 + k] = Math.round(bg[k] + (fg[k] - bg[k]) * a)
    data[(y * w + x) * 4 + 3] = 255
  }
  return { w, h, data }
}

/** The decoder on every filter and colour type it meets, and the tolerance on cases it must pass and must fail. */
export function selfTest(dpr = 2): { name: string; ok: boolean; detail: string }[] {
  const out: { name: string; ok: boolean; detail: string }[] = [], t = toleranceFor(dpr)
  const base = discs(97, 61), same = (a: Img, b: Img) => a.w === b.w && a.h === b.h && a.data.every((v, i) => v === b.data[i])
  for (let f = 0; f <= 5; f++) {
    const png = encodePng(base, f === 5 ? y => y : () => f), back = decodePng(png)
    out.push({ name: `decode RGBA, row filter ${f === 5 ? 'mixed' : f}`, ok: same(base, back), detail: `${png.length} B` })
  }
  // RGB (type 2) and grey (type 0) through the same writer: drop channels by hand
  const rgb = Buffer.from(encodePng(base))
  const asType = (type: number, ch: number) => {
    const raw = Buffer.alloc((base.w * ch + 1) * base.h)
    for (let y = 0; y < base.h; y++) for (let x = 0; x < base.w; x++) for (let k = 0; k < ch; k++) raw[y * (base.w * ch + 1) + 1 + x * ch + k] = base.data[(y * base.w + x) * 4 + k]
    const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(base.w, 0); ihdr.writeUInt32BE(base.h, 4); ihdr.set([8, type, 0, 0, 0], 8)
    return Buffer.concat([rgb.subarray(0, 8), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', new Uint8Array(0))])
  }
  const r2 = decodePng(asType(2, 3)), r0 = decodePng(asType(0, 1))
  out.push({ name: 'decode RGB', ok: r2.data.every((v, i) => (i & 3) === 3 ? v === 255 : v === base.data[i]), detail: '' })
  out.push({ name: 'decode grey', ok: r0.data.every((v, i) => (i & 3) === 3 ? v === 255 : v === base.data[i - (i & 3)]), detail: '' })
  const check = (name: string, d: Diff, wantFail: boolean) => out.push({ name, ok: d.fail === wantFail, detail: `${d.fail ? 'fails' : 'passes'}: mean ${d.mean}, ${d.badPct}% differ, worst tile ${d.worstTile}${d.why ? `, ${d.why}` : ''}` })
  const big = discs(240, 144)
  check('identical shots pass', compareShots(big, big, t), false)
  check('a quarter-pixel shift (anti-aliasing) passes', compareShots(big, discs(240, 144, { dx: .25 }), t), false)
  check('a half-pixel shift passes', compareShots(big, discs(240, 144, { dx: .5 }), t), false)
  check('one size step of layout rounding passes', compareShots(big, discs(241, 144), t), false)
  check('one missing dot fails', compareShots(big, discs(240, 144, { skip: 40 }), t), true)
  check('every dot moved 4 px fails', compareShots(big, discs(240, 144, { dx: 4 }), t), true)
  check('another colour fails', compareShots(big, discs(240, 144, { color: [90, 200, 255] }), t), true)
  check('a size off by 6 px fails', compareShots(big, discs(246, 144), t), true)
  return out
}
