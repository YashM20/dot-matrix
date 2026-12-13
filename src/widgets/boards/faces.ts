/**
 * Board · FACES (#127, #661): six dot faces in the afterlight face's halftone (`faces-kit.ts`), each with its own character.
 * The eyes follow the pointer, or the last tap on a touch screen, and drift back to their own idle gaze when you go.
 * Blinks run on a seeded, uneven rhythm (`faces-motion.ts`). A tap (or Enter / Space) sets off the face's reaction,
 * which settles by itself: CALM winks, CURIOUS is surprised, SLEEPY jolts awake and yawns, PIP laughs, GRUMP turns
 * away in a huff and peeks back, BOBBLE wobbles on its spring with rolling eyes.
 * The mood follows the local hour: awake by day, drowsy at night (SLEEPY falls asleep); a tap wakes a face for a few
 * seconds. Goldens run at 09:41; `data.hour` pins another hour for snapshots (`pnpm snap face-sleepy --ctx
 * '{"data":{"hour":23}}'`). Reduced motion: no tracking, no reactions, slow blinks only.
 * The blush is the board's one red: it shows only while a face reacts to you.
 */
import { HENRY_AFTERLIGHT } from '../creditSources'
import type { Layer } from '../../engine/types'
import type { Control } from '../../engine/context'
import { clamp, mix } from '../../engine/math'
import { TAU, TILE, dim, layer, layoutFor, tileStyle, type WidgetContext, type WidgetPreset } from '../types'
import { caption } from '../captions'
import { faceLayers, restPose, sdBlob, sdCircle, sitesFor, smooth, type Look, type Pose, type Pt, type Sdf } from './faces-kit'
import {
  NO_INPUT, awakeAt, blinkAt, dayWord, ease, gazeAt, hourOf, makeBlinks, makeGazes, memory, pulse, readInput,
  type Blinks, type Gazes, type Memory,
} from './faces-motion'

const T = layoutFor(TILE)
const KEY = 'poke'

/** A face's character: its build, its habits and its reaction to a tap. */
interface Character {
  id: string; name: string; look: Look
  /** Resting expression while awake. */
  rest: { lid: number; curve: number; brow: Pt; slant: Pt; smile: number; open: number; mouthW: number; mouthX: number; tilt?: number }
  /** Lid when fully asleep (1: shut). */
  asleep: number
  /** How far the head turns and tilts after the gaze. */
  turn: number; tiltBy: number
  /** Breath period (s) and depth (cells). */
  breath: [number, number]
  gazes: Gazes; blinks: Blinks
  /** Reaction length (s), the pose change at age τ, and the caption while it runs. */
  dur: number
  react: (p: Pose, tau: number) => void
  word: (tau: number) => string
  /** Idle habits (a yawn now and then). */
  habit?: (p: Pose, t: number, alert: number) => void
  /** Rising Z's while asleep. */
  zz?: boolean
  /** Resting lids per eye while awake, when they differ (a lopsided face); else `rest.lid` for both. */
  lids?: Pt
  /** The caption while awake and idle, by hour (default `dayWord`). */
  mood?: (h: number) => string
}

/** `f` moved to (ox, oy) in head space. */
const shift = (f: Sdf, ox: number, oy: number): Sdf => {
  const g: Sdf = (x, y) => f(x - ox, y - oy), lo = f.floor
  if (lo) g.floor = (x, y) => lo(x - ox, y - oy)
  return g
}
const lerpPt = (p: Pt, to: number, k: number) => { p[0] = mix(p[0], to, k); p[1] = mix(p[1], to, k) }
/** A yawn at age τ: the mouth opens tall, the lids sink, the head tips back. Returns its envelope. */
function yawn(p: Pose, tau: number, k = 1): number {
  const y = pulse(tau, .55, .45, .8) * k
  if (y <= 0) return 0
  p.open = Math.max(p.open, .85 * y); p.mouthW = mix(p.mouthW, .7, y); p.smile = mix(p.smile, 0, y)
  lerpPt(p.lid, .8, y); lerpPt(p.curve, -.2, y); p.squash *= 1 + .04 * y; p.turnY -= .35 * y
  return y
}

