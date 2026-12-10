/**
 * The faster-ci post's three figures (#554) and the card-pages post's LCP figure (#654), as plain layers: `FigCi.tsx`
 * draws them, `scripts/verify/blog-posts.ts` checks them in Node. Every figure is Field → Grid Sampler → Renderer: bars are dot sites, words and numbers go
 * through `textAt` on whole cells, so each glyph pixel is one grid dot.
 *
 * Every number below is quoted from docs/blog/faster-ci.md or issue #554 (and PRs #546, #552 it cites), or for
 * `lcp-by-pr` from #617 and its PRs, with where it
 * comes from next to it. Nothing is interpolated: where only a range is known (the probe shards), the figure draws the
 * range and not invented bars inside it. Before is grey (`mid`), after is `value`; the one accent marks the thing that
 * sets the wall time (the last shard, the gate).
 */
import type { GridConfig, Layer, Tone } from '../engine/types'
import { layer, layoutFor } from '../widgets/types'
import type { CiFigureId } from './ci-shapes'

export type { CiFigureId }

export interface CiFigure { grid: GridConfig; layers: Layer[]; /** What the figure shows, for screen readers. */ label: string }

/**
 * Two widths per figure, picked by how wide the figure is on screen (`FigCi.tsx`, `NARROW_BELOW` in ./ci-shapes.ts).
 * At the wide 224 cells a 360 px phone draws a cell about 1.3 px across, so the 5×7 text is a smudge; the narrow
 * layout is 126 cells (about 2.3 px a cell there, close to the 2.9 px of the wide one on a desktop column) with short
 * labels that fit it. Same numbers, same tones, same one accent.
 */
export const COLS = { wide: 224, narrow: 126 } as const
const PITCH = 4
const GLYPH_H = 7
/** Bar dots (a run of sites) and the dotted wait, per layout: narrow, a dot every 3 cells, so a bar still tells 29 s from 42 s. */
const DOTS = {
  wide: { bar: { spacing: 4, size: 3.2 }, wait: { spacing: 4, size: 1.4 }, end: 4 },
  narrow: { bar: { spacing: 3, size: 2.4 }, wait: { spacing: 3, size: 1.1 }, end: 3 },
} as const
type Dots = (typeof DOTS)[keyof typeof DOTS]
const T0 = layoutFor({ cols: COLS.wide, rows: 1, pitch: PITCH })
const width = (s: string) => T0.size(s)[0]

/** A horizontal bar of dot sites from x0 to x1 (cells) on row y; `sparse` draws it as a dotted wait. */
function bar(T: ReturnType<typeof layoutFor>, d: Dots, x0: number, x1: number, y: number, tone: Tone, sparse = false): Layer {
  return layer(T.dotLine(x0, y, Math.max(x0, x1), y, sparse ? d.wait : d.bar), tone)
}
/** The legend at the top: a dot and a word per tone, and the unit on the right. */
function legend(T: ReturnType<typeof layoutFor>, d: Dots, W: number, items: [string, Tone][], unit: string): Layer[] {
  const out: Layer[] = []
  let x = 2
  for (const [word, tone] of items) {
    out.push(layer(T.dots([[x + 1, 3]], d.bar.size), tone), layer(T.text(word, x + 6, 0), 'idle'))
    x += 6 + width(word) + 8
  }
  out.push(layer(T.text(unit, W - 3, 0, { align: 'right' }), 'idle'))
  return out
}

// ── 1 · ci-before-after ──────────────────────────────────────────────────────
/**
 * Wall time per workflow, before and after, from the post's "The numbers" table. Where the after is a range, the
 * slower end: the figure should not flatter.
 * - CI, push to gate: "212 s (312 s with the frame budget)" → "92 s". The after includes the frame budget job, so the
 *   before with it (312 s) is the fair one.
 * - Probes, full run on a PR: "980 s" → "226 to 272 s".
 * - Probes, one-card PR: "440 s" → "130 to 157 s".
 * - Lighthouse, 23 routes: "429 to 447 s" → "167 to 199 s" (the before after #527, 447 s, as in the probes row).
 * - SEO audit: "772 s" → "181 s".
 */
export const WORKFLOWS: readonly { name: string; short: string; before: number; after: number }[] = [
  { name: 'CI, PUSH TO GATE', short: 'CI', before: 312, after: 92 },
  { name: 'PROBES, FULL RUN', short: 'ALL PROBES', before: 980, after: 272 },
  { name: 'PROBES, ONE CARD', short: 'ONE CARD', before: 440, after: 157 },
  { name: 'LIGHTHOUSE', short: 'LIGHTHOUSE', before: 447, after: 199 },
  { name: 'SEO AUDIT', short: 'SEO AUDIT', before: 772, after: 181 },
]

