/**
 * A whale over a sea of clouds, ray-marched, then drawn in five dot steps: flat on one side of a sliding line, blue-noise
 * dithered on the other (same source, same quantizer; the dither fades to nothing on edges).
 *   render <dir> <from> <to> <step>   the source frames (luma + a "hard" mask), one shard
 *   still  <dir> <frame> <out.png>    one frame at 3200×1800
 *   full   <dir> <frame> <out.png> <flat|dither>   one frame drawn one way only
 *   video  <dir> <out.mp4>            the loop at 1920×1080
 */
import { spawn } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { bitmapFont } from '../../src/engine/fields/bitmapFont'
import { stbn } from '../../src/engine/halftone/mask'
import { fbm2, noise2 } from '../../src/engine/noise/gradient'
import { quantize } from '../../src/engine/sampler/quantize'

const W = 240, H = 135, FPS = 12, SECS = 8, N = FPS * SECS, TAU = Math.PI * 2
const FF = process.env.FFMPEG ?? 'ffmpeg'
const cl = (x: number, a = 0, b = 1) => (x < a ? a : x > b ? b : x)
const ss = (a: number, b: number, x: number) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t) }
const mix = (a: number, b: number, t: number) => a + (b - a) * t
const smin = (a: number, b: number, k: number) => { const h = cl(.5 + .5 * (b - a) / k); return mix(b, a, h) - k * h * (1 - h) }

// ── the whale: x runs tail (-1) to nose (+1), y up, z to its left ──────────────────────────────
const E = (k: string, d: number) => +(process.env[k] ?? d)
const YAW = E('YAW', .15), PITCH = E('PITCH', 1.1), ROLL = E('ROLL', .42), SCALE = E('SCALE', .98), TILT = E('TILT', 0)
let ph = 0
const girth = (u: number) => 2.94 * Math.pow(cl(u), 1.35) * Math.sqrt(cl(1 - u))
const spine = (x: number) => { const k = cl((.45 - x) / 1.45); return .15 * k * k * Math.sin(ph - x * 1.6) + .1 * x - .13 * x * x }
/** Local distance; `out` gets the part: 0 body, 1 fin. */
let part = 0
function whale(x: number, y: number, z: number): number {
  // far from it, a box distance is enough
  const far = Math.max(Math.abs(x) - 1.3, Math.abs(y) - .66, Math.abs(z) - .85)
  if (far > .12) return far
  const u = (x + 1) / 2, ys = spine(x), g = girth(u)
  const ry = .016 + .3 * g, rz = .02 + .255 * g
  const dy = y - ys, q = Math.hypot(dy / ry, z / rz)
  let d = (q - 1) * Math.min(ry, rz) * .75
  if (x > 1) d = Math.max(d, Math.hypot(x - 1, dy, z) * .8)
  if (x < -1) d = Math.hypot(x + 1, dy, z) * .8
  // throat pleats: long grooves on the front underside
  if (d < .05 && x > .05 && x < .93 && dy < 0) {
    const a = Math.atan2(z, -dy), fade = ss(.05, .25, x) * ss(.95, .8, x) * ss(1.25, .9, Math.abs(a))
    d += .02 * fade * (.5 + .5 * Math.cos(a * 16))
  }
  // the mouth: one long groove that turns down behind the eye
  if (d < .05 && x > .42) { const m = dy / ry + .12 + .55 * ss(.62, .42, x); d += .02 * Math.exp(-m * m * 120) }
  part = 0
  // flippers, swept back and beating slowly
  const az = Math.abs(z), fx = x - .33, fz = az - .16, fy = y - spine(.33) + .09
  const flap = .42 + .16 * Math.sin(ph + .8), c = Math.cos(flap), s = Math.sin(flap)
  const sp = fz * c - fy * s, up = fz * s + fy * c, l = cl(sp / .66)
  const chord = .125 * (1 - .72 * l) * (1 + .05 * Math.sin(l * 30)), sweep = fx + .5 * l * l * .72 + .1 * l
  let f = Math.max(Math.hypot(Math.max(Math.abs(sweep) - chord * .6, 0), up * 1.4) - .022 - .016 * (1 - l), Math.max(-sp - .06, sp - .66)) * .7
  if (f < d) part = 1
  d = smin(d, f, .05)
  // the flukes: two swept blades with a notch
  const ta = TILT + .3 * Math.cos(ph + 1.6), tX = x + .97, tY = y - spine(-.97), tx = tX * Math.cos(ta) + tY * Math.sin(ta), ty = tY * Math.cos(ta) - tX * Math.sin(ta), tl = cl(az / .44)
  const lead = tx + .3 * tl * tl + .02, back = .19 * (1 - tl * .82) * (1 - .45 * Math.exp(-((az / .05) ** 2)))
  f = Math.max(Math.hypot(Math.max(Math.abs(lead + back * .4) - back * .55, 0), ty * 1.3) - .014, az - .44) * .7
  if (f < d) part = 1
  d = smin(d, f, .045)
  // a low dorsal fin
  const ox = x + .36, oy = y - spine(-.36) - .1
  f = Math.max(Math.hypot(Math.max(Math.abs(ox + oy * .8) - .07 * (1 - cl(oy / .1)), 0), z * 1.3) - .012, oy - .1, -oy - .1) * .7
  return smin(d, f, .03)
}
const cy = Math.cos(YAW), sy = Math.sin(YAW), cp = Math.cos(PITCH), sp = Math.sin(PITCH), cr = Math.cos(ROLL), sr = Math.sin(ROLL)
let wx = 0, wy = 0
const local: [number, number, number] = [0, 0, 0]
function toLocal(x: number, y: number, z: number) {
  x -= wx; y -= wy
  let a = x * cr + y * sr, b = -x * sr + y * cr, c = z
  const b2 = b * cp + c * sp; c = -b * sp + c * cp; b = b2
  const a2 = a * cy - c * sy; c = a * sy + c * cy; a = a2
  local[0] = a / SCALE; local[1] = b / SCALE; local[2] = c / SCALE
}
const map = (x: number, y: number, z: number) => { toLocal(x, y, z); return whale(local[0], local[1], local[2]) * SCALE }

