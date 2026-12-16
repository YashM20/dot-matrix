/**
 * Blog images: for every post and the blog index, a hero (`public/og/blog/<slug>-hero.png`, 1600×640, top of the
 * post) and a social card (`<slug>-social.png`, 1200×630, Open Graph and Twitter), plus `alt.json` (the alt text
 * the blog and `scripts/site/postbuild.ts` read). The hero is a PNG: the raster path has no WebP encoder (Node
 * built-ins only), and with a palette dot art stays small (5 to 11 kB each, `png` below), small enough for
 * `scripts/site/post-top-html.ts` to put a post's hero in the page's HTML (#779).
 *
 *   pnpm og:blog                     → every image + alt.json
 *   npx tsx scripts/og-blog.ts living-matter --out .snapshots/og-blog   → one post, elsewhere
 *
 * Each image is three samplings onto one raster, like `scripts/og.ts`: the post's pattern (an existing field: the
 * essay's sphere and metaballs, the IR plasma, the ripple solver, fbm noise) on a coarse grid, the title in smooth
 * dot type on a fine grid, and "MATRIX · BLOG" in small dot type. One `active` element per image is the accent.
 * The pattern fades out around the text, so the title always reads. Same input, same bytes: no clock, no random.
 *
 * A post behind a release flag (a draft, #554) gets its images too once it has art here, so they are ready the day the
 * flag goes on. Nothing links them while the flag is off: the blog shows a hero only on the post's page and
 * `scripts/site/postbuild.ts` writes pages (with their og:image) only for the posts the build shows.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateSync } from 'node:zlib'
import { place, textAt, textSize } from '../src/engine/layout'
import { createRipple, rippleSplat, rippleStep } from '../src/engine/life/ripple'
import { fbm2 } from '../src/engine/noise/gradient'
import { irProgram } from '../src/engine/ir'
import { squircleExponent } from '../src/engine/renderer/shapePath'
import { sampleLayers } from '../src/engine/sampler/gridSampler'
import type { DotStyle, Field, GridConfig, Layer } from '../src/engine/types'
import { blobs, sphere } from '../src/essay/figures/fields'
import { WORKFLOWS } from '../src/blog/ci-figures'
import { KP_FIXTURE } from '../src/data/aurora'
import { ALL_POSTS, BLOG } from '../src/blog/posts'
import { Raster } from './lib/raster'
import { theme, visible } from './lib/stats'

export const OUT = join('public', 'og', 'blog')
/** Image frame: size, margin, pattern pitch, title and tag dot pitch (px). */
interface Frame { w: number; h: number; m: number; pitch: number; tp: number; sp: number }
export const SOCIAL: Frame = { w: 1200, h: 630, m: 64, pitch: 14, tp: 5, sp: 4 }
export const HERO: Frame = { w: 1600, h: 640, m: 72, pitch: 16, tp: 6, sp: 5 }

/** What a post's pattern needs to know: the frame, its grid, and the px box the art should fill. */
interface Ctx { f: Frame; g: GridConfig; box: [x: number, y: number, w: number, h: number] }
interface Art { title: string; alt: { hero: string; social: string }; layers: (c: Ctx) => Layer[]; caret?: boolean }

/** A square-field in a px box, as u/v over the whole pattern grid. */
const inBox = (field: Field, { f, box: [x, y, w, h] }: Ctx): Field => place(field, x / f.w, y / f.h, w / f.w, h / f.h)
/** The px box → the box's own u/v (for `toneOf`, which sees the grid's u/v). */
const boxUV = ({ f, box: [x, y, w, h] }: Ctx, u: number, v: number): [number, number] => [(u * f.w - x) / w, (v * f.h - y) / h]
/** One big dot at box u/v (a site: a single bigger dot, not a cluster). */
const siteAt = (c: Ctx, bu: number, bv: number, size = 1.6): Layer => {
  const [x, y, w, h] = c.box, col = (x + bu * w) / c.f.pitch - .5, row = (y + bv * h) / c.f.pitch - .5
  return { field: () => 1, sites: [[col, row]], size, tone: 'active' }
}