export function ciBeforeAfter(narrow = false): CiFigure {
  const W = narrow ? COLS.narrow : COLS.wide
  const top = 12, step = 24, max = 1000, x0 = 2, x1 = W - 4
  const grid: GridConfig = { cols: W, rows: top + WORKFLOWS.length * step + GLYPH_H + 2, pitch: PITCH }
  const T = layoutFor(grid), x = (s: number) => x0 + (s / max) * (x1 - x0)
  const d = narrow ? DOTS.narrow : DOTS.wide, out = legend(T, d, W, [['BEFORE', 'mid'], ['AFTER', 'value']], narrow ? 'S' : 'SECONDS')
  WORKFLOWS.forEach((w, i) => {
    const r = top + i * step, after = `${w.after}`, arrow = `${w.before} → `
    out.push(
      layer(T.text(narrow ? w.short : w.name, x0, r), 'idle'),
      layer(T.text(after, W - 3, r, { align: 'right' }), 'value'),
      layer(T.text(arrow, W - 3 - width(after), r, { align: 'right' }), 'mid'),
      bar(T, d, x0 + 1, x(w.before), r + 11, 'mid'),
      bar(T, d, x0 + 1, x(w.after), r + 16, 'value'),
    )
  })
  const axis = top + WORKFLOWS.length * step
  // narrow, the axis every 500 s (250 s apart, 750 and 1000 would touch)
  for (const s of narrow ? [0, 500, 1000] : [0, 250, 500, 750, 1000]) out.push(layer(T.text(String(s), Math.round(x(s)), axis, { align: s === 0 ? 'left' : s === max ? 'right' : 'center' }), 'faint'))
  const label = `Wall time in seconds, before and after: ${WORKFLOWS.map(w => `${w.name.toLowerCase()} ${w.before} to ${w.after}`).join('; ')}.`
  return { grid, layers: out, label }
}

// ── 2 · probe-shards ─────────────────────────────────────────────────────────
/**
 * When the probe shards finish. Only the first and the last shard's end are on record, so the figure draws those two
 * and the span between them (runners idle, waiting for the slowest). Post, "Shards balanced by measured time": "The
 * shard spread went from 47 to 407 s down to 146 to 183 s"; 9 shards before (#554, "static hand-assigned shard numbers
 * across 9 shards"), 15 after ("a small packer fills up to 15 shards"; #554 run 47531494438, "15-shard spread").
 */
export const SHARDS: readonly { name: string; shards: number; first: number; last: number; tone: Tone }[] = [
  { name: 'BEFORE', shards: 9, first: 47, last: 407, tone: 'mid' },
  { name: 'AFTER', shards: 15, first: 146, last: 183, tone: 'value' },
]

export function probeShards(narrow = false): CiFigure {
  const W = narrow ? COLS.narrow : COLS.wide
  const top = 12, step = 30, max = 420, x0 = 2, x1 = W - 4
  const grid: GridConfig = { cols: W, rows: top + SHARDS.length * step - 4, pitch: PITCH }
  const T = layoutFor(grid), x = (s: number) => x0 + (s / max) * (x1 - x0)
  const d = narrow ? DOTS.narrow : DOTS.wide, out = legend(T, d, W, narrow ? [['SHARD ENDS', 'faint'], ['LAST', 'active']] : [['SHARDS ENDING', 'faint'], ['LAST SHARD', 'active']], narrow ? 'S' : 'SECONDS')
  SHARDS.forEach((s, i) => {
    const r = top + i * step, y = r + 12
    out.push(
      layer(T.text(`${s.name} · ${s.shards} SHARDS`, x0, r), 'idle'),
      bar(T, d, x0 + 1, x(s.first), y, s.tone),
      bar(T, d, x(s.first) + 3, x(s.last) - 3, y, 'faint', true),
      layer(T.dots([[x(s.last), y]], d.end), 'active'),
      layer(T.text(String(s.first), Math.round(x(s.first)), y + 4, { align: 'right' }), s.tone),
      // the last end's number sits right of its dot, or left of it when it would run off the figure
      layer(T.text(String(s.last), Math.round(x(s.last)), y + 4, { align: x(s.last) + width(String(s.last)) > W - 3 ? 'right' : 'left' }), 'active'),
    )
  })
  const label = `When the probe shards finish, in seconds: ${SHARDS.map(s => `${s.name.toLowerCase()}, ${s.shards} shards ending between ${s.first} and ${s.last}`).join('; ')}. A run waits for its last shard.`
  return { grid, layers: out, label }
}