const calm: Character = {
  id: 'face-calm', name: 'Calm',
  look: {
    head: sdBlob(43, 49), R: 40, cx: 71.5, cy: 80, skin: 'grey',
    eye: { dx: 17, y: -2, rx: 9, ry: 7, pupil: 3.8 }, brow: { gap: 6, half: 8, w: 3.6, arch: 1.5 },
    mouth: { y: 23, half: 11, depth: 4.5 }, cheek: { dx: 27, y: 12, r: 7.5 }, nose: { y: 10, r: 4.5 }, parallax: [5, 3.5], gloss: .12,
  },
  rest: { lid: .3, curve: 0, brow: [0, 0], slant: [1, 1], smile: .7, open: 0, mouthW: 1, mouthX: 0 },
  asleep: .85, turn: .5, tiltBy: .03, breath: [4.6, .6],
  gazes: makeGazes(11, 2.8, [.45, .3], [0, .05]), blinks: makeBlinks(21, 4.2, .3),
  dur: 1.4, word: () => 'WINK',
  react: (p, tau) => {
    const e = pulse(tau, .1, .75, .5)
    p.lid[1] = mix(p.lid[1], 1, e); p.curve[1] = mix(p.curve[1], .75, e); p.lid[0] *= 1 - .5 * e
    p.smile += .45 * e; p.mouthX += 3 * e; p.mouthW *= 1 + .12 * e
    p.brow[1] -= 1.5 * e; p.brow[0] += 2 * e; p.tilt -= .07 * e; p.blush = Math.max(p.blush, e)
  },
}

const curious: Character = {
  id: 'face-curious', name: 'Curious',
  look: {
    head: sdBlob(39, 51), R: 37, cx: 71.5, cy: 80, skin: 'grey',
    eye: { dx: 16, y: -6, rx: 10.5, ry: 11.5, pupil: 4.6 }, brow: { gap: 7, half: 8.5, w: 3.6, arch: 2.2 },
    mouth: { y: 27, half: 8, depth: 2.5 }, cheek: { dx: 25, y: 10, r: 6.5 }, nose: { y: 10, r: 3.5 }, parallax: [6, 4], gloss: .15,
  },
  rest: { lid: 0, curve: 0, brow: [0, 3.5], slant: [0, -1.5], smile: .15, open: .5, mouthW: .75, mouthX: 2 },
  asleep: .8, turn: 1, tiltBy: .14, breath: [3.8, .5],
  gazes: makeGazes(31, 1.3, [.85, .55], [.1, 0]), blinks: makeBlinks(41, 3.4, .05),
  dur: 1.55, word: () => 'OH',
  react: (p, tau) => {
    const e = pulse(tau, .07, .8, .6), pop = pulse(tau, .06, .05, .45)
    p.wide = 1 + .2 * e; p.pupil = 1 - .35 * e; p.lid[0] *= 1 - e; p.lid[1] *= 1 - e
    p.brow[0] += 5 * e; p.brow[1] += 4 * e; lerpPt(p.slant, -1, e)
    p.smile *= 1 - e; p.open = mix(p.open, .95, e); p.mouthW = mix(p.mouthW, .55, e); p.mouthX *= 1 - e
    p.bob -= 3 * pop; p.blush = .7 * e
  },
}

const sleepy: Character = {
  id: 'face-sleepy', name: 'Sleepy',
  look: {
    head: sdBlob(52, 41, 2.5), R: 38, cx: 71.5, cy: 86, skin: 'grey',
    eye: { dx: 20, y: -1, rx: 10, ry: 8, pupil: 4.2 }, brow: { gap: 6, half: 9, w: 3.6, arch: .8 },
    mouth: { y: 18, half: 7, depth: 2 }, cheek: { dx: 32, y: 11, r: 8 }, nose: { y: 8, r: 4 }, parallax: [4, 3], gloss: .1,
  },
  rest: { lid: .62, curve: -.8, brow: [0, 0], slant: [2, 2], smile: 0, open: 0, mouthW: 1.1, mouthX: 0 },
  asleep: 1, turn: .35, tiltBy: .02, breath: [5.2, .8], zz: true,
  gazes: makeGazes(51, 3.6, [.35, .2], [0, .25]), blinks: makeBlinks(61, 5.5, .4),
  dur: 3.9, word: tau => (tau < 1.9 ? 'HUH' : 'YAWN'),
  react: (p, tau) => {
    const jolt = pulse(tau, .06, .8, 2.2), pop = pulse(tau, .05, .08, .4), o = pulse(tau, .06, .35, .5)
    p.lid[0] *= 1 - jolt; p.lid[1] *= 1 - jolt; lerpPt(p.curve, 0, jolt); lerpPt(p.slant, 0, jolt)
    p.wide = 1 + .14 * pop; p.pupil = 1 - .25 * pop; p.brow[0] += 4 * jolt; p.brow[1] += 4 * jolt
    p.open = Math.max(p.open, .5 * o); p.mouthW *= 1 - .45 * o; p.bob -= 3 * pop; p.blush = .6 * jolt
    yawn(p, tau - 1.9)
  },
  // a yawn every 19 s while awake
  habit: (p, t, alert) => { if (alert > .5) yawn(p, ((t - 11) % 19 + 19) % 19, alert) },
}

