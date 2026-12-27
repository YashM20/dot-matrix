import {
  lookAt,
  cameraRay,
  normalize,
  type V3,
} from '../../../src/engine/sdf3d/march'
import {
  sdSphere,
  sdCappedCylinder,
  sdRoundedCylinder,
  sdTorus,
  len2,
  len3,
} from '../../../src/engine/sdf3d/prims'
import { smoothSubtract } from '../../../src/engine/sdf3d/ops'
import { noise2, noise3 } from '../../../src/engine/noise/gradient'

export const MAT_SKY = 0
export const MAT_PLINTH = 1
export const MAT_MARBLE = 2
export const MAT_CLOTH = 4
export const MAT_ARCH = 5
export const MAT_HALO = 6
export const MAT_ORB = 7
export const MAT_WATER = 8

export interface SceneBuffers {
  w: number
  h: number
  /** Perceptual display luminance in [0, 1] (gamma-encoded, ready for honest 5-tone quantization). */
  lum: Float32Array
  /** Signal Red (#FF3B30) coverage mask in [0, 1]. */
  red: Float32Array
  /** Exact surface material ID for geometric edge-aware dither protection. */
  mat: Uint8Array
  /** Ray hit distance for depth-discontinuity edge detection. */
  depth: Float32Array
  /** World-space unit surface normals for normal-crease edge detection. */
  nx: Float32Array
  ny: Float32Array
  nz: Float32Array
}

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x)
const smoothstep = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a), 0, 1)
  return t * t * (3 - 2 * t)
}

/** 3-octave 3D fBm for volumetric cathedral incense smoke & drifting clouds. */
function fbm3(x: number, y: number, z: number): number {
  let v = 0
  let amp = 0.54
  let fx = x, fy = y, fz = z
  for (let i = 0; i < 3; i++) {
    v += amp * noise3(fx, fy, fz, i * 23 + 11)
    fx = fx * 2.02 + 1.9
    fy = fy * 2.02 - 2.1
    fz = fz * 2.02 + 0.7
    amp *= 0.48
  }
  return v
}

function fbm2Fast(x: number, y: number): number {
  return 0.62 * noise2(x, y, 5) + 0.28 * noise2(x * 2.1 + 3.7, y * 2.1 - 1.4, 17) + 0.14 * noise2(x * 4.2 - 1.9, y * 4.2 + 4.3, 31)
}

interface HitOut {
  d: number
  mat: number
}

// --- MONUMENT CONSTANTS ---
// Colossal carved marble monolith sphere straddling the 50% vertical split!
const MONO_X = -0.10
const MONO_Y = 2.52
const MONO_Z = -0.15
const MONO_R = 1.54

// Deep open sculptural crescent notch carved out of the upper-right silhouette of the marble sphere
const CAV_X = 1.24
const CAV_Y = 2.86
const CAV_Z = 0.42
const CAV_R = 1.18

// Hovering Signal Red (#FF3B30) celestial pearl suspended cleanly in the open carved crescent space!
// Positioned so its ENTIRE shimmering red reflection sits cleanly inside the lower black mirror-pool water!
const ORB_X = 1.06
const ORB_Y = 2.66
const ORB_Z = 0.44
const ORB_R = 0.34

// Tilted architectural meridian ring encircling the monolith
const RING_TX = 0.46, RING_TZ = -0.32
const RCX = Math.cos(RING_TX), RSX = Math.sin(RING_TX)
const RCZ = Math.cos(RING_TZ), RSZ = Math.sin(RING_TZ)

// Grand Pantheon circular oculus colonnade: sweeps cleanly in frame with pure dark top corners for typography!
const COLONNADE_R = 6.05
const COLONNADE_Z0 = -2.25
const PILLAR_ANGLES = [-1.46, -1.06, -0.68, -0.32, 0.32, 0.68, 1.06, 1.46]
const PILLARS: Array<[number, number]> = PILLAR_ANGLES.map((a) => [
  Math.sin(a) * COLONNADE_R,
  COLONNADE_Z0 - Math.cos(a) * COLONNADE_R,
])