// ── 3 · ci-timeline ──────────────────────────────────────────────────────────
interface Job { name: string; /** The name in the narrow layout. */ short?: string; secs: number; /** A wait before the job ends, drawn dotted (the old gate's queue). */ waitFrom?: number; gate?: boolean }
/**
 * The CI jobs of one push on one time axis. Bars start at 0: the jobs fan out together, so each bar is the job's own
 * duration, and runner start offsets show up only in the run's total.
 * Before: main run 47330189060, 212 s to the gate (#552's table and #554: verify 159, typecheck + lint 60, build +
 * site checks 78, mcp 36 plus React Doctor 43 on its own runner, the gate "3 plus its wait for a runner"). The gate
 * starts once verify (the last job) ends; its wait is drawn from 159 s to 3 s before the total, which is all the run
 * says about it (other runs waited up to 236 s).
 * After: main run 47543945994, 92 s (#554, lead's wrap-up: verify parts 58, 58 and 65, typecheck + lint 29, build +
 * site checks 42, frame budget 85, mcp + react doctor 65, perf report 79). The gate starts with the others and polls,
 * so it runs from 0 to the total.
 */
export const TIMELINE: readonly { name: string; total: number; jobs: readonly Job[] }[] = [
  { name: 'BEFORE', total: 212, jobs: [
    { name: 'VERIFY', secs: 159 }, { name: 'TYPES + LINT', short: 'TYPES', secs: 60 }, { name: 'BUILD', secs: 78 }, { name: 'MCP', secs: 36 },
    { name: 'DOCTOR', secs: 43 }, { name: 'GATE', secs: 212, waitFrom: 159, gate: true },
  ] },
  { name: 'AFTER', total: 92, jobs: [
    { name: 'VERIFY 1/3', short: 'VERIFY 1', secs: 58 }, { name: 'VERIFY 2/3', short: 'VERIFY 2', secs: 58 }, { name: 'VERIFY 3/3', short: 'VERIFY 3', secs: 65 },
    { name: 'TYPES + LINT', short: 'TYPES', secs: 29 }, { name: 'BUILD', secs: 42 }, { name: 'FRAME BUDGET', short: 'FRAMES', secs: 85 },
    { name: 'MCP + DOCTOR', short: 'MCP+DOC', secs: 65 }, { name: 'PERF REPORT', short: 'PERF', secs: 79 }, { name: 'GATE', secs: 92, gate: true },
  ] },
]

export function ciTimeline(narrow = false): CiFigure {
  // the narrow layout: an 8-character name column, an axis every 100 s (60 s apart the numbers would touch)
  const W = narrow ? COLS.narrow : COLS.wide, ticks = narrow ? [0, 100, 200] : [0, 60, 120, 180], d = narrow ? DOTS.narrow : DOTS.wide
  const head = 11, rowH = 9, gap = 6, max = 220, x0 = narrow ? 6 * 8 + 4 : 6 * 12 + 6, x1 = W - (narrow ? 22 : 26)
  const rows = TIMELINE.reduce((n, p) => n + head + p.jobs.length * rowH + gap, 0)
  const grid: GridConfig = { cols: W, rows: rows + GLYPH_H + 2, pitch: PITCH }
  const T = layoutFor(grid), x = (s: number) => x0 + (s / max) * (x1 - x0)
  const out: Layer[] = []
  let r = 0
  for (const p of TIMELINE) {
    const tone: Tone = p.name === 'BEFORE' ? 'mid' : 'value'
    out.push(layer(T.text(`${p.name} · ${p.total} S${narrow ? '' : ' TO THE GATE'}`, 0, r), tone))
    r += head
    for (const j of p.jobs) {
      const y = r + 3, end = x(j.secs)
      out.push(layer(T.text(narrow ? j.short ?? j.name : j.name, 0, r), j.gate ? 'active' : 'idle'))
      if (j.gate && j.waitFrom !== undefined) {
        // the old gate: idle until the last job, then a queue for a runner, then 3 s of work
        out.push(bar(T, d, x(j.waitFrom) + 2, x(j.secs - 3) - 2, y, 'faint', true), bar(T, d, x(j.secs - 3), end, y, 'active'))
      } else if (j.gate) {
        // the new gate: polls from the start, so it holds a runner all along and ends with the run
        out.push(bar(T, d, x0 + 1, end - 3, y, 'active', true), bar(T, d, end - 2, end, y, 'active'))
      } else out.push(bar(T, d, x0 + 1, end, y, tone))
      // the number a fixed gap after the bar's last dot (a bar ends on its own site spacing, not at `end`)
      const last = Math.max(...out.flatMap(l => (l.sites ?? []).filter(p => p[1] === y).map(p => p[0])))
      out.push(layer(T.text(String(j.secs), Math.ceil(last + d.bar.size / 2) + 3, r), j.gate ? 'active' : tone))
      r += rowH
    }
    r += gap
  }
  for (const s of ticks) out.push(layer(T.text(String(s), Math.round(x(s)), r, { align: s === 0 ? 'left' : 'center' }), 'faint'))
  out.push(layer(T.text('S', W - 3, r, { align: 'right' }), 'faint'))
  const label = TIMELINE.map(p => `${p.name.toLowerCase()}, ${p.total} seconds to the gate: ${p.jobs.map(j => `${j.name.toLowerCase()} ${j.secs}`).join(', ')}`).join('. ')
    + '. Before, the gate asked for a runner only after the last job and waited for it; after, it starts with the other jobs.'
  return { grid, layers: out, label }
}