/** The ripple solver after `steps` steps from a few drops; the height's size, so crests and troughs both read as rings. */
function rippleField(c: Ctx, drops: [x: number, y: number, amp: number][], steps: number): Field {
  const { cols: w, rows: h } = c.g, r = createRipple({ w, h, damp: .992 }), s = new Float32Array(r.size)
  drops.forEach(([x, y, amp], i) => {
    rippleSplat(r, s, x * (w - 1), y * (h - 1), amp, 2.5)
    for (let k = 0; k < (i === drops.length - 1 ? steps : 12); k++) rippleStep(r, s)
  })
  return (u, v) => Math.min(1, Math.abs(s[r.H + Math.round(v * (h - 1)) * w + Math.round(u * (w - 1))]) * 2.4)
}

/** The plasma program of the retired `ir-plasma` card (#221), kept so the post's image stays the same. */
const PLASMA_SRC = `// four interfering sines, folded into contour bands
let x = u * 7; let y = v * 6;
let s = sin(x + t) + sin(y * 1.3 - t * .7)
      + sin((x + y) * .7 + t * .5) + sin(length(x - 3.5, y - 3) * 1.8 - t);
.5 + .5 * sin(s * 1.6)`
const plasma = irProgram(PLASMA_SRC)
/** Recipe 8 of the Field IR cookbook, as the post prints it: six sparks on a circle, each with a halo. */
const SPARKS_SRC = `for i in 0..6 with glow = 0 {
  let a = t * .6 + i * TAU / 6;
  let x = u - .5 - .3 * cos(a); let y = v - .5 - .3 * sin(a);
  glow + .0015 / (x * x + y * y + .0015)
}`
const sparks = irProgram(SPARKS_SRC), SPARK_T = .9
/** A Stack well (the squares board's `sq-stack`), top row first: `#` a block, `=` the full row about to clear, `.` empty. */
const WELL = ['...###....', '....#.....', '..........', '..........', '..........', '#........#', '##...#..##', '###.###.##', '==========', '####.#####']
/** One big square dot per block, 4 or 3 pattern cells apart so the blocks sit on the dot grid, centred in the box. */
function well(c: Ctx): Layer[] {
  const [x, y, w] = c.box, k = Math.floor(w / (WELL[0].length * c.f.pitch)), size = k
  const c0 = Math.round(x / c.f.pitch + (w / c.f.pitch - k * WELL[0].length) / 2), r0 = Math.round(y / c.f.pitch + (w / c.f.pitch - k * WELL.length) / 2)
  const sites = (ch: string) => WELL.flatMap((row, j) => [...row].flatMap((s, i) => (s === ch ? [[c0 + i * k + (k - 1) / 2, r0 + j * k + (k - 1) / 2] as [number, number]] : [])))
  return [
    { field: () => .8, sites: sites('#'), size, tone: 'auto' },
    { field: () => 1, sites: sites('='), size, tone: 'active' },
  ]
}
/**
 * The faster-ci post's numbers (`WORKFLOWS` in src/blog/ci-figures.ts, its first figure): a pair of bars per workflow,
 * wall time before (faint) and after (grey), one dot every two pattern cells, on one axis to 1000 s. The accent is
 * the last dot of CI's after bar, the post's headline (a pull request's CI in about 90 s).
 */
function wallTimes(c: Ctx): Layer[] {
  const [x, y, w, h] = c.box, n = Math.floor(Math.min(w, h) / c.f.pitch), step = Math.floor(n / WORKFLOWS.length)
  // two cells in from the box's left edge, so the bars keep clear of the title's last letter
  const c0 = Math.round(x / c.f.pitch + (w / c.f.pitch - n) / 2) + 2, r0 = Math.round(y / c.f.pitch + (h / c.f.pitch - step * WORKFLOWS.length) / 2 + 1)
  const run = (secs: number, row: number) => Array.from({ length: Math.max(1, Math.round(secs / 1000 * (n - 3) / 2) + 1) }, (_, i) => [c0 + i * 2, row] as [number, number])
  const before = WORKFLOWS.flatMap((wf, i) => run(wf.before, r0 + i * step)), after = WORKFLOWS.flatMap((wf, i) => run(wf.after, r0 + i * step + 2))
  const ci = run(WORKFLOWS[0].after, r0 + 2), end = ci.pop()!
  return [
    { field: () => 1, sites: before, size: 1.5, tone: 'faint' },
    { field: () => .9, sites: after.filter(([u, v]) => u !== end[0] || v !== end[1]), size: 1.5, tone: 'auto' },
    { field: () => 1, sites: [end], size: 1.5, tone: 'active' },
  ]
}
/**
 * The live-data post's aurora strip (`live-aurora`, from its fixed sample in src/data/aurora.ts): the latest 3-hour Kp
 * slots as dot columns two pattern cells apart, as many as fit the box, each column's height its Kp out of 9. Storm
 * slots (Kp 5- and up) are a step brighter; the accent is the top dot of the tallest column, the Kp 7 storm.
 */
