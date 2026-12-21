import { widgetPresets, withChrome } from '../../src/widgets'
import type { WidgetContext, WidgetPreset } from '../../src/widgets/types'
const pure = process.argv.includes('--pure')
const TIMES = [0, .5, 1.7, 4.2, 12.9]
function contexts(p: WidgetPreset): [string, WidgetContext][] {
  const ctx = (t: number, more: Partial<WidgetContext> = {}): WidgetContext => ({ t, frame: Math.round(t * 60), data: { ...p.defaults }, grid: p.grid, ...more })
  const out: [string, WidgetContext][] = TIMES.map(t => [`t=${t}`, ctx(t)])
  out.push(['reduced motion', ctx(1.7, { reducedMotion: true })])
  for (const c of p.controls ?? []) for (const state of ['hover', 'pressed', 'focus'] as const) out.push([`${state} ${c.key}`, ctx(.5, { [state]: c.key, ...(pure ? { pure: true } : {}) })])
  return out
}
const chars = new Map<string, Set<string>>(), seen = new Set<string>()
for (const p of widgetPresets) {
  if (seen.has(p.id)) continue
  seen.add(p.id)
  const layers = withChrome(p), s = new Set<string>()
  for (const [, c] of contexts(p)) { try { for (const l of layers(c)) for (const ch of l.field.text ?? '') s.add(ch) } catch {} }
  chars.set(p.id, s)
}
console.log(JSON.stringify(Object.fromEntries([...chars].map(([k, v]) => [k, [...v].sort().join('')]))))