/**
 * Signed distance field for "THE VEILED ECLIPSE":
 * - Colossal carved marble sphere with open crescent eclipse notch & incised astronomical grooves
 * - Continuous, lyrical wind-billowing translucent silk veil sweeping gracefully across the lower monolith
 * - Burnished tilted astrolabe meridian ring + hovering Signal Red (#FF3B30) celestial pearl
 * - Concentric stepped marble reflection plinth in obsidian mirror-water
 * - Grand circular Pantheon oculus colonnade & curved stone architrave
 */
function mapScene(x: number, y: number, z: number, phase: number, out: HitOut): void {
  let bestD = 1e6
  let bestMat = MAT_SKY

  // --- 1. SIGNAL RED CELESTIAL PEARL ---
  const dOrb = sdSphere(x - ORB_X, y - ORB_Y, z - ORB_Z, ORB_R)
  if (dOrb < bestD) { bestD = dOrb; bestMat = MAT_ORB }

  // --- 2. COLOSSAL CARVED MARBLE MONOLITH SPHERE ---
  const mx = x - MONO_X, my = y - MONO_Y, mz = z - MONO_Z
  const dMonoBound = len3(mx, my, mz) - (MONO_R + 0.08)
  if (dMonoBound < bestD) {
    let dSphere = len3(mx, my, mz) - MONO_R
    const lat1 = Math.abs(my - 0.28 * mx - 0.34)
    const lat2 = Math.abs(my - 0.28 * mx + 0.44)
    const groove = 0.024 * (Math.exp(-lat1 * lat1 * 480) + Math.exp(-lat2 * lat2 * 480))
    dSphere += groove

    const dCav = sdSphere(x - CAV_X, y - CAV_Y, z - CAV_Z, CAV_R)
    const dMono = smoothSubtract(dSphere, dCav, 0.075)
    if (dMono < bestD) { bestD = dMono; bestMat = MAT_MARBLE }
  }

  // --- 3. BURNISHED TILTED ASTROLABE MERIDIAN RING ---
  const dRingBound = Math.abs(len3(mx, my, mz) - 2.16) - 0.10
  if (dRingBound < bestD) {
    const rx1 = mx * RCZ - my * RSZ
    const ry1 = mx * RSZ + my * RCZ
    const ry2 = ry1 * RCX - mz * RSX
    const rz2 = ry1 * RSX + mz * RCX
    const dRing = sdTorus(rx1, ry2, rz2, 2.16, 0.038)
    if (dRing < bestD) { bestD = dRing; bestMat = MAT_HALO }
  }

  // --- 4. CONTINUOUS FLOWING WIND-SWEPT SILK VEIL ---
  const cbx = Math.max(0, Math.abs(x) - 4.70)
  const cby = Math.max(0, Math.max(0.35 - y, y - 3.55))
  const cbz = Math.max(0, Math.abs(z) - 2.20)
  if (len3(cbx, cby, cbz) < bestD) {
    const u = clamp(x / 4.45, -1, 1)
    const yMid =
      1.62 -
      0.38 * Math.cos(x * 0.68 + 0.18) +
      0.24 * Math.sin(x * 1.15 - 0.55)
    const taper = Math.pow(Math.max(0, 1.0 - u * u), 0.72)
    const halfH = 0.64 * taper * (0.86 + 0.14 * Math.sin(x * 1.9 + phase * 0.5))

    const wave1 = 0.44 * Math.sin(x * 0.90 - y * 0.45 + phase)
    const wave2 = 0.14 * Math.sin(x * 1.95 + y * 1.10 - phase * 1.5)
    const pleat = 0.044 * Math.cos(y * 6.4 - x * 1.5 + phase)
    const frontCradle = 1.42 * Math.exp(-(x + 0.55) * (x + 0.55) * 0.34)
    const zSurf = -0.50 + frontCradle + 0.18 * Math.cos(x * 0.75) + wave1 + wave2 + pleat

    const hemWave = 0.065 * Math.sin(x * 2.5 + phase) * taper
    const dyEdge = Math.max(0, Math.abs(y - (yMid + hemWave)) - halfH)
    const dxEdge = Math.max(0, Math.abs(x) - 4.45)
    const dz = Math.abs(z - zSurf)
    const dCloth = (Math.sqrt(dz * dz + dyEdge * dyEdge + dxEdge * dxEdge) - 0.044) * 0.44
    if (dCloth < bestD) { bestD = dCloth; bestMat = MAT_CLOTH }
  }

  // --- 5. CONCENTRIC STEPPED MARBLE PLINTH IN THE MIRROR-POOL ---
  const dPlinthBound = len3(Math.max(0, len2(x, z + 0.15) - 2.35), Math.max(0, y - 0.55), 0)
  if (dPlinthBound < bestD) {
    const pz0 = z + 0.15
    const dStep1 = sdRoundedCylinder(x, y - 0.08, pz0, 2.15, 0.03, 0.09)
    const dStep2 = sdRoundedCylinder(x, y - 0.24, pz0, 1.62, 0.03, 0.09)
    const dStep3 = sdRoundedCylinder(x, y - 0.38, pz0, 1.16, 0.025, 0.06)
    const dPlinth = Math.min(dStep1, Math.min(dStep2, dStep3))
    if (dPlinth < bestD) { bestD = dPlinth; bestMat = MAT_PLINTH }
  }

  // --- 6. GRAND PANTHEON CIRCULAR OCULUS COLONNADE & ARCHITRAVE ---
  const rColRing = len2(x, z - COLONNADE_Z0)
  const dColRingBound = Math.max(Math.abs(rColRing - COLONNADE_R) - 0.65, y - 5.25)
  if (dColRingBound < bestD) {
    if (y < 4.75) {
      for (let i = 0; i < PILLARS.length; i++) {
        const dx = x - PILLARS[i][0]
        const dz = z - PILLARS[i][1]
        const dPBound = len2(dx, dz) - 0.54
        if (dPBound < bestD) {
          const ang = Math.atan2(dz, dx)
          const fluting = 0.024 * Math.cos(ang * 12.0) * smoothstep(0.45, 0.85, y) * (1.0 - smoothstep(4.05, 4.35, y))
          const dShaft = sdCappedCylinder(dx, y - 2.22, dz, 0.35 + fluting, 2.22)
          const dBase = sdRoundedCylinder(dx, y - 0.22, dz, 0.48, 0.03, 0.22)
          const dCap = sdRoundedCylinder(dx, y - 4.42, dz, 0.50, 0.03, 0.14)
          const dCol = Math.min(dShaft, Math.min(dBase, dCap))
          if (dCol < bestD) { bestD = dCol; bestMat = MAT_ARCH }
        }
      }
    }

    const dBeamBound = Math.max(Math.abs(rColRing - COLONNADE_R) - 0.46, Math.abs(y - 4.80) - 0.34)
    if (dBeamBound < bestD) {
      const dr = Math.abs(rColRing - COLONNADE_R) - 0.38
      const dy = Math.abs(y - 4.80) - 0.27
      const dBeam = Math.min(Math.max(dr, dy), 0) + len2(Math.max(dr, 0), Math.max(dy, 0)) - 0.03
      if (dBeam < bestD) { bestD = dBeam; bestMat = MAT_ARCH }
    }
  }

  out.d = bestD
  out.mat = bestMat
}

