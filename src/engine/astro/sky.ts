/**
 * The turning sky for the planisphere (#914), after Jean Meeus, "Astronomical Algorithms" (2nd ed., 1998): Greenwich
 * mean sidereal time (ch. 12, 12.4), a star's altitude and azimuth (ch. 13, 13.5 and 13.6), and galactic latitude and
 * longitude (ch. 13, 13.7 and 13.8, with the J2000 north galactic pole). Degrees and hours in and out, latitude north
 * and longitude east, instants in ms. Deterministic trig only (`dsin`/`dcos`/`datan2`), no network.
 */
import { datan2 } from '../noise/dmath'
import { julianDay } from './calendar'
import { cosD, deg360, sinD } from './moon'

const DEG = 180 / Math.PI
const asinD = (x: number) => datan2(x, Math.sqrt(Math.max(0, 1 - x * x))) * DEG
const atan2D = (y: number, x: number) => datan2(y, x) * DEG

/** Greenwich mean sidereal time at instant `utc`, in hours [0, 24) (Meeus 12.4). */
export function gmst(utc: number): number {
  const d = julianDay(utc) - 2451545, T = d / 36525
  return deg360(280.46061837 + 360.98564736629 * d + T * T * (.000387933 - T / 38710000)) / 15
}
/** Local mean sidereal time at longitude `lon` (degrees east), hours [0, 24). */
export const lst = (utc: number, lon: number) => (((gmst(utc) + lon / 15) % 24) + 24) % 24

/** Hour angle (hours, −12..12, positive west of the meridian) of right ascension `ra` (hours) at sidereal time `st`. */
export const hourAngle = (ra: number, st: number) => ((((st - ra) % 24) + 36) % 24) - 12

/**
 * Altitude and azimuth (degrees; azimuth from north through east, [0, 360)) of a star at right ascension `ra` (hours)
 * and declination `dec` (degrees), seen from latitude `lat` at sidereal time `st` (Meeus 13.5, 13.6).
 */
export function altAz(ra: number, dec: number, lat: number, st: number): { alt: number; az: number } {
  const H = hourAngle(ra, st) * 15
  const alt = asinD(sinD(lat) * sinD(dec) + cosD(lat) * cosD(dec) * cosD(H))
  // Meeus counts azimuth from the south, westward; this counts from the north, eastward
  const az = deg360(atan2D(sinD(H), cosD(H) * sinD(lat) - (sinD(dec) / Math.max(1e-12, cosD(dec))) * cosD(lat)) + 180)
  return { alt, az }
}

/** The north galactic pole (J2000) and the galactic longitude of the north celestial pole, degrees. */
const NGP_RA = 192.85948, NGP_DEC = 27.12825, L_NCP = 122.93192
/** Galactic latitude `b` and longitude `l` (degrees) of right ascension `ra` (hours) and declination `dec` (degrees), J2000. */
export function galactic(ra: number, dec: number): { b: number; l: number } {
  const a = ra * 15 - NGP_RA
  const b = asinD(sinD(dec) * sinD(NGP_DEC) + cosD(dec) * cosD(NGP_DEC) * cosD(a))
  const l = deg360(L_NCP - atan2D(cosD(dec) * sinD(a), sinD(dec) * cosD(NGP_DEC) - cosD(dec) * sinD(NGP_DEC) * cosD(a)))
  return { b, l }
}
