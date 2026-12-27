/**
 * DOUBLED TITLES (#699): a card's header should not say what the card already says. The header is the chrome's label
 * row (`label ?? name` without its board number, for `chrome: 'dots'` cards) or the HTML header (the name, for the
 * rest). This reads every card's own drawn strings at its defaults, t = 0 (`Field.text`, as `describe()` does), and
 * fails when one of them is the header's word or holds it as a whole word ("STEPS" over the count, "ASCII 1963" beside
 * "ASCII"). The cards draw under the goldens' pinned clock (`atPinnedClock`), so the verdict never follows the date:
 * on the real clock the Moon face says FULL MOON or NEW MOON for about a day either side of each, and the nightly run on
 * a full moon failed (2026-12-24). Fix a card by dropping its header text (`label: ''`; note that on a `numbered` card that drops the number
 * too, see numbered.ts), or list it in `REPEATS` with the reason the repeat is meant. A listed card that no longer
 * repeats fails too, so the list never goes stale.
 * On its own: `pnpm exec tsx scripts/verify/doubled-titles.ts` (`--list` prints every repeat, listed or not).
 */
import { widgetPresets } from '../../src/widgets'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'
import { atPinnedClock } from '../lib/freeze'

/** Cards whose drawn text repeats the header on purpose, with the reason. */
export const REPEATS: Record<string, string> = {
  'dash-power': 'the drive state under the dial (POWER, REGEN, CHARGING or READY)',
  'dash-drive': 'the auto drive state line (DRIVE LOOP or YOUR CAR)',
  'kt-wave': 'the footer\'s mode word (WAVE or STILL)',
  'kt-flap': 'the hint TAP A FLAP',
  'phys-splash': 'the verb hint in the corner, like GRAB, POKE and THROW on the other physics cards',
  'sq-stitch': 'the footer\'s stitch counter (STITCH 504/550)',
  'mirror-shadow': 'the hint TAP FOR YOUR SHADOW',
  'arc-knock': 'the instruction LISTEN, THEN KNOCK',
  'desk-printer': 'the printed receipt\'s lines (LAST CARD, PRINTER ON SITE)',
}

/** Upper case, punctuation to spaces, so "Listen, then knock" reads as its words. */
const words = (s: string) => s.toUpperCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

/** The header's words: the chrome's label row without the board number, or the HTML header's name. */
export function headerOf(p: WidgetPreset): string {
  return words(p.chrome === 'dots' ? (p.label ?? p.name).replace(/^\d{2}\s+/, '') : p.name)
}

/** The card's own drawn strings (its layers, no chrome) that say the header again. */
export function repeatsOf(p: WidgetPreset): string[] {
  const h = headerOf(p)
  if (!h) return []
  let texts: string[] = []
  try { texts = atPinnedClock(() => p.layers({ t: 0, data: { ...p.defaults }, pure: true })).flatMap(l => (l.field.text?.trim() ? [l.field.text] : [])) } catch { return [] }
  return [...new Set(texts.filter(s => ` ${words(s)} `.includes(` ${h} `)))]
}

export function doubledTitleChecks(assert: Assert, list = false) {
  const seen = new Set<string>(), bad: string[] = [], stale: string[] = []
  for (const p of widgetPresets) {
    if (seen.has(p.id)) continue
    seen.add(p.id)
    const r = repeatsOf(p)
    if (list && r.length) console.log(`  ${p.id} [${headerOf(p)}]: ${r.join(' | ')}${REPEATS[p.id] ? ' (listed)' : ''}`)
    if (r.length && !REPEATS[p.id]) bad.push(`${p.id} [${headerOf(p)}]: ${r.join(' | ')}`)
    if (!r.length && REPEATS[p.id]) stale.push(p.id)
  }
  assert('doubled titles: no card draws its header\'s word again, unless listed as an intended repeat (#699)',
    seen.size > 200 && !bad.length, `${seen.size} cards; doubled: ${bad.join('; ')}`)
  assert('doubled titles: every listed repeat still repeats (the list is not stale)', !stale.length, stale.join(', '))
  // the matcher: whole words, any case and punctuation, never part of a longer word
  const probe = (label: string, text: string) => repeatsOf({ id: 'x', name: label, chrome: 'dots',
    layers: () => [{ field: Object.assign(() => 1, { text }), tone: 'value' as const }] } as unknown as WidgetPreset).length > 0
  assert('doubled titles: the matcher finds a whole-word repeat and skips a longer word',
    probe('Steps', 'STEPS') && probe('ASCII', 'ASCII 1963') && probe('Knock', 'Listen, then knock') && !probe('Wave', 'WAVES') && !probe('', 'X'))
  // the date can't move the verdict: on the full moon of 2026-12-24 the Moon face reads as it does under the pin
  const moon = widgetPresets.find(p => p.id === 'watch-moon'), Real = globalThis.Date, at = Real.UTC(2026, 11, 24, 10, 10)
  globalThis.Date = class extends Real {
    constructor(...a: unknown[]) { if (a.length) super(...(a as [number])); else super(at) }
    static now() { return at }
  } as DateConstructor
  let onFullMoon: string[] | undefined
  try { onFullMoon = moon && repeatsOf(moon) } finally { globalThis.Date = Real }
  assert('doubled titles: a card is read under the pinned clock, so the date never changes the verdict (the Moon face on a full moon)',
    !!moon && JSON.stringify(onFullMoon) === JSON.stringify(repeatsOf(moon)), JSON.stringify({ onFullMoon, pinned: moon && repeatsOf(moon) }))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/doubled-titles.ts')) {
  const { assert, done } = checker('doubled titles')
  doubledTitleChecks(assert, process.argv.includes('--list'))
  done('doubled titles: all checks passed')
}