function traceRay(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  tMin: number, tMax: number,
  eps: number, maxSteps: number,
  phase: number, out: HitOut
): number {
  let t = tMin
  for (let i = 0; i < maxSteps && t < tMax; i++) {
    mapScene(ox + dx * t, oy + dy * t, oz + dz * t, phase, out)
    if (out.d < eps * t) return t
    t += out.d * 0.96
  }
  out.mat = MAT_SKY
  return -1
}

function calcSceneNormal(
  x: number, y: number, z: number,
  h: number, phase: number,
  outN: V3, scratch: HitOut
): void {
  mapScene(x + h, y - h, z - h, phase, scratch); const a = scratch.d
  mapScene(x - h, y - h, z + h, phase, scratch); const b = scratch.d
  mapScene(x - h, y + h, z - h, phase, scratch); const c = scratch.d
  mapScene(x + h, y + h, z + h, phase, scratch); const d = scratch.d
  outN[0] = a - b - c + d
  outN[1] = -a - b + c + d
  outN[2] = -a + b - c + d
  normalize(outN)
}

function calcSoftShadow(
  ox: number, oy: number, oz: number,
  lx: number, ly: number, lz: number,
  tMin: number, tMax: number,
  w: number, steps: number,
  phase: number, scratch: HitOut
): number {
  let res = 1.0
  let ph = 1e20
  let t = tMin
  for (let i = 0; i < steps && t < tMax; i++) {
    mapScene(ox + lx * t, oy + ly * t, oz + lz * t, phase, scratch)
    const h = scratch.d
    if (h < 0.002) return 0.0
    const y = (h * h) / (2 * ph)
    const d = Math.sqrt(Math.max(h * h - y * y, 0))
    const den = w * Math.max(0, t - y)
    if (den > 0) res = Math.min(res, d / den)
    ph = h
    t += Math.max(h * 0.90, 0.028)
  }
  return clamp(res, 0, 1)
}