function kpStrip(c: Ctx): Layer[] {
  const [x, y, w, h] = c.box, n = Math.floor(Math.min(w, h) / c.f.pitch), cols = Math.min(KP_FIXTURE.length, Math.floor((n - 1) / 2) + 1)
  const kp = KP_FIXTURE.slice(-cols).map(r => r.Kp), rows = Math.floor((n - 1) / 2) + 1
  const c0 = Math.round(x / c.f.pitch + (w / c.f.pitch - 2 * (cols - 1)) / 2) - 1, base = Math.round(y / c.f.pitch + (h / c.f.pitch + 2 * (rows - 1)) / 2)
  const tallest = kp.indexOf(Math.max(...kp)), calm: [number, number][] = [], storm: [number, number][] = []
  let top: [number, number] = [0, 0]
  kp.forEach((k, i) => {
    const dots = 1 + Math.round(k / 9 * (rows - 1))
    for (let j = 0; j < dots; j++) {
      const at: [number, number] = [c0 + 2 * i, base - 2 * j]
      if (i === tallest && j === dots - 1) top = at; else (k >= 4.67 ? storm : calm).push(at)
    }
  })
  return [
    { field: () => .55, sites: calm, size: 1.5, tone: 'auto' },
    { field: () => 1, sites: storm, size: 1.5, tone: 'auto' },
    { field: () => 1, sites: [top], size: 1.5, tone: 'active' },
  ]
}
/** Where the reader holds the third metaball. */
const HELD = [.45, .47] as const, held = blobs(...HELD)
/** The program a new code layer in MAKE starts with, as the first-card guide prints it: diagonal bands. */
const bands = irProgram('.5 + .5 * sin(u * 12 + v * 4 - t * 2)')
/**
 * A MAKE frame on its canvas: faint canvas dots over the art box, a square frame of brighter dots with the new code
 * layer's bands running inside it, and the accent as the selection handle on the frame's bottom right corner.
 */
function makeFrame(c: Ctx): Layer[] {
  const a = .16, b = .84, edge = .02, inside = bands({ t: 1.3, data: {} })
  return [{
    field: inBox((u, v) => {
      if (u < a - edge || u > b + edge || v < a - edge || v > b + edge) return .14
      if (u < a + edge || u > b - edge || v < a + edge || v > b - edge) return .9
      return .1 + .8 * inside((u - a) / (b - a), (v - a) / (b - a))
    }, c), tone: 'auto',
  }, siteAt(c, b, b, 2.4)]
}
/**
 * The MATRIX mark (`src/site/brand/mark.svg`, which the registry ships as `matrix-logo`): its 25 dots as big sites
 * on a 5 × 5 grid in the art box, lit and unlit as in the mark, the accent at its centre.
 */
const MARK_SVG = readFileSync(join('src', 'site', 'brand', 'mark.svg'), 'utf8')
const MARK = [...MARK_SVG.matchAll(/<circle class="(\w+)" cx="([\d.]+)" cy="([\d.]+)"/g)].map(([, tone, x, y]) => ({ tone, i: (+x - 2) / 3, j: (+y - 2) / 3 }))
function mark(c: Ctx): Layer[] {
  const [x, y, w] = c.box, k = Math.floor(w / c.f.pitch / 5.5), c0 = Math.round(x / c.f.pitch + (w / c.f.pitch - 4 * k) / 2 - .5), r0 = Math.round(y / c.f.pitch + (w / c.f.pitch - 4 * k) / 2 - .5)
  const sites = (tone: string) => MARK.filter(d => d.tone === tone).map(d => [c0 + d.i * k, r0 + d.j * k] as [number, number])
  return [
    { field: () => 1, sites: sites('off'), size: k * .3, tone: 'faint' },
    { field: () => .9, sites: sites('on'), size: k * .6, tone: 'auto' },
    { field: () => 1, sites: sites('accent'), size: k * .75, tone: 'active' },
  ]
}

