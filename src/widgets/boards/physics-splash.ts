/**
 * PHYSICS · 01 SPLASH: the departures word; a swipe knocks its dots loose as particles, they settle, then migrate
 * (Hilbert-ranked, `src/engine/migrate`) back into the word, or into the next word after a full splash. The board's one
 * red: dots in flight right now (live), cooling to grey as they slow.
 */
import { createParticles, createWorld, particlesSize, particlesStep, P_DYNAMIC, P_OFF, P_STATIC, setParticle, worldAt, worldStep, type StepInput } from '../../engine/physics'
import { migrate, MIGRATE_STRIDE, type Migration } from '../../engine/migrate'
import { glyph, glyphMetrics, textWidth } from '../../engine/fields/bitmapFont'
import { hash01 } from '../../engine/math'
import type { DotInstance } from '../../engine/types'
import { layer, pureDraw, type WidgetPreset } from '../types'
import { minGap } from '../sites'
import { BODY_BOTTOM, T, TILT, clamp, frameOf, hint, mainThread, prepareWorld, siteLayers, tile, touch, type Pt, type Site } from './physics-kit'

// ── 01 SPLASH ───────────────────────────────────────────────────────────────
// The word's dots are discs: static obstacles while home, dynamic once a swipe hits them. 1.5 s after the
// last hit the loose dots migrate home along a Hilbert-ranked path; a full splash re-forms as the next word.
const WORDS = ['DEPARTURES', 'ARRIVALS'], SL = 2.3, SY = 56
function homesOf(word: string): Pt[] {
  const adv = glyphMetrics().advance, left = (144 - textWidth(word) * SL) / 2, out: Pt[] = []
  ;[...word].forEach((ch, ci) => glyph(ch).forEach((row, gy) => row.forEach((on, gx) => {
    if (on) out.push([left + (ci * adv + gx + .5) * SL - .5, SY + (gy + .5) * SL - .5])
  })))
  return out
}
export const HOMES = WORDS.map(homesOf), CAP = Math.max(...HOMES.map(h => h.length)) + 1, PTR = CAP - 1
const splashR = new Float32Array(CAP).fill(SL * .46); splashR[PTR] = 4.5
export const sp = createParticles({ n: CAP, radius: splashR, bounds: [1, 12, 143, BODY_BOTTOM], restitution: .35, bounce: .25, friction: .8, g: 260, iterations: 2, maxSpeed: 320 })
export const S_HOME = particlesSize(sp), S_MODE = S_HOME + CAP, S_MX = S_MODE + CAP, S_MY = S_MX + CAP, S_G = S_MY + CAP
export const G_WORD = S_G, G_KICK = S_G + 1, G_MIG = S_G + 2, G_TARGET = S_G + 3, G_FULL = S_G + 4
export const HOME = 0, FREE = 1, FLYING = 2
const S_DT = 1 / 60, HALF = 7, S_PERIOD = 2 * HALF, S_LEN = Math.round(S_PERIOD / S_DT)
const SWIPE: Pt = [2, 2.55], SETTLE = Math.round(1.5 / S_DT), MIG_STEPS = Math.round(1.7 / S_DT)
/** Steps from m to n on the loop (a live world's folded step wraps). */
const since = (n: number, m: number) => { const d = n - m; return d < 0 ? d + S_LEN : d }