function calcAO(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  phase: number, scratch: HitOut
): number {
  let occ = 0
  let w = 1.0
  for (let i = 1; i <= 4; i++) {
    const dist = 0.09 * i * i
    mapScene(px + nx * dist, py + ny * dist, pz + nz * dist, phase, scratch)
    occ += (dist - scratch.d) * w
    w *= 0.55
  }
  return clamp(1.0 - 1.40 * occ, 0.05, 1.0)
}

/**
 * Focused cathedral volumetric god-rays & curling 3D incense smoke pouring down through the circular Oculus!
 * Smooth Gaussian envelope preserves deep obsidian L0 corners while delivering sweeping 5-tone rays & smoke.
 */
function marchVolumetrics(
  ox: number, oy: number, oz: number,
  dx: number, dy: number, dz: number,
  tStart: number, tEnd: number,
  phase: number, jitter: number,
  scratch: HitOut
): number {
  const steps = 24
  const dt = (tEnd - tStart) / steps
  if (dt <= 0) return 0

  const ocX = 0.0, ocY = 8.4, ocZ = -4.2
  let accum = 0
  let trans = 1.0

  // Seamless looping 3D smoke drift (circular phase advection in xz + gentle vertical rise)
  const driftX = Math.sin(phase) * 0.42
  const driftZ = Math.cos(phase) * 0.42

  for (let i = 0; i < steps; i++) {
    const t = tStart + (i + jitter) * dt
    const px = ox + dx * t
    const py = oy + dy * t
    const pz = oz + dz * t
    if (py < 0.0) break

    const vx = px - ocX
    const vy = ocY - py
    const vz = pz - ocZ
    if (vy <= 0.15) continue

    const rHoriz = Math.sqrt(vx * vx + vz * vz)
    const coneRatio = rHoriz / vy

    const coneMask = Math.exp(-coneRatio * coneRatio * 3.45)
    if (coneMask < 0.005) continue

    const rayAng = Math.atan2(vx, vy)
    const shafts =
      0.52 +
      0.34 * Math.cos(rayAng * 10.0) +
      0.14 * Math.cos(rayAng * 20.0)

    const smoke = fbm3(px * 0.36 + driftX, py * 0.30, pz * 0.36 + 1.8 + driftZ)
    const billowingClouds = 0.38 * smoothstep(-0.18, 0.56, smoke)
    const floorMist = 0.20 * Math.exp(-py * 0.62) * Math.exp(-px * px * 0.075)
    const density = 0.072 + billowingClouds + floorMist

    let vis = 1.0
    if (py < 4.7 && Math.abs(px) < 4.4 && pz > -4.2) {
      const invL = 1 / Math.sqrt(vx * vx + vy * vy + vz * vz)
      const lx = -vx * invL, ly = vy * invL, lz = -vz * invL
      mapScene(px + lx * 1.45, py + ly * 1.45, pz + lz * 1.45, phase, scratch)
      vis = smoothstep(-0.12, 0.42, scratch.d)
    }

    const falloff = 1.0 / (1.0 + 0.030 * vy * vy)
    const beamIntensity = coneMask * shafts * vis * falloff * 4.15

    accum += trans * density * beamIntensity * dt
    trans *= Math.exp(-density * dt * 0.26)
    if (trans < 0.05) break
  }

  return accum
}