/**
 * The MCP guide's pulse: one beat of a heartbeat trace (the HEARTBEAT board, which an AI app drives through
 * `set_agent_state`) drawn as single dots, one pattern cell apart, with each jump filled so the spike reads as one
 * line. The accent is the top of the spike.
 */
function pulse(c: Ctx): Layer[] {
  const [x, y, w, h] = c.box, n = Math.floor(w / c.f.pitch), rows = Math.floor(h / c.f.pitch * .8)
  const bump = (at: number, wd: number, amp: number) => (s: number) => amp * Math.exp(-(((s - at) / wd) ** 2))
  const parts = [bump(.18, .045, .14), bump(.42, .012, -.16), bump(.46, .016, 1), bump(.5, .013, -.3), bump(.72, .06, .24)]
  const c0 = Math.round(x / c.f.pitch), base = Math.round(y / c.f.pitch + h / c.f.pitch * .66)
  const rowOf = (i: number) => base - Math.round(parts.reduce((sum, f) => sum + f(i / (n - 1)), 0) * rows * .72)
  const trace: [number, number][] = []
  let top: [number, number] = [c0, base], prev = rowOf(0)
  for (let i = 0; i < n; i++) {
    const r = rowOf(i)
    for (let k = Math.min(prev, r) + 1; k < Math.max(prev, r); k++) trace.push([c0 + i, k])
    trace.push([c0 + i, r]); if (r < top[1]) top = [c0 + i, r]
    prev = r
  }
  return [
    { field: () => .85, sites: trace.filter(([u, v]) => u !== top[0] || v !== top[1]), size: 1.3, tone: 'auto' },
    { field: () => 1, sites: [top], size: 2, tone: 'active' },
  ]
}

/** Word lengths (pattern cells) of the three text lines under the card, one cell apart. */
const RAIL_WORDS = [[4, 2, 5, 2, 3, 4], [3, 5, 2, 4, 6], [5, 3, 4]]
/**
 * The card-pages post's card page on a phone (#654): the card's square in faint dots two cells apart (it hasn't drawn
 * yet), and under it the rail's text as runs of bright dots, one per cell, which the built HTML paints first. The
 * accent is the first dot of the first line, the blurb that is the page's largest paint.
 */
function railPage(c: Ctx): Layer[] {
  const [x, y, w] = c.box, n = Math.floor(w / c.f.pitch), side = Math.floor(n * .56 / 2) * 2, c0 = Math.round(x / c.f.pitch)
  // the card, a 4-cell gap and three lines 3 cells apart, centred down the box
  const r0 = Math.round(y / c.f.pitch) + Math.floor((n - side - 12) / 2), left = c0 + Math.round((n - side) / 2), card: [number, number][] = []
  for (let j = 0; j <= side; j += 2) for (let i = 0; i <= side; i += 2) card.push([left + i, r0 + 1 + j])
  const text: [number, number][] = []
  RAIL_WORDS.forEach((words, k) => {
    let at = left
    for (const len of words) { for (let i = 0; i < len && at + i <= left + side; i++) text.push([at + i, r0 + side + 5 + k * 3]); at += len + 1 }
  })
  const first = text.shift()!
  return [
    { field: () => 1, sites: card, size: 1.1, tone: 'faint' },
    { field: () => .9, sites: text, size: .8, tone: 'auto' },
    { field: () => 1, sites: [first], size: 1.1, tone: 'active' },
  ]
}

