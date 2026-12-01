/**
 * Earth geometry for the world board (#130): where the Sun is overhead, which side of the day and night line a
 * point is on, an orthographic globe, and a satellite's ground track from one position fix. All on the device from
 * the date: no network. Degrees in and out, latitude north and longitude east. Deterministic trig only
 * (`dsin`/`dcos`/`datan2`), in the determinism lint.
 */
import { datan2 } from '../noise/dmath'
import { DAY, HOUR } from './calendar'
import { cosD, sinD } from './moon'
import { solarPosition } from './sun'

const DEG = 180 / Math.PI
const asinD = (x: number) => datan2(x, Math.sqrt(Math.max(0, 1 - x * x))) * DEG
/** Longitude folded into [−180, 180). */
export const wrapLon = (lon: number) => ((((lon + 180) % 360) + 360) % 360) - 180

/** The point where the Sun stands overhead at instant `utc` (ms): its declination and the hour angle of Greenwich. */
export function subsolar(utc: number): { lat: number; lon: number } {
  const { decl, eot } = solarPosition(utc), hours = (((utc % DAY) + DAY) % DAY) / HOUR
  return { lat: decl, lon: wrapLon(-15 * (hours - 12 + eot / 60)) }
}

/** Sine of the Sun's elevation at (lat, lon) when it stands overhead at `sun`: above 0 is day. */
export const sunHeight = (lat: number, lon: number, sun: { lat: number; lon: number }) =>
  sinD(lat) * sinD(sun.lat) + cosD(lat) * cosD(sun.lat) * cosD(lon - sun.lon)

/** Civil twilight ends 6° below the horizon. */
export const TWILIGHT = -.1045

/** An orthographic globe seen from above (lat0, lon0): a point's offset from the centre in radii, and whether it faces us. */
export function ortho(lat: number, lon: number, lat0: number, lon0: number): { x: number; y: number; front: boolean } {
  const dl = lon - lon0, cl = cosD(lat)
  return {
    x: cl * sinD(dl),
    y: -(cosD(lat0) * sinD(lat) - sinD(lat0) * cl * cosD(dl)),
    front: sinD(lat0) * sinD(lat) + cosD(lat0) * cl * cosD(dl) >= 0,
  }
}
/** The point on the globe under offset (x, y) (radii, y down), or null off the disc. */
export function unortho(x: number, y: number, lat0: number, lon0: number): { lat: number; lon: number } | null {
  const rho2 = x * x + y * y
  if (rho2 > 1 + 1e-6) return null // the deterministic sine is good to about 1e-7: points on the rim may land a hair outside
  const z = Math.sqrt(Math.max(0, 1 - rho2)), v = -y
  // rotate (x, v, z) back from the view frame to Earth's frame
  const lat = asinD(v * cosD(lat0) + z * sinD(lat0))
  const lon = lon0 + datan2(x, z * cosD(lat0) - v * sinD(lat0)) * DEG
  return { lat, lon: wrapLon(lon) }
}

/** A circular orbit through one fix. ISS: 51.64° inclination; the period follows from the altitude. */
export interface Fix { lat: number; lon: number; /** km */ alt: number; /** moving north */ ascending: boolean }
const EARTH_KM = 6378.137, MU = 398600.4418, SIDEREAL_S = 86164.0905
export const ISS_INCLINATION = 51.64
/** Orbital period in seconds at altitude `alt` km (a circular orbit). */
export const periodOf = (alt: number) => 2 * Math.PI * Math.sqrt((EARTH_KM + alt) ** 3 / MU)
/**
 * The ground track `dt` seconds from the fix (negative: where it was). The orbit is a circle at inclination `inc`
 * under a turning Earth: good to a degree or two over one orbit, which is what a track drawn in dots can show.
 */
export function groundTrack(fix: Fix, dt: number, inc = ISS_INCLINATION): { lat: number; lon: number } {
  const s = Math.max(-1, Math.min(1, sinD(fix.lat) / sinD(inc)))
  const u0 = fix.ascending ? asinD(s) : 180 - asinD(s)
  const node = fix.lon - datan2(cosD(inc) * sinD(u0), cosD(u0)) * DEG
  const u = u0 + (360 * dt) / periodOf(fix.alt)
  const lon = node + datan2(cosD(inc) * sinD(u), cosD(u)) * DEG - (360 * dt) / SIDEREAL_S
  return { lat: asinD(sinD(inc) * sinD(u)), lon: wrapLon(lon) }
}
