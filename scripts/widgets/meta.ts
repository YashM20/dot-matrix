/**
 * The derived widget index (docs/SHARE-PLAN.md §3): `deriveWidgetMeta` (src/widgets/meta.ts) for every widget,
 * with its uid (ids.json), boards, golden hash and old slugs. Postbuild writes it to `dist/widgets.json` (fetched
 * lazily by later tools: search, oEmbed, the registry; never in first load) and builds the `/widget/<slug>/`
 * crawler pages from it. `metaChecks` runs in `pnpm verify`. `pageFacts` is what each prebuilt card page carries of
 * it, so the page doesn't draw and sample its card a second time (#651).
 *
 *   npx tsx scripts/widgets/meta.ts            → print a summary
 *   npx tsx scripts/widgets/meta.ts <slug|uid> → print one widget's metadata
 */
import { boards } from '../../src/widgets'
import { cardAliases, resolveCardId } from '../../src/widgets/manifest'
import { cardBlurbs, deriveWidgetMeta, sampleWidget, type SampledFacts, type WidgetMeta } from '../../src/widgets/meta'
import { dot480 } from '../../src/engine/theme/tokens'
import { readIds, uidOf } from './ids'
import { readGoldens } from '../lib/goldenFiles'
import { atPinnedClock, PINNED_CLOCK } from '../lib/freeze'

type Assert = (name: string, cond: boolean, detail?: string) => void

const goldens = () => readGoldens().presets

/**
 * Every widget's metadata, derived at the goldens' pinned wall clock (`atPinnedClock`): a clock card's dots, layers and
 * words then don't follow the build's time of day, and `dist/widgets.json` is the same at every build (#603).
 */
export function widgetIndex(): WidgetMeta[] {
  const ids = readIds(), gold = goldens(), on = new Map<string, string[]>()
  for (const b of boards) for (const p of b.items) { const l = on.get(p.id) ?? []; if (!l.includes(b.id)) l.push(b.id); on.set(p.id, l) }
  const seen = new Set<string>(), out: WidgetMeta[] = []
  for (const b of boards) for (const p of b.items) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    const aliases = [...Object.keys(cardAliases).filter(k => cardAliases[k] === p.id), ...Object.keys(ids).filter(k => k !== p.id && resolveCardId(k) === p.id)]
    const facts = { uid: uidOf(p.id, ids) ?? '', board: b.id, boards: on.get(p.id), version: gold[p.id]?.['t=0']?.hash, aliases: [...new Set(aliases)] }
    out.push(atPinnedClock(() => deriveWidgetMeta(p, facts, dot480)))
  }
  return out
}

/** A second time for `pageFacts`: another month, day, hour and minute, in the evening where the pin is morning. */
export const OTHER_CLOCK = [2026, 6, 15, 21, 17] as const

/**
 * `f` at another time (`[year, month, day, hours, minutes]`, UTC): inside `atPinnedClock`, so local time stays UTC as
 * there, with `new Date()` and `Date.now()` moved on from the pin to `at`. Synchronous only, Node only.
 */
export function atClock<T>(at: readonly [number, number, number, number, number], f: () => T): T {
  const shift = Date.UTC(...at) - Date.UTC(...PINNED_CLOCK)
  return atPinnedClock(() => {
    const Pinned = globalThis.Date, now = Pinned.now() + shift
    class Later extends Pinned {
      constructor(...args: unknown[]) { if (args.length === 0) super(now); else super(...(args as [number])) }
      static now() { return now }
    }
    globalThis.Date = Later as DateConstructor
    try { return f() } finally { globalThis.Date = Pinned }
  })
}

/** The sampled half of a row, as `sampleWidget` returns it. */
export const sampledOf = (w: WidgetMeta): SampledFacts => ({ dots: w.dots, layerCount: w.layerCount, layers: w.layers, ir: w.ir, renderer: w.renderer, keywords: w.keywords })

/** What a prebuilt card page carries about its card (#651). */
export interface PageFacts { facts: SampledFacts; follows: boolean }

/**
 * The sampled facts each prebuilt card page carries (#651): the row's own, at the pinned clock as in `dist/widgets.json`.
 * `follows` marks a card whose facts follow the time: it says `clock`, or it draws other facts at `OTHER_CLOCK` (the
 * pond's hour, the sky). Its page shows the build's facts first and samples the card again later, at the visitor's time.
 */
export function pageFacts(index: readonly WidgetMeta[]): Map<string, PageFacts> {
  const presets = new Map(boards.flatMap(b => b.items).map(p => [p.id, p])), out = new Map<string, PageFacts>()
  for (const w of index) {
    const p = presets.get(w.slug)
    if (!p) continue
    const facts = sampledOf(w)
    out.set(w.slug, { facts, follows: w.clock || JSON.stringify(atClock(OTHER_CLOCK, () => sampleWidget(p, dot480))) !== JSON.stringify(facts) })
  }
  return out
}

export function metaChecks(check: Assert, index = widgetIndex()) {
  const noBlurb = index.filter(w => !(w.blurb.length >= 12 && w.blurb.length <= 120 && w.tags.length >= 1 && w.tags.every(t => /^[a-z0-9-]+$/.test(t)))).map(w => w.slug)
  check('share: every widget has an authored blurb (12–120 chars) and lowercase tags (src/widgets/meta.ts)', !noBlurb.length, noBlurb.join(', '))
  const slugs = new Set(index.map(w => w.slug)), stray = Object.keys(cardBlurbs).filter(k => !slugs.has(k))
  check('share: no blurb for a widget that does not exist', !stray.length, stray.join(', '))
  const broken = index.filter(w => !w.uid || !w.layerCount || !w.dots || !w.version).map(w => w.slug)
  check('share: the derived layer builds for every widget (uid, layers, visible dots, golden version)', !broken.length, broken.length ? broken.join(', ') : `${index.length} widgets, ${(JSON.stringify(index).length / 1024).toFixed(1)} KB json`)
}

if (/[\\/]scripts[\\/]widgets[\\/]meta\.ts$/.test(process.argv[1] ?? '')) {
  const index = widgetIndex(), key = process.argv[2]
  if (key) console.log(JSON.stringify(index.find(w => w.slug === key || w.uid === key) ?? `no widget ${key}`, null, 2))
  else {
    const n = (f: (w: WidgetMeta) => boolean) => index.filter(f).length
    console.log(`${index.length} widgets: ${n(w => w.animated)} animated, ${n(w => w.interactive)} interactive, ${n(w => w.live)} live, ${n(w => !!w.media)} with media; renderers ${['svg', 'canvas', 'webgl'].map(r => `${r} ${n(w => w.renderer === r)}`).join(', ')}`)
    metaChecks((name, ok, detail) => console[ok ? 'log' : 'error'](`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`), index)
  }
}