export const ART: Record<string, Art> = {
  'dot-matrix-essay': {
    title: 'Ditherpunk for UI',
    alt: {
      hero: 'A lit sphere drawn in grey dots, brighter at the top left, with a red dot where the light comes from. The title reads Ditherpunk for UI.',
      social: 'Ditherpunk for UI in white dot type, next to a lit sphere drawn in grey dots and one red dot.',
    },
    // the figure's sphere, zoomed in a little so it fills the box
    layers: c => [{ field: inBox((u, v) => sphere(.1 + .8 * u, .1 + .8 * v), c), tone: 'auto' }, siteAt(c, .12, .07, 2)],
  },
  'build-your-own-dot-engine': {
    title: 'Build your own dot engine',
    alt: {
      hero: 'Three metaballs drawn in dots, two grey and one red, with the red one touching a grey one. The title reads Build your own dot engine.',
      social: 'Build your own dot engine in white dot type, next to three metaballs drawn in dots, one of them red.',
    },
    layers: c => [{
      // the figure's field, zoomed to its middle so the three blobs fill the box
      field: inBox((u, v) => held(.18 + .64 * u, .16 + .64 * v), c), tone: 'auto',
      toneOf: (_, u, v) => { const [bu, bv] = boxUV(c, u, v); return Math.hypot(.18 + .64 * bu - HELD[0], .16 + .64 * bv - HELD[1]) < .1 ? 'active' : undefined },
    }],
  },
  'a-tiny-language-for-dots': {
    title: 'A tiny language for dots',
    alt: {
      hero: 'Grey plasma bands drawn in dots from a short formula, behind the title A tiny language for dots and a red text cursor.',
      social: 'A tiny language for dots in white dot type with a red cursor, over grey plasma bands drawn in dots.',
    },
    layers: () => [{ field: plasma({ t: 1.3, data: {} }), tone: 'auto' }],
    caret: true,
  },
  'living-matter': {
    title: 'Living matter',
    alt: {
      hero: 'Rings of grey dots spread across water from three drops, with a red dot where the last drop fell. The title reads Living matter.',
      social: 'Living matter in white dot type, next to rings of grey dots spreading from drops and one red dot.',
    },
    layers: c => {
      const [x, y, w, h] = c.box, at = (bu: number, bv: number): [number, number] => [(x + bu * w) / c.f.w, (y + bv * h) / c.f.h]
      const drops: [number, number, number][] = [[...at(.2, .75), 1.4], [...at(.85, .2), 1.2], [...at(.55, .45), 1.6]]
      return [{ field: rippleField(c, drops, 18), tone: 'auto' }, siteAt(c, .55, .45, 2)]
    },
  },
  'field-ir-cookbook': {
    title: 'Field IR cookbook',
    alt: {
      hero: 'Six sparks drawn in grey dots circle a center, each with a halo of smaller dots, and one spark is red. The title reads Field IR cookbook.',
      social: 'Field IR cookbook in white dot type, next to six sparks drawn in dots on a circle, one of them red.',
    },
    // the post's orbiting sparks recipe, lifted so the halos read at this size; the first spark, halo and all, is the accent
    layers: c => {
      const a = SPARK_T * .6, glow = sparks({ t: SPARK_T, data: {} }), sx = .5 + .3 * Math.cos(a), sy = .5 + .3 * Math.sin(a)
      return [{
        field: inBox((u, v) => Math.min(1, glow(u, v) * 1.8), c), tone: 'auto',
        toneOf: (_, u, v) => { const [bu, bv] = boxUV(c, u, v); return Math.hypot(bu - sx, bv - sy) < .09 ? 'active' : undefined },
      }]
    },
  },
  'behind-the-boards': {
    title: 'Behind the boards',
    alt: {
      hero: 'Square dots stacked into blocks in a well, with one full row in red and a T-shaped piece falling from above. The title reads Behind the boards.',
      social: 'Behind the boards in white dot type, next to square dots stacked into blocks, with one full row in red.',
    },
    layers: well,
  },
  'faster-ci': {
    title: 'Faster CI on free runners',
    alt: {
      hero: 'Five pairs of bars drawn in dots, a long dim one for how long each workflow took before and a short bright one for after, with a red dot at the end of the shortest. The title reads Faster CI on free runners.',
      social: 'Faster CI on free runners in white dot type, next to pairs of dot bars, long dim ones for before and short bright ones for after, and one red dot.',
    },
    layers: wallTimes,
  },
  'make-your-first-card': {
    title: 'Make your first card',
    alt: {
      hero: 'A square frame drawn in bright dots on a canvas of faint dots, with diagonal bands of grey dots inside it and a red handle on its bottom right corner. The title reads Make your first card.',
      social: 'Make your first card in white dot type, next to a square frame of dots with diagonal bands inside it and a red handle on one corner.',
    },
    layers: makeFrame,
  },
  'shadcn-registry': {
    title: 'MATRIX cards for shadcn',
    alt: {
      hero: 'The MATRIX mark drawn in big dots: an M on a 5 by 5 grid of grey dots, with one red dot at its centre. The title reads MATRIX cards for shadcn.',
      social: 'MATRIX cards for shadcn in white dot type, next to the MATRIX mark: an M in big dots with one red dot at its centre.',
    },
    layers: mark,
  },
  'mcp-server': {
    title: 'Matrix in your AI app',
    alt: {
      hero: 'One beat of a heartbeat trace drawn in grey dots: a small bump, a tall spike and a wider bump, with a red dot at the top of the spike. The title reads Matrix in your AI app.',
      social: 'Matrix in your AI app in white dot type, next to one beat of a heartbeat trace in grey dots with a red dot at the top of the spike.',
    },
    layers: pulse,
  },
  'live-data': {
    title: 'How the live cards get their data',
    alt: {
      hero: 'Columns of grey dots for the planetary K-index over the last few days: one bright bump, a lull, then a storm at the right edge, with a red dot on top of the tallest column. The title reads How the live cards get their data.',
      social: 'How the live cards get their data in white dot type, next to columns of grey dots that end in a storm, with one red dot on the tallest.',
    },
    layers: kpStrip,
  },
  'card-pages-in-under-a-second': {
    title: 'Card pages in under a second',
    alt: {
      hero: 'A card page on a phone drawn in dots: a square of faint dots where the card will draw, and under it three lines of bright dots for the text, with a red dot at the start of the first line. The title reads Card pages in under a second.',
      social: 'Card pages in under a second in white dot type, next to a square of faint dots with three lines of bright dots under it and one red dot.',
    },
    layers: railPage,
  },
  [BLOG.slug]: {
    title: 'Long reads in dots',
    alt: {
      hero: 'Patches of grey dots from a noise field on a dark board, with one red dot. The title reads Long reads in dots.',
      social: 'The Matrix blog. Long reads in dots in white dot type, over patches of grey dots and one red dot.',
    },
    layers: c => [
      { field: (u, v) => { const n = .5 + .5 * fbm2(u * c.f.w / 260, v * c.f.h / 260, 4, 7); return n < .42 ? 0 : (n - .42) * 2.4 }, tone: 'auto' },
      siteAt(c, .62, .3, 2),
    ],
  },
}