// ── the sky ────────────────────────────────────────────────────────────────────────────────────
const MOON = { x: .05, y: .17, r: .62 }, LX = .3, LY = .82, LZ = -.49
/** Four banks of cloud, far to near: each is a crowd of round puffs, lit as spheres, swaying more the nearer it is. */
interface Puff { x: number; y: number; r: number; p: number }
const rnd = (seed: number) => { let a = seed * 2654435761 >>> 0; return () => { a = (a + 0x6d2b79f5) >>> 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 } }
const bank = (seed: number, y: number, rise: number, r: number, n: number): Puff[] => {
  const q = rnd(seed), out: Puff[] = []
  for (let i = 0; i < n; i++) {
    const x = -2.3 + 4.6 * (i + q() * .8) / n, hill = .5 + .5 * Math.sin(x * 2.1 + seed) * Math.sin(x * 1.13 + seed * 2)
    const tall = 1 + Math.floor(1 + hill * 2.4)
    for (let k = 0; k < tall; k++) out.push({ x: x + (q() - .5) * r * 1.6, y: y + rise * hill * (k / tall) + (q() - .5) * r * .5 - k * r * .05, r: r * (1.12 - .2 * k) * (.72 + .5 * q()), p: q() * TAU })
  }
  return out
}
const LAYERS = [
  { puffs: bank(3, -.5, .2, .13, 26), floor: -.5, sway: .012, lit: .62, dark: .3 },
  { puffs: bank(8, -.68, .3, .19, 17), floor: -.68, sway: .03, lit: .84, dark: .2 },
  { puffs: bank(15, -.92, .34, .27, 12), floor: -.9, sway: .06, lit: .92, dark: .09 },
  { puffs: bank(28, -1.22, .3, .36, 9), floor: -1.2, sway: .11, lit: .6, dark: .02 },
]

