/**
 * A control's value in words (`aria-valuetext`, and `describe()`'s control list). Apart from `describe.ts` so the
 * card controls on first load don't pull in `describe()`, which the site only runs once the page is idle.
 */
import type { Control } from './context'

const num = (x: number) => (Number.isInteger(x) ? String(x) : String(+x.toFixed(3)))

/**
 * A control's value in words: the card's own `valueText` when it has one, else a percentage of the range, the option
 * name, on / off, "pressed" for a held button (empty when it is up). `key` reads one axis of an xy pad (`aria-valuetext` per axis); without it an xy pad reads "x, y".
 */
export function controlValueText(c: Control, data: Record<string, number>, key?: string): string {
  const min = c.min ?? 0, max = c.max ?? (c.kind === 'segmented' ? Math.max(0, (c.options ?? 1) - 1) : 1), k = key ?? c.key
  const v = Number.isFinite(data[k]) ? data[k] : min
  if (c.valueText) {
    const said = (ak: string) => {
      try {
        const s = c.valueText!(Number.isFinite(data[ak]) ? data[ak] : min, data, ak)
        return typeof s === 'string' && s.trim() ? s.trim().slice(0, 120) : ''
      } catch { return '' } // a card that cannot word this value falls back to the default
    }
    const s = c.kind === 'xy' && key === undefined && c.keyY ? [said(c.key), said(c.keyY)].filter(Boolean).join(', ') : said(k)
    if (s) return s
  }
  switch (c.kind) {
    case 'segmented': { const i = Math.round(v); return c.optionLabels?.[i] ?? String(i + 1) }
    case 'toggle': return v >= .5 ? 'on' : 'off'
    // a button has no lasting value: its idle state is not worth saying ("Splash the word = released" read oddly, #235)
    case 'button': return v >= .5 ? 'pressed' : ''
    case 'xy': if (key === undefined) return `${num(v)}, ${num(Number.isFinite(data[c.keyY ?? '']) ? data[c.keyY!] : 0)}`
      return max > min ? `${Math.round(((v - min) / (max - min)) * 100)}%` : num(v)
    case 'stepper': case 'crank': return num(v)
    default: return max > min ? `${Math.round(((v - min) / (max - min)) * 100)}%` : num(v)
  }
}