/** Greedy word wrap into as few lines as `max` characters allows, then balanced so the lines are about even. */
function wrap(s: string, max: number): string[] {
  const greedy = (n: number) => s.split(/\s+/).reduce<string[]>((lines, w) => {
    const last = lines[lines.length - 1]
    if (last !== undefined && (last + ' ' + w).length <= n) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w)
    return lines
  }, [])
  const lines = greedy(max).length
  for (let n = Math.ceil(s.length / lines); n < max; n++) if (greedy(n).length <= lines) return greedy(n)
  return greedy(max)
}

const pattern = (p: number): DotStyle => ({ shape: 'squircle', cornerRoundness: .25, sizeMin: p * .08, sizeMax: p * .39, opacityMode: 'fromValue', quantizeSteps: 5 })
const typeStyle = (p: number): DotStyle => ({ shape: 'circle', sizeMin: 0, sizeMax: p * .44, opacityMode: 'fromValue', quantizeSteps: 5 })
const smoothstep = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t) }

/** One image: pattern, then title and tag on top. */
export function blogImage(slug: string, f: Frame): Raster {
  const art = ART[slug]
  if (!art) throw new Error(`no art for ${slug}`)
  const out = new Raster(f.w, f.h, theme.bg)
  const draw = (layers: Layer[], g: GridConfig, style: DotStyle, ox = 0, oy = 0) => {
    const n = style.shape === 'circle' ? 2 : squircleExponent(style.cornerRoundness ?? 0)
    for (const d of sampleLayers(layers, g, style, theme)) if (visible(d)) out.dot(ox + d.x, oy + d.y, d.r, n, d.color, d.opacity)
  }

  // the art box: a square on the right, the height of the frame less half a margin each side
  const side = f.h - f.m, box: Ctx['box'] = [f.w - f.m / 2 - side, f.m / 2, side, side]
  // title: smooth (10×14) glyphs, bottom left, on the tp grid, in the column left of the art box
  const tg: GridConfig = { cols: Math.floor(f.w / f.tp), rows: Math.floor(f.h / f.tp), pitch: f.tp }
  const adv = 12, lineH = 14 + 5, m = Math.round(f.m / f.tp)
  const lines = wrap(art.title.toUpperCase(), Math.floor((box[0] / f.tp - m + 2) / adv))
  const top = tg.rows - m - lines.length * lineH + 5
  const title: Layer[] = lines.map((line, i) => ({ field: textAt(tg, line, m, top + i * lineH, { smooth: true }), tone: 'value' }))
  const lastW = textSize(lines[lines.length - 1], { smooth: true })[0]
  if (art.caret) title.push({ field: textAt(tg, '_', m + lastW + 2, top + (lines.length - 1) * lineH, { smooth: true }), tone: 'active' })
  const titleW = Math.max(...lines.map(l => textSize(l, { smooth: true })[0])) + (art.caret ? 12 : 0)
  // the tag: 5×7 glyphs, top left, on the sp grid
  const sg: GridConfig = { cols: Math.floor(f.w / f.sp), rows: Math.floor(f.h / f.sp), pitch: f.sp }
  const tag = 'MATRIX · BLOG', sm = Math.round(f.m / f.sp)
  const keep: [number, number, number, number][] = [
    [m * f.tp, top * f.tp, (m + titleW) * f.tp, (top + lines.length * lineH - 5) * f.tp],
    [sm * f.sp, sm * f.sp, (sm + textSize(tag)[0]) * f.sp, (sm + 7) * f.sp],
  ]

  // pattern: a coarse grid over the whole frame; its art box sits right of the title
  const g: GridConfig = { cols: Math.floor(f.w / f.pitch), rows: Math.floor(f.h / f.pitch), pitch: f.pitch }
  const ox = (f.w - g.cols * f.pitch) / 2, oy = (f.h - g.rows * f.pitch) / 2
  const ctx: Ctx = { f, g, box }
  const pad = f.pitch * 1.5, fade = f.pitch * 7
  const clear = (u: number, v: number) => {
    const x = ox + (u * (g.cols - 1) + .5) * f.pitch, y = oy + (v * (g.rows - 1) + .5) * f.pitch
    let d = Infinity
    for (const [x0, y0, x1, y1] of keep) d = Math.min(d, Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(y0 - y, 0, y - y1)))
    return smoothstep(pad, pad + fade, d)
  }
  const art0 = art.layers(ctx).map(l => (l.sites ? l : { ...l, field: ((u, v) => l.field(u, v) * clear(u, v)) as Field }))
  draw(art0, g, pattern(f.pitch), ox, oy)
  draw(title, tg, typeStyle(f.tp))
  draw([{ field: textAt(sg, tag, sm, sm), tone: 'idle' }], sg, typeStyle(f.sp))
  return out
}