// ── 4 · lcp-by-pr (the card-pages post, #654) ────────────────────────────────
/**
 * Pond-koi's mobile LCP as Lighthouse on CI simulated it, before and after each pull request of #617, in hundredths of a
 * second. Each pair comes from one batch, so the befores differ from row to row:
 * - #574 (preload hints): "4.91 s" → "4.43 s", the median-TBT run of 3 (#574's body, #617's body).
 * - #621 (idle gate, blurbs in the first paint): "4.28 s" → "3.79 s", median of 3 (#617, first comment).
 * - #631 (facts from the build, closed): "3.85 s" → "3.94 s", median of 3, same batch as main (#631's closing comment).
 * - #635 (rail text in the built HTML): "3.79 s" → "0.91 s", median of 5 against main's 3 runs (#617, second comment).
 * The one accent is the after bar of #635, the change that moved it.
 */
export const LCP_STEPS: readonly { name: string; short: string; /** The row as the label says it. */ said: string; before: number; after: number }[] = [
  { name: '#574 PRELOAD HINTS', short: '#574', said: '#574, preload hints,', before: 491, after: 443 },
  { name: '#621 IDLE GATE', short: '#621', said: '#621, idle gate,', before: 428, after: 379 },
  { name: '#631 LESS CPU, CLOSED', short: '#631', said: '#631, less CPU work, closed,', before: 385, after: 394 },
  { name: '#635 TEXT IN THE HTML', short: '#635', said: '#635, rail text in the HTML,', before: 379, after: 91 },
]

export function lcpByPr(narrow = false): CiFigure {
  const W = narrow ? COLS.narrow : COLS.wide
  const top = 12, step = 24, max = 500, x0 = 2, x1 = W - 4
  const grid: GridConfig = { cols: W, rows: top + LCP_STEPS.length * step + GLYPH_H + 2, pitch: PITCH }
  const T = layoutFor(grid), x = (s: number) => x0 + (s / max) * (x1 - x0), sec = (v: number) => (v / 100).toFixed(2)
  const d = narrow ? DOTS.narrow : DOTS.wide, out = legend(T, d, W, [['BEFORE', 'mid'], ['AFTER', 'value']], narrow ? 'S' : 'SECONDS')
  LCP_STEPS.forEach((p, i) => {
    const r = top + i * step, after = sec(p.after), arrow = `${sec(p.before)} → `, last = i === LCP_STEPS.length - 1
    out.push(
      layer(T.text(narrow ? p.short : p.name, x0, r), 'idle'),
      layer(T.text(after, W - 3, r, { align: 'right' }), last ? 'active' : 'value'),
      layer(T.text(arrow, W - 3 - width(after), r, { align: 'right' }), 'mid'),
      bar(T, d, x0 + 1, x(p.before), r + 11, 'mid'),
      bar(T, d, x0 + 1, x(p.after), r + 16, last ? 'active' : 'value'),
    )
  })
  const axis = top + LCP_STEPS.length * step
  for (const s of [0, 100, 200, 300, 400, 500]) out.push(layer(T.text(String(s / 100), Math.round(x(s)), axis, { align: s === 0 ? 'left' : s === max ? 'right' : 'center' }), 'faint'))
  const label = `Pond-koi's LCP on a phone as Lighthouse simulates it, in seconds, before and after each pull request: ${LCP_STEPS.map(p => `${p.said} ${sec(p.before)} to ${sec(p.after)}`).join('; ')}.`
  return { grid, layers: out, label }
}

/** The figures by the `what` of their note (docs/blog/faster-ci.md; `lcp-by-pr` is in card-pages-in-under-a-second.md);
 * `narrow` picks the phone layout. */
export const CI_FIGURES: Record<CiFigureId, (narrow?: boolean) => CiFigure> = { 'ci-before-after': ciBeforeAfter, 'probe-shards': probeShards, 'ci-timeline': ciTimeline, 'lcp-by-pr': lcpByPr }

