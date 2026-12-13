/**
 * The wallpaper maker's controls (#133), in the THEME picker's looks (src/components/theme/picker.css): segmented radio
 * groups (`.theme-seg`), the accent discs (`.theme-swatches`) and the custom hue range (`.theme-hue`). They hold the
 * maker's own choice and never change the site's theme.
 */
import type { CSSProperties } from 'react'
import { useRoving } from '../../hooks/useRoving'
import { ACCENTS, type AccentChoice, type Scheme } from '../../site/theme/names'

/**
 * A segmented radio group: arrows, Home and End move and pick; one tab stop on the picked item, or on the first when
 * none is picked (`''`: CARD SIZE after a size of its own, #680).
 */
export function Seg<T extends string>({ label, value, options, onPick, off }: { label: string; value: T | ''; options: readonly (readonly [T, string])[]; onPick: (v: T) => void; off?: (v: T) => boolean }) {
  const onKey = useRoving({ items: '[role=radio]', axis: 'both', pick: true })
  const stop = options.some(([v]) => v === value) ? value : options[0]?.[0]
  return <div className="theme-seg" role="radiogroup" aria-label={label} onKeyDown={onKey} style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
    {options.map(([v, text]) => <button key={v} type="button" role="radio" aria-checked={value === v} tabIndex={stop === v ? 0 : -1} disabled={off?.(v)}
      onClick={() => onPick(v)}>{text}</button>)}
  </div>
}

// the swatch glyph: a 7×7 dot disc ('1' = a dot), as the THEME picker draws it
const DISC = [...'0011100 0111110 1111111 1111111 1111111 0111110 0011100'.replace(/\s/g, '')]
const Disc = () => <svg className="theme-disc" viewBox="0 0 7 7" aria-hidden="true">
  {DISC.map((c, i) => c === '1' && <circle key={i} cx={(i % 7) + .5} cy={Math.floor(i / 7) + .5} r={.36} />)}
</svg>

/** The accents as discs in their own colours, then the custom hue (drawn in `customColor`). Arrows move, a press picks. */
export function Accents({ scheme, value, customColor, onPick }: { scheme: Scheme; value: AccentChoice; customColor: string; onPick: (a: AccentChoice) => void }) {
  const onKey = useRoving({ items: '[role=option]', axis: 'both' })
  return <div className="theme-swatches" role="listbox" aria-label="Accent" aria-orientation="horizontal" onKeyDown={onKey}>
    {ACCENTS.map(a => <button key={a} type="button" role="option" aria-selected={value === a} tabIndex={value === a ? 0 : -1} aria-label={a}
      data-scheme={scheme} data-accent={a} onClick={() => onPick(a)}><Disc /></button>)}
    <button type="button" role="option" aria-selected={value === 'custom'} tabIndex={value === 'custom' ? 0 : -1} aria-label="custom hue"
      style={{ '--red': customColor } as CSSProperties} onClick={() => onPick('custom')}><Disc /></button>
  </div>
}

/** The custom hue: a native range over a row of dots, each the generated accent of its hue on this scheme. */
export function Hue({ hue, track, color, onHue }: { hue: number; track: readonly string[]; color: string; onHue: (h: number) => void }) {
  return <div className="theme-hue" style={{ '--red': color } as CSSProperties}>
    <svg className="theme-hue-track" viewBox={`0 0 ${track.length} 1`} preserveAspectRatio="none" aria-hidden="true">
      {track.map((c, i) => <circle key={i} cx={i + .5} cy={.5} r={.3} style={{ fill: c }} />)}
    </svg>
    <input type="range" min={0} max={359} step={1} value={hue} aria-label="Custom hue" aria-valuetext={`${hue} degrees`} onChange={e => onHue(+e.currentTarget.value)} />
  </div>
}