const pngChunk = (type: string, data: Buffer) => {
  const td = Buffer.concat([Buffer.from(type), data]), len = Buffer.alloc(4), crc = Buffer.alloc(4)
  len.writeUInt32BE(data.length); crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
/** A whole PNG from its colour type (2 RGB, 3 palette), its filtered rows and, for type 3, its palette. */
function pngFile(w: number, h: number, type: 2 | 3, raw: Buffer, palette?: Buffer): Buffer {
  const hdr = Buffer.alloc(13); hdr.writeUInt32BE(w, 0); hdr.writeUInt32BE(h, 4); hdr.set([8, type, 0, 0, 0], 8)
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), pngChunk('IHDR', hdr), ...(palette ? [pngChunk('PLTE', palette)] : []),
    pngChunk('IDAT', deflateSync(raw, { level: 9, memLevel: 9 })), pngChunk('IEND', Buffer.alloc(0))])
}

/**
 * The raster as a PNG, deterministic. Dot art has few colours (a hero has 21 to 42: five dot sizes, their edges and
 * the accent), so up to 256 colours go into a palette, one byte a pixel: the same pixels in about a third of the RGB
 * file (#779). With more colours it is RGB with per-row adaptive filters.
 */
export function png(r: Raster): Buffer {
  const { w, h } = r, px = new Uint8Array(w * h * 3)
  for (let i = 0; i < px.length; i++) px[i] = Math.max(0, Math.min(255, Math.round(r.data[i])))
  return pngIndexed(px, w, h) ?? pngRgb(px, w, h)
}