function frame(i: number, luma: Float32Array, hard: Float32Array) {
  const t = i / N; ph = -TAU * t
  wx = .13 + .05 * Math.sin(TAU * t); wy = .24 + .035 * Math.cos(TAU * t)
  const AR = W / H, zs = -4.4, F = 2.35, body = new Float32Array(W * H).fill(-1)
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = ((px + .5) / W * 2 - 1) * AR, y = 1 - (py + .5) / H * 2
    const L = Math.hypot(x, y, F), dx = x / L, dy = y / L, dz = F / L
    let s = 2.4, d = 1
    for (let k = 0; k < 90 && s < 7; k++) { d = map(dx * s, dy * s, zs + dz * s); if (d < .0022) break; s += d * .85 }
    if (d >= .006) continue
    const X = dx * s, Y = dy * s, Z = zs + dz * s, e = .004, d0 = map(X, Y, Z), isFin = part
    let nx = map(X + e, Y, Z) - d0, ny = map(X, Y + e, Z) - d0, nz = map(X, Y, Z + e) - d0
    const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl
    toLocal(X, Y, Z); const [lx, ly, lz] = local
    // the moon is up and to the right; the cloud sea bounces a little light back onto the belly
    const key = cl((nx * LX + ny * LY + nz * LZ + .12) / 1.12), fres = Math.pow(cl(1 + nx * dx + ny * dy + nz * dz), 2.6)
    let sh = 1
    for (let k = 1, q = .1; k < 14; k++) { const m = map(X + LX * q, Y + LY * q, Z + LZ * q); sh = Math.min(sh, 11 * m / q); q += cl(m, .03, .14); if (sh < .02) break }
    sh = mix(.45, 1, cl(sh))
    const ao = cl(.45 + map(X + nx * .12, Y + ny * .12, Z + nz * .12) / .12 * .55)
    const hx = LX - dx, hy = LY - dy, hz = LZ - dz, hl = Math.hypot(hx, hy, hz), spec = Math.pow(cl((nx * hx + ny * hy + nz * hz) / hl), 26)
    const skin = .9 + .14 * fbm2(lx * 7, (ly + lz) * 7, 3, 5) + .1 * ss(.35, .6, noise2(lx * 26, (ly - lz) * 26, 9)) * ss(.2, .7, lx)
    let v = (.02 + .62 * Math.pow(key, 1.5) * sh * skin + .26 * cl(.2 - ny * .8 - nz * .35) * (1 - .8 * isFin)) * ao + .3 * fres * cl(.2 + ny) + .14 * spec * sh
    // the eye
    const ex = Math.hypot(lx - .5, ly - spine(.5) + .03)
    if (lz < 0 && ex < .03) v = ex < .017 ? .0 : .5
    v = mix(v, .3, ss(4.4, 6.2, s) * .2)
    body[py * W + px] = cl(v)
  }
  for (let py = 0; py < H; py++) for (let px = 0; px < W; px++) {
    const x = ((px + .5) / W * 2 - 1) * AR, y = 1 - (py + .5) / H * 2, o = py * W + px
    const mx = x - MOON.x, my = y - MOON.y, r = Math.hypot(mx, my)
    // sky and glow, with shafts of shade where the whale stands in the moonlight
    let v = .7 * Math.exp(-Math.max(0, r - MOON.r) * 1.35), h = 0
    let block = 0
    for (let k = 1; k <= 22; k++) {
      const f = k / 23, qx = Math.round(((x - mx * f) / AR + 1) / 2 * W - .5), qy = Math.round((1 - y + my * f) / 2 * H - .5)
      if (qx >= 0 && qy >= 0 && qx < W && qy < H && body[qy * W + qx] >= 0) block++
    }
    if (r > MOON.r) v *= 1 - .3 * cl(block / 9) * ss(2.2, .5, r)
    // thin high haze, in long streaks
    v += .05 * ss(-.1, .7, fbm2(x * .8 + 3 + .08 * Math.sin(TAU * t), y * 4.2 - x * .7, 3, 71)) * ss(2.4, .3, r)
    const starH = noise2(px * 7.31, py * 9.17, 3)
    if (starH > .73 && r > 1.12 && y > .05) { v = starH > .77 ? .95 : .5; h = 1 }
    if (r < MOON.r) {
      const lim = Math.sqrt(1 - (r / MOON.r) ** 2), sea = ss(-.1, .4, fbm2(mx * 1.9 + 9, my * 1.9 + 2, 3, 44))
      v = .84 + .2 * lim - .34 * sea; h = r > MOON.r - .012 ? 1 : 0
    }
    const b = body[o]
    if (b >= 0) { v = b; h = 0 }
    // the cloud sea, far to near; the far bank passes behind the whale
    for (let j = 0; j < LAYERS.length; j++) {
      const c = LAYERS[j], wa = .022 + .012 * j, cx = x + c.sway * Math.sin(TAU * t) + wa * fbm2(x * 8 + j * 9, y * 8, 3, 21), yy = y + wa * fbm2(x * 8, y * 8 + j * 9, 3, 33)
      if (b >= 0 && j < 1) continue
      let top = -9, n0 = 0, n1 = 0, n2 = 0, tp = 0, cov = 0
      for (const q of c.puffs) {
        const w2 = .06 * q.r, X = cx - q.x - w2 * Math.sin(TAU * t + q.p), Y = yy - q.y - w2 * Math.cos(TAU * t + q.p), d2 = X * X + Y * Y, rr = q.r * q.r
        if (d2 >= rr) continue
        const z = Math.sqrt(rr - d2), depth = z + q.r * .25 * Math.sin(q.p)
        if (depth > top) { top = depth; n0 = X / q.r; n1 = Y / q.r; n2 = z / q.r; tp = q.y }
        cov = Math.max(cov, ss(0, .16, 1 - Math.sqrt(d2 / rr)))
      }
      if (!cov) { if (y < c.floor) v = c.dark; continue }
      // moonlight from the upper right, falling off with depth in the bank and distance from the moon
      const ax = MOON.x - x, ay = MOON.y + .25 - y, al = Math.hypot(ax, ay), lam = Math.pow(cl(((n0 * ax + n1 * ay) / al * .92 + n2 * .3 + .2) / 1.15), 1.3), sink = cl((c.floor + .12 - y) / .42), near = .72 + .28 * Math.exp(-((x - MOON.x) ** 2) * .32)
      const lit = c.dark + (c.lit - c.dark) * lam * near * (1 - .8 * sink) + .1 * cl(tp - c.floor) + .05 * fbm2(cx * 9, y * 9, 2, 60 + j)
      v = y < c.floor ? mix(c.dark, cl(lit), cov) : mix(v, cl(lit), cov)
    }
    // the lantern lights the air around it
    v += .62 * Math.exp(-Math.hypot(px - 33, (py - 106) * 1.1) / 9)
    // a cliff, someone on it, and their lantern
    const gx = px - 28, ground = 111 + (gx > 0 ? gx * gx * .02 + gx * .12 : 0) + 1.6 * noise2(px * .16, 2, 8)
    if (px < 64 && py >= ground) { v = py < ground + 1 ? .5 : .0; h = 1 }
    luma[o] = v; hard[o] = h
  }
  // the figure is placed by hand: 3 dots wide, 8 tall
  const put = (x: number, y: number, v: number) => { luma[y * W + x] = v; hard[y * W + x] = v < 0 ? 2 : 1 }
  const X = 27, Y = 110
  for (const [a, b] of [[0, 0], [2, 0], [0, -1], [2, -1], [0, -2], [1, -2], [2, -2], [0, -3], [1, -3], [2, -3], [0, -4], [1, -4], [2, -4], [3, -4], [4, -5], [1, -6], [1, -7], [2, -6], [2, -7]]) put(X + a, Y + b, 0)
  for (const [a, b] of [[5, -5], [6, -5], [5, -4], [6, -4], [5, -3], [6, -3]]) put(X + a, Y + b, -1)
}