const pip: Character = {
  id: 'face-pip', name: 'Pip',
  look: {
    head: smooth(6, sdCircle(0, 6, 41), sdCircle(-30, -28, 14), sdCircle(30, -28, 14)), R: 36, cx: 71.5, cy: 78, skin: 'white',
    eye: { dx: 15, y: 3, rx: 6, ry: 7.5, pupil: 0, dot: true },
    mouth: { y: 21, half: 6, depth: 2.6, cat: true }, cheek: { dx: 25, y: 15, r: 6.5 }, parallax: [5, 4], gloss: .4,
    // an even light, so the lower face (and an open laugh) stays white; the nose a dark dot
    ambient: .55, patches: [[0, 13.5, 2.8, 0]],
  },
  rest: { lid: 0, curve: 0, brow: [0, 0], slant: [0, 0], smile: .6, open: 0, mouthW: 1, mouthX: 0 },
  asleep: .8, turn: .8, tiltBy: .05, breath: [2.6, 1],
  gazes: makeGazes(71, 1.9, [.7, .45], [0, .05]), blinks: makeBlinks(81, 3.8, .1),
  dur: 1.7, word: () => 'HA HA',
  react: (p, tau) => {
    const e = pulse(tau, .08, 1.1, .5), hop = Math.abs(Math.sin(tau * TAU * 2.4)) * e
    lerpPt(p.lid, 1, e); lerpPt(p.curve, .8, e)
    p.open = mix(p.open, .8, e); p.mouthW = 1 + .7 * e; p.smile = mix(p.smile, .7, e)
    p.bob -= 4 * hop; p.squash = 1 - .05 * e * Math.cos(tau * TAU * 4.8); p.tilt += .06 * e * Math.sin(tau * TAU * 1.2); p.blush = e
  },
}

const grump: Character = {
  id: 'face-grump', name: 'Grump',
  look: {
    // a wide, boxy head with a heavy jaw; small eyes set close under low brows
    head: smooth(8, sdBlob(47, 38, 3), shift(sdBlob(41, 22, 2.5), 0, 22)), R: 36, cx: 71.5, cy: 82, skin: 'grey',
    eye: { dx: 15, y: -4, rx: 8.5, ry: 6.5, pupil: 3.9 }, brow: { gap: 5.5, half: 10, w: 3.6, arch: -.4 },
    mouth: { y: 22, half: 12, depth: 5 }, cheek: { dx: 29, y: 9, r: 7 }, nose: { y: 8, r: 5.5 }, parallax: [4, 3], gloss: .08,
  },
  rest: { lid: .4, curve: 0, brow: [0, 0], slant: [-3.4, -3.4], smile: -.75, open: 0, mouthW: .9, mouthX: 0 },
  asleep: .9, turn: .22, tiltBy: .015, breath: [5.8, .45],
  // long, sideways glances off to one side; rare, sharp blinks
  gazes: makeGazes(91, 3.4, [.85, .12], [.35, .12]), blinks: makeBlinks(101, 6.8, 0),
  dur: 2.6, word: () => 'HMPH', mood: h => (h >= 5 && h < 11 ? 'TOO EARLY' : dayWord(h)),
  react: (p, tau) => {
    // a scowl and a turn of the head away from you, then the eyes slide back to peek, blushing
    const e = pulse(tau, .12, 1.7, .7), scowl = pulse(tau, .08, .7, .5), peek = pulse(tau - .95, .25, .65, .6)
    const away = p.gx > 0 ? -1 : 1
    p.turnX = mix(p.turnX, .95 * away, e); p.turnY = mix(p.turnY, .15, e); p.tilt += .05 * away * e
    p.gx = mix(p.gx, mix(.9 * away, -.9 * away, peek), e); p.gy = mix(p.gy, .2, e)
    p.brow[0] -= 1.6 * scowl; p.brow[1] -= 1.6 * scowl; p.slant[0] -= 1.4 * scowl; p.slant[1] -= 1.4 * scowl
    lerpPt(p.lid, .62, scowl); p.smile = mix(p.smile, -.85, scowl); p.mouthX += 3 * away * e
    p.squash *= 1 - .03 * scowl; p.blush = Math.max(p.blush, peek)
  },
}