/** The palette form (most used colour first, rows unfiltered), or undefined past 256 colours. */
function pngIndexed(px: Uint8Array, w: number, h: number): Buffer | undefined {
  const count = new Map<number, number>(), at = (i: number) => (px[i * 3] << 16) | (px[i * 3 + 1] << 8) | px[i * 3 + 2]
  for (let i = 0; i < w * h; i++) { const c = at(i); count.set(c, (count.get(c) ?? 0) + 1); if (count.size > 256) return undefined }
  const colors = [...count].sort((a, b) => b[1] - a[1] || a[0] - b[0]).map(([c]) => c), index = new Map(colors.map((c, i) => [c, i]))
  const raw = Buffer.alloc((w + 1) * h) // each row starts with filter byte 0
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw[y * (w + 1) + 1 + x] = index.get(at(y * w + x))!
  return pngFile(w, h, 3, raw, Buffer.from(colors.flatMap(c => [c >> 16, (c >> 8) & 255, c & 255])))
}

function pngRgb(px: Uint8Array, w: number, h: number): Buffer {
  const stride = w * 3, raw = Buffer.alloc((stride + 1) * h), rows = [0, 1, 2, 3, 4].map(() => new Uint8Array(stride))
  const paeth = (a: number, b: number, c: number) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c }
  for (let y = 0; y < h; y++) {
    let best = 0, bestSum = Infinity
    for (let t = 0; t < 5; t++) {
      let sum = 0
      for (let i = 0; i < stride; i++) {
        const x = px[y * stride + i], a = i >= 3 ? px[y * stride + i - 3] : 0, b = y ? px[(y - 1) * stride + i] : 0, c = y && i >= 3 ? px[(y - 1) * stride + i - 3] : 0
        const v = (x - [0, a, b, (a + b) >> 1, paeth(a, b, c)][t]) & 255
        rows[t][i] = v; sum += v < 128 ? v : 256 - v
      }
      if (sum < bestSum) { bestSum = sum; best = t }
    }
    raw[y * (stride + 1)] = best; raw.set(rows[best], y * (stride + 1) + 1)
  }
  return pngFile(w, h, 2, raw)
}

if (/[\\/]scripts[\\/]og-blog\.ts$/.test(process.argv[1] ?? '')) {
  const args = process.argv.slice(2), o = args.indexOf('--out'), dir = o >= 0 ? args.splice(o, 2)[1] : OUT
  // every post, and a flagged one (a draft) once it has art; a post with no flag must have art, so it throws without
  const slugs = args.length ? args : [...ALL_POSTS.filter(p => !p.flag || p.slug in ART).map(p => p.slug), BLOG.slug]
  mkdirSync(dir, { recursive: true })
  for (const slug of slugs) for (const [kind, f] of [['hero', HERO], ['social', SOCIAL]] as const) {
    const file = join(dir, `${slug}-${kind}.png`), buf = png(blogImage(slug, f))
    writeFileSync(file, buf)
    console.log(`${file} ${f.w}×${f.h} ${(buf.length / 1024).toFixed(1)} kB`)
  }
  if (!args.length) {
    const alt = Object.fromEntries(Object.entries(ART).map(([slug, a]) => [slug, a.alt]))
    writeFileSync(join(dir, 'alt.json'), JSON.stringify(alt, null, 2) + '\n')
  }
}
