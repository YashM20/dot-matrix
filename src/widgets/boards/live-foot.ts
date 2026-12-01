/**
 * The footer of the live data cards (the live and world boards): a hairline, the status mark and word (LIVE, CACHED
 * or SAMPLE) and where the data comes from, on the TILE grid's last rows. A screen reader hears the status as words.
 */
import type { Layer } from '../../engine/types'
import { statusName, type SourceStatus } from '../../data/source'
import { TAU, TILE, layer, layoutFor } from '../types'

const T = layoutFor(TILE)
const FOOT = 136
/** The status word drawn in the footer, and what a screen reader hears for it (the card's text). */
const STATUS: Record<SourceStatus, [shown: string, spoken: string]> = {
  live: ['LIVE', 'live data'], cached: ['CACHED', 'cached, showing the last good data'], offline: ['SAMPLE', 'offline, showing sample data'],
}
/** `say` replaces the status word and its spoken phrase (a card that needs no network says so). */
export function liveFooter(code: number | undefined, origin: string, say?: [shown: string, spoken: string]): Layer[] {
  const s = statusName(code), y = FOOT + 3, [shown, spoken] = say ?? STATUS[s], word = T.text(shown, 10, FOOT)
  word.text = spoken // a fresh field per call, so the spoken phrase never leaks onto another frame
  const mark = s === 'offline'
    ? layer(T.dotRing(3.5, y, 2.4, { spacing: (TAU * 2.4) / 8, size: .8 }), 'mid')
    : layer(T.dots([[3.5, y]], 3.4), s === 'live' ? 'value' : 'mid')
  return [
    layer(T.dotLine(1, 131.5, 142, 131.5, { spacing: 2.25, size: .6 }), 'faint'),
    mark,
    layer(word, s === 'live' ? 'value' : 'idle'),
    layer(T.text(origin, 143, FOOT, { align: 'right' }), 'mid'),
  ]
}