// ── drawing: five steps, dithered right of the line ────────────────────────────────────────────
const TONE = [0, 78, 128, 188, 246], RAD = [0, .27, .35, .42, .48], BG = [9, 10, 13]
function levels(luma: Float32Array, hard: Float32Array, line: number): Uint8Array {
  const out = new Uint8Array(W * H), at = (x: number, y: number) => cl(luma[cl(y, 0, H - 1) * W + cl(x, 0, W - 1)])
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const o = y * W + x
    if (hard[o] === 2) { out[o] = 9; continue }
    let v = cl(luma[o])
    if (x >= line && !hard[o]) {
      const g = Math.hypot(at(x + 1, y) - at(x - 1, y), at(x, y + 1) - at(x, y - 1))
      v += (stbn(x, y, 0) - .5) / 4 * (1 - ss(.16, .42, g))
    }
    out[o] = Math.round(quantize(v, 5) * 4)
  }
  return out
}
/** Paints levels into an RGB buffer of dots `p` px apart, from 8×8-supersampled stamps. */
function paint(lv: Uint8Array, p: number, line: number, title = ''): Buffer {
  const tx = Math.round((W - title.length * 6 + 1) / 2)
  const w = Math.round(W * p), h = Math.round(H * p), buf = Buffer.alloc(w * h * 3)
  for (let i = 0; i < w * h; i++) { buf[i * 3] = BG[0]; buf[i * 3 + 1] = BG[1]; buf[i * 3 + 2] = BG[2] }
  const n = Math.ceil(p), stamps = new Map<string, Float32Array>()
  const stamp = (r: number, fx: number, fy: number) => {
    const key = `${r}|${fx.toFixed(3)}|${fy.toFixed(3)}`; let s = stamps.get(key)
    if (!s) {
      s = new Float32Array((n + 1) ** 2)
      for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) { let c = 0; for (let a = 0; a < 64; a++) if (Math.hypot(x + ((a & 7) + .5) / 8 - fx - p / 2, y + ((a >> 3) + .5) / 8 - fy - p / 2) < r * p) c++; s[y * (n + 1) + x] = c / 64 }
      stamps.set(key, s)
    }
    return s
  }
  const dot = (cx: number, cy2: number, r: number, c: readonly number[]) => {
    const x0 = Math.floor(cx * p + 1e-6), y0 = Math.floor(cy2 * p + 1e-6), s = stamp(r, cx * p - x0, cy2 * p - y0)
    for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) {
      const a = s[y * (n + 1) + x], X = x0 + x, Y = y0 + y
      if (!a || X < 0 || X >= w || Y < 0 || Y >= h) continue
      const o = (Y * w + X) * 3
      for (let k = 0; k < 3; k++) buf[o + k] = Math.round(mix(buf[o + k], c[k], a))
    }
  }
  const lab = (s: string, x0: number) => [...s].forEach((ch, i) => bitmapFont[ch]?.forEach((row, ry) => row.forEach((on, rx) => { if (on) dot(x0 + i * 6 + rx, 3 + ry, .46, [246, 247, 249]) })))
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const l = lv[y * W + x]
    if (x === line) { dot(x, y, .3, [246, 247, 249]); continue }
    if (y >= 1 && y < 12 && (title ? x > tx - 3 && x < tx + title.length * 6 + 1 : x > line - 58 && x < line + 41)) continue
    if (l === 9) dot(x, y, .5, [255, 59, 48]); else if (l) { const c = TONE[l]; dot(x, y, RAD[l], [c, c + 1, c + 4]) }
  }
  if (title) lab(title, tx); else { lab('NO DITHER', line - 56); lab('DITHER', line + 4) }
  return buf
}

