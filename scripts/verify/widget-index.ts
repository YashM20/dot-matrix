/**
 * The widget index is reproducible (#603): `dist/widgets.json` (scripts/widgets/meta.ts) must come out the same at
 * every build, or the nightly rebuild differs from the cached dist. `widgetIndex` derives each card at the goldens'
 * pinned wall clock (`atPinnedClock`, scripts/lib/freeze.ts), so a clock card's dots, layers and words don't follow the
 * build's time of day. The widget page in the browser derives unpinned, at the minute it opened.
 *  - the index built twice, under two wall clocks, two `Math.random` streams, a shifted `performance.now()` and (where
 *    the process can switch it: not on Windows) another time zone, is identical, field by field;
 *  - the pin draws the goldens' t = 0 frame: every clock card hashes to its golden under `atPinnedClock`.
 * Run alone: `pnpm exec tsx scripts/verify/widget-index.ts`.
 */
import { boards } from '../../src/widgets'
import type { WidgetMeta } from '../../src/widgets/meta'
import { checker, type Assert } from '../lib/check'
import { atPinnedClock } from '../lib/freeze'
import { sampleCard } from '../lib/cards'
import { hashDots } from '../lib/goldenKey'
import { readGoldens } from '../lib/goldenFiles'
import { widgetIndex } from '../widgets/meta'

type World = { at: string; seed: number; perf: number; tz?: string }

/** `f` under a faked outer world: the wall clock at `at`, a seeded `Math.random`, `performance.now()` moved, a time zone. */
function under<T>(w: World, f: () => T): T {
  const RealDate = globalThis.Date, random = Math.random, perfNow = performance.now, tz = process.env.TZ
  const at = new RealDate(w.at).getTime()
  class Outer extends RealDate {
    constructor(...args: unknown[]) {
      if (args.length === 0) super(at)
      else super(...(args as [string | number | Date]))
    }
    static now() { return at }
  }
  let s = w.seed
  globalThis.Date = Outer as DateConstructor
  Math.random = () => { s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x6d2b79f5) | 0; return ((s >>> 0) % 1e9) / 1e9 }
  performance.now = () => perfNow.call(performance) + w.perf
  if (w.tz) process.env.TZ = w.tz
  try { return f() } finally {
    globalThis.Date = RealDate; Math.random = random; performance.now = perfNow
    if (w.tz) { if (tz === undefined) delete process.env.TZ; else process.env.TZ = tz }
  }
}

/** `slug field` for every field that differs between two builds of the index. */
export function indexDiff(a: WidgetMeta[], b: WidgetMeta[]): string[] {
  const out: string[] = [], bySlug = new Map(b.map(w => [w.slug, w]))
  if (a.length !== b.length) out.push(`${a.length} vs ${b.length} widgets`)
  for (const w of a) {
    const v = bySlug.get(w.slug) as Record<string, unknown> | undefined, x = w as unknown as Record<string, unknown>
    if (!v) { out.push(`${w.slug} missing`); continue }
    for (const k of new Set([...Object.keys(x), ...Object.keys(v)])) if (JSON.stringify(x[k]) !== JSON.stringify(v[k])) out.push(`${w.slug} ${k}`)
  }
  return out
}

export function widgetIndexChecks(assert: Assert) {
  // an evening in July against a January morning: the hour, the day, the month, the moon and the sun all differ
  const far = 'Pacific/Kiritimati' // UTC+14, no daylight saving
  const tzMoves = under({ at: '2026-01-01T00:00:00Z', seed: 1, perf: 0, tz: far }, () => new Date().getTimezoneOffset()) === -840
  const a = under({ at: '2026-01-01T09:41:00Z', seed: 1, perf: 0 }, widgetIndex)
  const b = under({ at: '2026-07-15T21:07:33Z', seed: 99, perf: 123_456, tz: tzMoves ? far : undefined }, widgetIndex)
  const diff = indexDiff(a, b)
  assert('widget index: the same under two wall clocks, random streams and performance.now() offsets (dist/widgets.json is reproducible, #603)',
    !diff.length, diff.length ? diff.slice(0, 12).join(', ') + (diff.length > 12 ? `, +${diff.length - 12} more` : '') : `${a.length} widgets${tzMoves ? `, and in ${far}` : ', time zone not switchable here'}`)

  // the pin is the goldens' freezeWallClock: a clock card's derived frame is its golden t = 0 frame
  const gold = readGoldens().presets, seen = new Set<string>(), off: string[] = []
  for (const bd of boards) for (const p of bd.items) {
    if (seen.has(p.id) || !p.clock) continue
    seen.add(p.id)
    const want = gold[p.id]?.['t=0']?.hash, got = atPinnedClock(() => hashDots(sampleCard(p, 0), p.style).hash)
    if (got !== want) off.push(`${p.id} ${got}≠${want ?? '-'}`)
  }
  assert('widget index: the pinned clock draws the golden t = 0 frame of every clock card (atPinnedClock = freezeWallClock, scripts/lib/freeze.ts)',
    !!seen.size && !off.length, off.length ? off.join(', ') : `${seen.size} clock cards`)
}

if (/verify[\\/]widget-index\.ts$/.test(process.argv[1] ?? '')) {
  const { assert, done } = checker('widget index')
  widgetIndexChecks(assert)
  done('widget index checks passed')
}