/** A damped spring at age τ: `f` Hz, settling over about `k` s. */
const spring = (tau: number, f: number, k: number) => (tau < 0 ? 0 : Math.sin(tau * TAU * f) * Math.exp(-tau / k))

const bobble: Character = {
  id: 'face-bobble', name: 'Bobble',
  look: {
    // a big round crown on a small chin, a bobblehead on a spring; eyes wide apart and high
    head: smooth(12, sdCircle(0, -6, 38), shift(sdBlob(22, 16), 0, 28)), R: 34, cx: 71.5, cy: 78, skin: 'grey',
    eye: { dx: 18, y: -8, rx: 8, ry: 8.5, pupil: 4.4 }, brow: { gap: 5, half: 8, w: 3.6, arch: 2 },
    mouth: { y: 20, half: 13, depth: 6 }, cheek: { dx: 26, y: 8, r: 6.5 }, nose: { y: 7, r: 3 }, parallax: [6.5, 4.5], gloss: .18,
  },
  // lopsided: one lid lower, one brow higher, the grin pulled to one side, the head cocked
  rest: { lid: .08, curve: 0, brow: [4, 2.5], slant: [-1, 0], smile: 1, open: 0, mouthW: 1, mouthX: 3, tilt: -.12 },
  lids: [.08, .3],
  asleep: .78, turn: 1.15, tiltBy: .14, breath: [2.2, .7],
  // quick, darting looks; frequent blinks, often doubled
  gazes: makeGazes(111, .85, [.9, .6], [0, -.05]), blinks: makeBlinks(121, 2.6, 0),
  dur: 2.5, word: tau => (tau < 1.3 ? 'WHOA' : 'HEH'),
  react: (p, tau) => {
    // the head springs side to side and settles; the eyes roll round twice, dazed, then the grin comes back
    const e = pulse(tau, .06, 1.5, .8), roll = pulse(tau, .05, 1, .45), daze = pulse(tau, .05, .6, .5)
    p.tilt += .22 * spring(tau, 1.5, .7); p.bob -= 3.5 * Math.max(0, spring(tau, 1.5, .5))
    p.squash = 1 + .06 * spring(tau + .08, 3, .4)
    const a = tau * TAU * 1.5
    p.gx = mix(p.gx, Math.cos(a), roll); p.gy = mix(p.gy, Math.sin(a) * .9, roll)
    p.wide = 1 + .08 * daze; p.pupil = 1 - .2 * roll; lerpPt(p.lid, 0, e)
    p.brow[0] += 2 * daze; p.brow[1] -= 1 * daze
    p.smile = mix(p.smile, .15, daze); p.mouthW = mix(p.mouthW, .8, daze); p.blush = Math.max(p.blush, e)
  },
}

/** The slow blink rhythm under reduced motion (the only motion then). */
const SLOW_BLINKS = makeBlinks(7, 7, 0)

/** Rising Z's beside a sleeping head: three on a 3.2 s cycle, fading as they rise. Each sits on whole card cells at a 2-cell lattice, so its strokes stay on the grid (#255). */
function zzz(c: Character, t: number, still: boolean): Layer[] {
  const { cx, cy } = c.look
  return [0, 1, 2].map(k => {
    const ph = still ? .15 + k * .35 : ((t / 3.2 + k / 3) % 1 + 1) % 1
    const z = T.big('Z', Math.round(cx + 28 + 14 * ph), Math.round(cy - 48 - 22 * ph), { lattice: 2 })
    return layer({ ...z, field: dim(z.field, .9 * (1 - ph)) }, 'idle')
  })
}

