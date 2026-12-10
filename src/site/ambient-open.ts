/**
 * Opening, leaving and sizing ambient mode (#667; the address is ./ambient-url.ts). Only lazy code imports this: the
 * palette, ABOUT and the ambient view itself.
 *
 * Opened from the app it is a history entry, so Back leaves it; Esc and a tap go Back off that entry. Opened from a
 * link, leaving drops the param in place and the page under it stays.
 */
import { flag } from './flags'
import { pushUrl, replaceUrl } from './safe-url'
import { AMBIENT_EVENT, AMBIENT_KEY } from './ambient-url'

/** This address with the param set (`?ambient` bare for today's) or dropped; the other params stay. */
export function ambientAddress(card: string | null, search: string, path = '/', hash = ''): string {
  const q = new URLSearchParams(search)
  q.delete(AMBIENT_KEY)
  const s = [q.toString(), card === null ? '' : card ? `${AMBIENT_KEY}=${encodeURIComponent(card)}` : AMBIENT_KEY].filter(Boolean).join('&')
  return path + (s ? `?${s}` : '') + hash
}
const here = (card: string | null) => ambientAddress(card, location.search, location.pathname, location.hash)

/**
 * Opens ambient mode on `card` (today's by default) as a history entry, in the browser's full screen where it allows
 * one (a click or a key is calling: a phone without it still gets the whole page).
 */
export function openAmbient(card = '') {
  if (!flag('ambient')) return
  // from a phone sheet's entry (the palette, TOOLS) it takes that entry over, as a view move does (./history.ts), so
  // Back from ambient mode lands on the page and not on a sheet that has gone
  const s: unknown = history.state, onSheet = !!s && typeof s === 'object' && 'sheet' in s
  ;(onSheet ? replaceUrl : pushUrl)(here(card), { [AMBIENT_KEY]: 1 })
  dispatchEvent(new Event(AMBIENT_EVENT))
  document.documentElement.requestFullscreen?.({ navigationUI: 'hide' }).catch(() => { /* refused: the page alone */ })
}

/** Leaves ambient mode: Back off its own entry, else the param dropped in place. */
export function closeAmbient() {
  const s: unknown = history.state
  if (s && typeof s === 'object' && AMBIENT_KEY in s) return history.back()
  replaceUrl(here(null))
  dispatchEvent(new Event(AMBIENT_EVENT))
}

/** The pitch (CSS px) that fits `cols × rows` into `w × h`: the card's own pitch times the largest whole number that
 * gives whole pixels, else the largest whole-pixel pitch. Some cards have a fractional pitch (4.5), and 4.5 × 1 is not whole. */
export function ambientPitch(native: number, cols: number, rows: number, w: number, h: number): number {
  for (let k = Math.floor(Math.min(w / (cols * native), h / (rows * native))); k >= 1; k--) if (Number.isInteger(native * k)) return native * k
  return Math.max(1, Math.floor(Math.min(w / cols, h / rows)))
}