const [cmd, dir, a, b, c] = process.argv.slice(2)
const load = (i: number) => { const f = readFileSync(join(dir, `f${i}.bin`)), all = new Float32Array(f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength)); return [all.subarray(0, W * H), all.subarray(W * H)] as const }
const ff = (args: string[], feed: (w: (b: Buffer) => Promise<void>) => Promise<void>) => new Promise<void>((ok, no) => {
  const p = spawn(FF, args, { stdio: ['pipe', 'inherit', 'inherit'] })
  p.on('close', k => (k ? no(new Error(`ffmpeg ${k}`)) : ok()))
  void feed(x => new Promise(r => (p.stdin.write(x) ? r() : p.stdin.once('drain', r)))).then(() => p.stdin.end())
})
const lineAt = (i: number) => Math.round(W / 2 + W * .26 * Math.sin(TAU * i / N))
if (cmd === 'render') {
  for (let i = +a; i < +b; i += +c) { const l = new Float32Array(W * H), h = new Float32Array(W * H); frame(i, l, h); const o = new Float32Array(W * H * 2); o.set(l); o.set(h, W * H); writeFileSync(join(dir, `f${i}.bin`), Buffer.from(o.buffer)) }
} else if (cmd === 'still') {
  const [l, h] = load(+a), p = 3200 / W, line = lineAt(+a)
  await ff(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '3200x1800', '-i', '-', '-frames:v', '1', b], w => w(paint(levels(l, h, line), p, line)))
} else if (cmd === 'full') {
  // the whole frame one way: full <dir> <frame> <out.png> <flat|dither>
  const [l, h] = load(+a), p = 3200 / W, flat = c === 'flat', line = flat ? W : -1
  await ff(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '3200x1800', '-i', '-', '-frames:v', '1', b], w => w(paint(levels(l, h, line), p, line, flat ? 'NO DITHER' : 'DITHER')))
} else if (cmd === 'video') {
  await ff(['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', '1920x1080', '-r', String(FPS), '-i', '-', '-c:v', 'libx264', '-crf', '19', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', a], async w => {
    for (let i = 0; i < N; i++) { const [l, h] = load(i), line = lineAt(i); await w(paint(levels(l, h, line), 8, line)) }
  })
}
