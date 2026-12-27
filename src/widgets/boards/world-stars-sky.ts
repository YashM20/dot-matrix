/**
 * WORLD · PLANISPHERE (#914): the sky the card shows, and where each part of it lands on the card.
 *
 * The star disc is a polar chart round the visible pole: declination runs out from the centre in equal steps, so the
 * pole sits in the middle and the disc reaches the declination that just grazes the south horizon (the north one in
 * the south). The cover is fixed and the disc turns under it: a star at right ascension α stands at hour angle
 * H = LST − α, drawn H × 15° from the bottom of the card toward the west (right in the north, where you face south;
 * left in the south). The window is every point of the disc above the horizon, so its edge is the horizon.
 *
 * Where the visitor is, without asking: the time zone picks the hemisphere (one fixed latitude each, `LAT`), and the
 * longitude is the zone's own meridian (15° per hour of its standard offset), which is how a printed planisphere is
 * set too. Daylight saving moves the hour ring's numbers, not the sky.
 */
import { DAY, HOUR, MINUTE } from '../../engine/astro/calendar'
import { datan2 } from '../../engine/noise/dmath'
import { cosD, sinD } from '../../engine/astro/moon'
import { CON, CONS, DEC_Q, FIGURES, MAG0, MAG_STEP, NAMES, RA_Q, STARS, STAR_COUNT } from './world-stars-data'
import { PACK } from './world-land'

// ── where the visitor is ──────────────────────────────────────────────────────
/** The fixed latitude of each hemisphere: a 40°N chart, the common one, and 35°S (Sydney, Cape Town, Buenos Aires). */
export const LAT = { north: 40, south: -35 } as const
/** IANA zones south of the equator (their canonical names; `Etc/` zones and everything else read as north). */
const SOUTH = /^(Australia|Antarctica|NZ|Brazil|Chile)\b|^Pacific\/(Auckland|Chatham|Fiji|Tongatapu|Apia|Noumea|Efate|Norfolk|Port_Moresby|Rarotonga|Tahiti|Marquesas|Gambier|Pitcairn|Easter|Nauru|Funafuti|Wallis|Fakaofo|Niue|Pago_Pago|Bougainville|Guadalcanal)$|^America\/(Argentina\/.*|Buenos_Aires|Sao_Paulo|Santiago|Punta_Arenas|Montevideo|Asuncion|La_Paz|Lima|Bahia|Recife|Fortaleza|Maceio|Belem|Cuiaba|Campo_Grande|Porto_Velho|Rio_Branco|Eirunepe|Araguaina|Noronha|Santarem|Manaus|Cordoba|Mendoza)$|^Africa\/(Johannesburg|Maputo|Harare|Lusaka|Windhoek|Gaborone|Maseru|Mbabane|Blantyre|Lubumbashi|Luanda|Dar_es_Salaam|Kigali|Bujumbura|Kinshasa|Brazzaville|Nairobi)$|^Indian\/(Antananarivo|Mauritius|Reunion|Mayotte|Comoro|Mahe|Kerguelen|Chagos|Cocos|Christmas)$|^Asia\/(Jakarta|Makassar|Jayapura|Dili|Pontianak)$|^Atlantic\/(St_Helena|South_Georgia|Stanley)$/
/** Is IANA zone `tz` south of the equator? */
export const southern = (tz: string) => SOUTH.test(tz)
let zoneName: string | undefined
/** The device's IANA zone, or '' where `Intl` can't say. Read once. */
export function deviceZone(): string {
  if (zoneName === undefined) { try { zoneName = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '' } catch { zoneName = '' } }
  return zoneName
}
/** For the checks: read the zone as `tz` from now on (undefined: the device's again). */
export const setZone = (tz?: string) => { zoneName = tz; geo = undefined }

/** The place the chart is cut for: latitude (degrees north), longitude (the zone's meridian, degrees east). */
export interface Place { south: boolean; lat: number; lon: number; /** Standard offset, minutes east. */ std: number }
let geo: Place | undefined
/**
 * The place, from the zone: the standard offset is the smaller of January's and July's (daylight saving adds an
 * hour in summer, in either hemisphere). Worked out again when that offset changes: the golden runs pin it at 0
 * (scripts/lib/freeze.ts), and a draw on the real clock before them must not leave its place behind.
 */