function shadeSurface(
  px: number, py: number, pz: number,
  nx: number, ny: number, nz: number,
  dx: number, dy: number, dz: number,
  mat: number, tHit: number,
  sun: V3, phase: number, scratch: HitOut
): { lum: number; red: number } {
  const hx = sun[0] - dx, hy = sun[1] - dy, hz = sun[2] - dz
  const hLen = Math.sqrt(hx * hx + hy * hy + hz * hz) || 1
  const ndh = clamp((nx * hx + ny * hy + nz * hz) / hLen, 0, 1)

  if (mat === MAT_ORB) {
    // Pure Signal Red (#FF3B30) celestial pearl with one delicate crisp white specular glint
    const specGlint = Math.pow(ndh, 72)
    if (specGlint > 0.58) return { lum: 2.8, red: 0.0 }
    return { lum: 0.0, red: 1.0 }
  }

  const ndl = clamp(nx * sun[0] + ny * sun[1] + nz * sun[2], 0, 1)
  const lift = 0.025
  const sha = ndl > 0.001
    ? calcSoftShadow(px + nx * lift, py + ny * lift, pz + nz * lift, sun[0], sun[1], sun[2], 0.05, 9.0, 0.12, 24, phase, scratch)
    : 0.0
  const ao = calcAO(px, py, pz, nx, ny, nz, phase, scratch)

  const ndv = clamp(-(nx * dx + ny * dy + nz * dz), 0, 1)
  const fresnel = Math.pow(1.0 - ndv, 2.5)
  const upRim = smoothstep(-0.35, 0.7, ny) * 0.7 + 0.3

  const ox = ORB_X - px, oy = ORB_Y - py, oz = ORB_Z - pz
  const oDist2 = ox * ox + oy * oy + oz * oz + 0.10
  const oInv = 1 / Math.sqrt(oDist2)
  const oNdl = clamp((nx * ox + ny * oy + nz * oz) * oInv, 0, 1)
  const orbBounce = (0.95 * oNdl) / (1.0 + 1.20 * oDist2)

  const skyFill = (0.5 + 0.5 * ny) * 0.042 * ao
  const waterBounce = clamp(-ny, 0, 1) * 0.24 * ao * Math.exp(-py * 0.38)

  let albedo = 0.82
  let spec = 0.0
  let translucency = 0.0
  let rimGain = 0.44

  if (mat === MAT_MARBLE) {
    const vein = 0.5 + 0.5 * Math.sin(px * 2.0 + py * 2.5 + 2.2 * fbm2Fast(px * 0.9, py * 0.9))
    albedo = 0.90 + 0.14 * vein
    spec = 0.78 * Math.pow(ndh, 28) * sha
    rimGain = 0.88
  } else if (mat === MAT_CLOTH) {
    albedo = 0.86
    const backNdl = clamp(-(nx * sun[0] + ny * sun[1] + nz * sun[2]), 0, 1)
    const upCatch = clamp(ny * 0.5 + 0.5, 0, 1)
    translucency = (0.72 * backNdl + 0.24 * upCatch + 0.28 * Math.pow(1.0 - ndv, 1.5)) * (0.45 + 0.55 * ao)
    spec = 0.44 * Math.pow(ndh, 14) * sha
    rimGain = 0.98
  } else if (mat === MAT_PLINTH) {
    albedo = 0.56
    spec = 0.32 * Math.pow(ndh, 22) * sha
    rimGain = 0.34
  } else if (mat === MAT_HALO) {
    albedo = 0.86
    spec = 1.30 * Math.pow(ndh, 30) * sha
    rimGain = 1.02
  } else if (mat === MAT_ARCH) {
    const inward = clamp((-nx * Math.sign(px)) * 0.72 + (-ny) * 0.28 + nz * 0.24, 0, 1)
    albedo = 0.45
    spec = 0.26 * Math.pow(ndh, 18) * sha
    rimGain = 0.10 + 0.92 * inward
  }

  const key = ndl * sha * 2.28
  let lum = albedo * (key + skyFill + waterBounce + orbBounce) + spec + translucency + rimGain * fresnel * upRim * (0.25 + 0.75 * ao)
  lum *= Math.exp(-tHit * 0.030)

  return { lum, red: 0.0 }
}