function draw(c: Character, mem: Memory, ctx: WidgetContext): Layer[] {
  const t = ctx.t, still = !!ctx.reducedMotion, h = hourOf(ctx), awake = awakeAt(h)
  const inp = still ? NO_INPUT : readInput(mem, ctx, KEY)
  const tau = t - inp.tap, reacting = tau >= 0 && tau < c.dur
  // a tap wakes a dozing face for a few seconds; being looked at (hover, focus) half wakes it
  const wake = tau >= 0 ? 1 - ease((tau - 4) / 2.5) : 0
  const alert = clamp(awake + Math.max(wake, inp.w * .55, inp.focus ? .55 : 0))
  const p = restPose(), r = c.rest

  // the gaze: the idle loop, or you (the pointer, the last tap, straight out under keyboard focus)
  const idle = still ? [0, 0] : gazeAt(c.gazes, t)
  let gx = idle[0], gy = idle[1] + (1 - alert) * .35
  if (inp.focus) { gx = 0; gy = .08 }
  if (inp.at) {
    let ax = (inp.at[0] - c.look.cx) / 50, ay = (inp.at[1] - c.look.cy - c.look.eye.y) / 42
    const m = Math.hypot(ax, ay)
    if (m > 1) { ax /= m; ay /= m }
    gx = mix(gx, ax, inp.w); gy = mix(gy, ay, inp.w)
  }
  p.gx = gx; p.gy = gy; p.turnX = gx * c.turn; p.turnY = gy * c.turn * .6; p.tilt = gx * c.tiltBy + (r.tilt ?? 0) * alert

  // the lids: the mood's rest, plus blinks (slower when drowsy, slowest under reduced motion)
  const blink = still ? blinkAt(SLOW_BLINKS, t, 4) : blinkAt(c.blinks, t, 1 + (1 - alert) * 1.2)
  const lidL = mix(c.asleep, c.lids?.[0] ?? r.lid, alert), lidR = mix(c.asleep, c.lids?.[1] ?? r.lid, alert), curve = mix(-.35, r.curve, alert)
  p.lid = [lidL + (1 - lidL) * blink, lidR + (1 - lidR) * blink]; p.curve = [curve, curve]
  p.brow = [r.brow[0], r.brow[1]]; p.slant = [r.slant[0] + (1 - alert), r.slant[1] + (1 - alert)]
  p.smile = r.smile * mix(.5, 1, alert); p.open = mix(.12, r.open, alert); p.mouthW = r.mouthW; p.mouthX = r.mouthX
  if (!still) p.bob = Math.sin(t * TAU / c.breath[0]) * c.breath[1] * mix(1.4, 1, alert)
  // the light: the sun from the upper right by day, a dimmer moon from the upper left at night
  p.light = mix(.66, 1, awake); p.side = mix(-1, 1, awake)

  if (!still) c.habit?.(p, t, alert)
  if (reacting) c.react(p, tau)
  const asleep = alert < .3 && !reacting
  const word = reacting ? c.word(tau) : asleep ? (c.asleep >= 1 ? 'ASLEEP' : 'DOZING') : alert < .75 ? 'DROWSY'
    : inp.focus ? 'HELLO' : inp.w > .5 ? 'WATCHING' : (c.mood ?? dayWord)(h)
  return [
    ...faceLayers(c.look, p, sitesOf(c)),
    ...(c.zz && asleep ? zzz(c, t, still) : []),
    caption(word),
  ]
}

const sites = new Map<string, Pt[]>()
const sitesOf = (c: Character) => { let s = sites.get(c.id); if (!s) sites.set(c.id, (s = sitesFor(c.look))); return s }

/** The whole card below the label is the face's button: a tap or a click sets off its reaction, so does Enter / Space. */
const poke = (name: string): Control[] => [{ key: KEY, kind: 'button', box: [0, 10, 144, 134], label: `Tap ${name}` }]
const FACE_STYLE = { ...tileStyle, sizeMin: .1, sizeMax: 1 }

/** A face's card, with a memory of its own (tests build a fresh one to compare against). */
export function facePreset(c: Character): WidgetPreset {
  const mem = memory()
  return {
    id: c.id, name: c.name, group: 'composite', inset: 'dark', chrome: 'dots', grid: TILE, style: FACE_STYLE, animated: true, fps: 24,
    credit: HENRY_AFTERLIGHT,
    defaults: { [KEY]: 0 }, controls: poke(c.name),
    layers: ctx => draw(c, mem, ctx),
  }
}

export const facesBoard: WidgetPreset[] = [calm, curious, sleepy, pip, grump, bobble].map(facePreset)
/** For tests and snapshots: the characters by id. */
export const faceCharacters = { calm, curious, sleepy, pip, grump, bobble }