export function place(): Place {
  const y = new Date().getFullYear(), jan = -new Date(y, 0, 1).getTimezoneOffset(), jul = -new Date(y, 6, 1).getTimezoneOffset()
  const std = Math.min(jan, jul)
  if (geo?.std === std) return geo
  const south = southern(deviceZone())
  return (geo = { south, lat: south ? LAT.south : LAT.north, lon: std / 4, std })
}
/** The offset in force at instant `utc`, minutes east (the device's own rule). */
export const offsetAt = (utc: number) => -new Date(utc).getTimezoneOffset()

// ── the card's geometry (TILE cells) ──────────────────────────────────────────
/** The centre; the star field's radius (to the declination that grazes the horizon); the cover's and the disc's edges. */
export const CX = 71.5, CY = 79, R = 50, RC = 55.5, RD = 63.5
/** Light comes from the upper left: the direction toward it. */
export const LIGHT: [number, number] = [-Math.SQRT1_2, -Math.SQRT1_2]
/** The chart's span: degrees of declination from the pole to the disc's edge. */
export const spanOf = (p: Place) => 180 - Math.abs(p.lat)
/** Card radius of declination `dec` (degrees). */
export const radiusOf = (p: Place, dec: number) => (R * (90 - (p.south ? -dec : dec))) / spanOf(p)
/** Card point of declination `dec` at hour angle `H` (degrees, positive west). */
export function toCard(p: Place, dec: number, H: number): [number, number] {
  const r = radiusOf(p, dec)
  return [CX + (p.south ? -1 : 1) * r * sinD(H), CY + r * cosD(H)]
}
/** Hour angle (degrees, −180..180) and declination of a card point (the inverse of `toCard`). */
export function fromCard(p: Place, x: number, y: number): { H: number; dec: number; r: number } {
  const dx = (p.south ? -1 : 1) * (x - CX), dy = y - CY, r = Math.sqrt(dx * dx + dy * dy)
  const d = 90 - (r * spanOf(p)) / R
  return { H: (datan2(dx, dy) * 180) / Math.PI, dec: p.south ? -d : d, r }
}
/** Sine of the altitude of a point at declination `dec`, hour angle `H` (degrees), from latitude `lat`. */
export const sinAlt = (lat: number, dec: number, H: number) => sinD(lat) * sinD(dec) + cosD(lat) * cosD(dec) * cosD(H)

// ── the stars ─────────────────────────────────────────────────────────────────
export interface Star { ra: number; dec: number; mag: number; name: string; con: string; sd: number; cd: number }
let table: Star[] | undefined
const code = (s: string, i: number) => PACK.indexOf(s[i])
/** The baked table (`./world-stars-data.ts`), decoded on first use: brightest first. */
export function stars(): Star[] {
  if (table) return table
  const names = NAMES.split('|'), cons = CONS.split('|'), out: Star[] = []
  for (let i = 0; i < STAR_COUNT; i++) {
    const k = i * 5, ra = ((code(STARS, k) * 64 + code(STARS, k + 1)) / RA_Q) * 24, dec = ((code(STARS, k + 2) * 64 + code(STARS, k + 3)) / (DEC_Q - 1)) * 180 - 90
    out.push({ ra, dec, mag: MAG0 + code(STARS, k + 4) * MAG_STEP, name: names[i], con: cons[code(CON, i)], sd: sinD(dec), cd: cosD(dec) })
  }
  return (table = out)
}
/** The stick figures: chains of star indices. */
export const figures = (): number[][] => FIGURES.split(' ').map(w => Array.from({ length: w.length / 2 }, (_, j) => code(w, 2 * j) * 64 + code(w, 2 * j + 1)))

// ── time ──────────────────────────────────────────────────────────────────────
/** Hours since local standard midnight at instant `utc` (0..24). */
export const stdHours = (p: Place, utc: number) => ((((utc + p.std * MINUTE) % DAY) + DAY) % DAY) / HOUR