function placeWord(s: Float32Array, word: number) {
  const h = HOMES[word]
  for (let i = 0; i < CAP; i++) {
    if (i < h.length) { setParticle(sp, s, i, h[i][0], h[i][1], 0, 0, S_DT, P_STATIC); s[S_HOME + i] = i; s[S_MODE + i] = HOME }
    else { s[sp.K + i] = P_OFF; s[S_HOME + i] = -1; s[S_MODE + i] = -1 }
  }
  s[G_WORD] = word; s[G_MIG] = -1
}
// The migration is rebuilt from the state (start positions are stored), so a replay from a checkpoint finds it.
const migCache = new Map<string, { m: Migration; from: number[] }>()
const dotAt = (x: number, y: number): DotInstance => ({ x, y, r: 1, opacity: 1, color: 'value' })
function migrationOf(s: Float32Array): { m: Migration; from: number[] } {
  const from: number[] = []
  let sum = 0
  for (let i = 0; i < PTR; i++) if (s[S_MODE + i] === FLYING) { from.push(i); sum += s[S_MX + i] * 7 + s[S_MY + i] * 13 }
  const key = `${s[G_MIG]}|${s[G_TARGET]}|${s[G_FULL]}|${from.length}|${sum.toFixed(3)}`
  let hit = migCache.get(key)
  if (!hit) {
    const word = s[G_WORD], to = s[G_FULL] ? HOMES[s[G_TARGET]] : from.map(i => HOMES[word][s[S_HOME + i]])
    hit = { m: migrate(from.map(i => dotAt(s[S_MX + i], s[S_MY + i])), to.map(([x, y]) => dotAt(x, y)), { stagger: .4, arc: .22 }), from }
    if (migCache.size >= 4) migCache.delete(migCache.keys().next().value!)
    migCache.set(key, hit)
  }
  return hit
}
function land(s: Float32Array) {
  const { m, from } = migrationOf(s)
  if (s[G_FULL]) { placeWord(s, s[G_TARGET]); return }
  const h = HOMES[s[G_WORD]], homes = from.map(i => s[S_HOME + i])
  for (let k = 0; k < m.count; k++) {
    const i = from[m.fromIndex[k]], home = homes[m.toIndex[k]]
    setParticle(sp, s, i, h[home][0], h[home][1], 0, 0, S_DT, P_STATIC); s[S_HOME + i] = home; s[S_MODE + i] = HOME
  }
  s[G_MIG] = -1
}
function knock(s: Float32Array, i: number, vx: number, vy: number, n: number, salt: number) {
  const jx = (hash01(i, n, salt) - .5) * 90, jy = hash01(i, n, salt + 1)
  setParticle(sp, s, i, s[sp.X + i], s[sp.Y + i], vx * .32 + jx, vy * .32 - 30 - 70 * jy, S_DT, P_DYNAMIC)
  s[S_MODE + i] = FREE; s[G_KICK] = n
}
function splashStep(s: Float32Array, n: number, inp: StepInput) {
  const th = ((n * S_DT) % S_PERIOD) % HALF
  // the autopilot's swipe (only while nobody is playing): a vertical sweep that knocks every dot it passes
  if (inp.quiet > 4 && th >= SWIPE[0] && th < SWIPE[1]) {
    const span = SWIPE[1] - SWIPE[0], gx = -6 + ((th - SWIPE[0]) / span) * 156
    for (let i = 0; i < PTR; i++) if (s[S_MODE + i] === HOME && Math.abs(s[sp.X + i] - gx) < 2.6) knock(s, i, 0, -60, n, 3)
  }
  s[sp.K + PTR] = P_OFF
  inp.pointers.forEach((p, k) => {
    if (k === 0) { s[sp.X + PTR] = s[sp.PX + PTR] = p.x; s[sp.Y + PTR] = s[sp.PY + PTR] = p.y; s[sp.K + PTR] = P_STATIC }
    if (Math.hypot(p.vx, p.vy) < 25) return
    for (let i = 0; i < PTR; i++) {
      const dx = s[sp.X + i] - p.x, dy = s[sp.Y + i] - p.y
      if (dx * dx + dy * dy > 36) continue
      if (s[S_MODE + i] === HOME) knock(s, i, p.vx, p.vy, n, 7)
      else if (s[S_MODE + i] === FREE) { s[sp.PX + i] -= p.vx * S_DT * .3; s[sp.PY + i] -= p.vy * S_DT * .3 }
    }
  })
  if (inp.kick) for (let i = 0; i < PTR; i++) if (s[S_MODE + i] === HOME) knock(s, i, (s[sp.X + i] - 72) * 3, -80, n, 11)
  particlesStep(sp, s, S_DT, inp.gx, inp.gy)
  if (s[G_MIG] >= 0) { if (since(n, s[G_MIG]) >= MIG_STEPS) land(s); return }
  let free = 0, home = 0
  for (let i = 0; i < PTR; i++) { const m = s[S_MODE + i]; if (m === FREE) free++; else if (m === HOME) home++ }
  if (!free || since(n, s[G_KICK]) < SETTLE) return
  s[G_FULL] = home ? 0 : 1; s[G_TARGET] = home ? s[G_WORD] : (s[G_WORD] + 1) % WORDS.length; s[G_MIG] = n
  for (let i = 0; i < PTR; i++) if (s[S_MODE + i] === FREE) { s[S_MODE + i] = FLYING; s[sp.K + i] = P_OFF; s[S_MX + i] = s[sp.X + i]; s[S_MY + i] = s[sp.Y + i] }
}
export const splashWorld = createWorld({
  size: S_G + 8, dt: S_DT, lead: 1.2, period: S_PERIOD, every: 30, maxSteps: 1200, idle: Infinity, maxLiveSteps: 6,
  init: s => { placeWord(s, 0); s[G_KICK] = 0 },
  step: splashStep,
  // nothing to blend: the loop ends exactly on its start (word 0 at rest), and a live splash never heals
  blend: () => {},
})
const SPLASH_CAPTION = ['08:42  PLATFORM 3', '08:47  PLATFORM 1']
export const physicsSplash: WidgetPreset = {
  id: 'phys-splash', name: 'Physics Splash', label: 'SPLASH', numbered: true, ...tile, controls: touch('splash', 'Splash the word'), defaults: { ...TILT },
  prepare: prepareWorld(splashWorld),
  layers: ctx => {
    mainThread()
    const s = worldAt(splashWorld, ctx.t, frameOf(ctx, 'splash'), pureDraw(ctx), !ctx.reducedMotion), n = worldStep(splashWorld, ctx.t), sites: Site[] = []
    for (let i = 0; i < PTR; i++) {
      const m = s[S_MODE + i], x = s[sp.X + i], y = s[sp.Y + i]
      if (m === HOME) sites.push({ x, y, size: SL, tone: 'value' })
      else if (m === FREE) {
        const vx = (x - s[sp.PX + i]) / S_DT, vy = (y - s[sp.PY + i]) / S_DT, v = Math.hypot(vx, vy)
        // afterglow, not smear: one faint ghost a frame behind a fast dot
        if (v > 60) sites.push({ x: x - vx * .03, y: y - vy * .03, size: SL * .6, tone: 'faint' })
        sites.push({ x, y, size: SL, tone: 'mid', value: v })
      }
    }
    // the red goes to the three fastest loose dots (the splash's leading edge), the rest stay mid
    const loose = sites.filter(q => q.tone === 'mid' && q.value !== undefined).sort((a, b) => b.value! - a.value!)
    loose.forEach((q, j) => { if (j < 3 && q.value! > 35) q.tone = 'active'; q.value = undefined })
    if (s[G_MIG] >= 0) {
      const { m } = migrationOf(s), f = m.frame(clamp(since(n, s[G_MIG]) / MIG_STEPS, 0, 1))
      for (let k = 0; k < m.count; k++) { const w = k * MIGRATE_STRIDE; sites.push({ x: f[w], y: f[w + 1], size: SL, tone: f[w + 4] > .5 ? 'value' : 'mid' }) }
    }
    const word = s[G_MIG] >= 0 && s[G_FULL] ? s[G_TARGET] : s[G_WORD]
    // no two particles closer than the gap (the word's home dots are kept first)
    const pts = sites.map((q): Pt => [q.x, q.y]), kept = new Set(minGap(pts, SL))
    return [
      layer(T.text(SPLASH_CAPTION[word], 72, 34, { align: 'center' }), 'mid'),
      ...siteLayers(sites.filter((_, i) => kept.has(pts[i]))), ...hint(splashWorld, s, 'SPLASH'),
    ]
  },
}