/** High-drama chiaroscuro tone curve: crisp obsidian L0 shadows (~38%), rich midtones, gleaming L4 highlights (~6%)! */
function toneMapToPerceptual(linearHDR: number): number {
  const x = Math.max(0, linearHDR * 1.48 - 0.018)
  const filmic = (x * (1.84 * x + 0.14)) / (x * (1.50 * x + 0.90) + 0.095)
  const clamped = clamp(filmic, 0, 1)
  return Math.pow(clamped, 1 / 2.2)
}

export function renderSanctuary(w: number, h: number, phase = 0): SceneBuffers {
  const n = w * h
  const lum = new Float32Array(n)
  const red = new Float32Array(n)
  const mat = new Uint8Array(n)
  const depth = new Float32Array(n)
  const nxArr = new Float32Array(n)
  const nyArr = new Float32Array(n)
  const nzArr = new Float32Array(n)

  // Framed so the circular oculus ring sits cleanly inside pure black corners AND the entire red pearl reflection
  // dances gracefully inside the lower obsidian mirror-pool water with breathing room beneath it!
  const cam = lookAt([0.0, 2.24, 8.80], [0.0, 2.12, -0.2], 1.65, h)
  const sun: V3 = normalize([-0.44, 0.78, 0.44])

  const rd: V3 = new Float64Array(3)
  const nor: V3 = new Float64Array(3)
  const refRd: V3 = new Float64Array(3)
  const refNor: V3 = new Float64Array(3)
  const hit: HitOut = { d: 0, mat: 0 }
  const scratch: HitOut = { d: 0, mat: 0 }

  const aspect = w / h
  const tMax = 23.0
  const eps = cam.cell * 0.44

  for (let j = 0; j < h; j++) {
    const sy = 1.0 - (2.0 * (j + 0.5)) / h
    for (let i = 0; i < w; i++) {
      const k = j * w + i
      const sx = ((2.0 * (i + 0.5)) / w - 1.0) * aspect
      cameraRay(cam, sx, sy, rd)

      let tWater = tMax
      if (rd[1] < -1e-4) {
        const tw = -cam.oy / rd[1]
        if (tw > 0.05 && tw < tMax) tWater = tw
      }

      const tObj = traceRay(cam.ox, cam.oy, cam.oz, rd[0], rd[1], rd[2], 0.1, tWater, eps, 88, phase, hit)
      const volJitter = ((i * 0.7548776662 + j * 0.5698402909) % 1)

      if (tObj > 0) {
        const px = cam.ox + rd[0] * tObj
        const py = cam.oy + rd[1] * tObj
        const pz = cam.oz + rd[2] * tObj
        const foot = Math.max(cam.cell * tObj * 0.78, 0.003)
        calcSceneNormal(px, py, pz, foot, phase, nor, scratch)

        const shaded = shadeSurface(px, py, pz, nor[0], nor[1], nor[2], rd[0], rd[1], rd[2], hit.mat, tObj, sun, phase, scratch)
        const vol = hit.mat === MAT_ORB
          ? 0.0
          : marchVolumetrics(cam.ox, cam.oy, cam.oz, rd[0], rd[1], rd[2], 0.8, Math.min(tObj, 14.5), phase, volJitter, scratch)

        lum[k] = toneMapToPerceptual(shaded.lum + vol * 0.72)
        red[k] = shaded.red
        mat[k] = hit.mat
        depth[k] = tObj
        nxArr[k] = nor[0]
        nyArr[k] = nor[1]
        nzArr[k] = nor[2]
      } else if (tWater < tMax) {
        const wx = cam.ox + rd[0] * tWater
        const wz = cam.oz + rd[2] * tWater
        const rPlinth = Math.sqrt(wx * wx + (wz + 0.15) * (wz + 0.15))

        // Concentric sanctuary ripples radiating outward from plinth + seamless looping wave swells
        const ringFade = Math.exp(-Math.max(0, rPlinth - 2.05) * 0.42)
        const dRing = Math.cos(rPlinth * 7.8 - phase) * 0.024 * ringFade
        const invR = 1 / (rPlinth + 0.01)
        const wxShift = Math.sin(phase) * 0.25
        const wzShift = Math.cos(phase) * 0.25
        const swellX = (noise2(wx * 1.05 + 0.18 + wxShift, wz * 2.6 + wzShift, 41) - noise2(wx * 1.05 - 0.18 + wxShift, wz * 2.6 + wzShift, 41)) * 0.040
        const swellZ = (noise2(wx * 1.05 + wxShift, wz * 2.6 + 0.18 + wzShift, 41) - noise2(wx * 1.05 + wxShift, wz * 2.6 - 0.18 + wzShift, 41)) * 0.095

        const wnx = -(wx * invR * dRing + swellX)
        const wnz = -((wz + 0.15) * invR * dRing + swellZ)
        const wny = 1.0
        const wLen = Math.sqrt(wnx * wnx + wny * wny + wnz * wnz)
        nor[0] = wnx / wLen; nor[1] = wny / wLen; nor[2] = wnz / wLen

        const rdn = rd[0] * nor[0] + rd[1] * nor[1] + rd[2] * nor[2]
        refRd[0] = rd[0] - 2 * rdn * nor[0]
        refRd[1] = Math.abs(rd[1] - 2 * rdn * nor[1])
        refRd[2] = rd[2] - 2 * rdn * nor[2]
        normalize(refRd)

        const fres = 0.24 + 0.74 * Math.pow(clamp(1.0 + rdn, 0, 1), 2.9)
        const tRef = traceRay(wx, 0.015, wz, refRd[0], refRd[1], refRd[2], 0.05, 16.5, eps * 1.5, 52, phase, hit)
        let refLum = 0.0
        let refRed = 0.0
        if (tRef > 0) {
          const rx = wx + refRd[0] * tRef
          const ry = 0.015 + refRd[1] * tRef
          const rz = wz + refRd[2] * tRef
          if (hit.mat === MAT_ORB) {
            refRed = 1.0
          } else {
            calcSceneNormal(rx, ry, rz, 0.028, phase, refNor, scratch)
            const rs = shadeSurface(rx, ry, rz, refNor[0], refNor[1], refNor[2], refRd[0], refRd[1], refRd[2], hit.mat, tRef, sun, phase, scratch)
            refLum = rs.lum
          }
        } else {
          const oculusRef = Math.pow(clamp(refRd[1] * 0.92 + 0.14 - Math.abs(refRd[0]) * 1.05, 0, 1), 2.5)
          refLum = oculusRef * 1.35
        }

        const refVol = marchVolumetrics(wx, 0.02, wz, refRd[0], refRd[1], refRd[2], 0.5, Math.min(tRef > 0 ? tRef : 12.0, 12.0), phase, volJitter, scratch)
        const frontVol = marchVolumetrics(cam.ox, cam.oy, cam.oz, rd[0], rd[1], rd[2], 0.8, Math.min(tWater, 13.0), phase, volJitter, scratch)

        const waterContact = 0.30 * Math.exp(-Math.abs(rPlinth - 2.18) * 6.0) * smoothstep(0.0, 0.8, 1.0 - Math.abs(wx) * 0.24)
        const poolFade = Math.exp(-tWater * 0.068) * Math.exp(-wx * wx * 0.026)
        const linTotal = ((refLum + refVol * 0.84) * fres + waterContact) * poolFade + frontVol * 0.68
        lum[k] = toneMapToPerceptual(linTotal)
        red[k] = refRed > 0.5 ? 1.0 : 0.0
        mat[k] = MAT_WATER
        depth[k] = tWater
        nxArr[k] = 0
        nyArr[k] = 1
        nzArr[k] = 0
      } else {
        const oculusGlow = Math.pow(clamp(rd[1] * 1.25 - 0.04 - Math.abs(rd[0]) * 0.92, 0, 1), 2.3) * 2.65
        const vol = marchVolumetrics(cam.ox, cam.oy, cam.oz, rd[0], rd[1], rd[2], 0.8, 16.5, phase, volJitter, scratch)
        const cornerDark = 1.0 - 0.96 * smoothstep(0.48, 1.35, Math.abs(sx)) * smoothstep(0.38, 0.88, sy)
        lum[k] = toneMapToPerceptual((oculusGlow + vol * 1.20) * cornerDark)
        red[k] = 0.0
        mat[k] = MAT_SKY
        depth[k] = tMax
        nxArr[k] = 0
        nyArr[k] = 0
        nzArr[k] = 1
      }
    }
  }

  return { w, h, lum, red, mat, depth, nx: nxArr, ny: nyArr, nz: nzArr }
}
