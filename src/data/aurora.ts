/**
 * The aurora card's live source (#532): the planetary K-index from NOAA's Space Weather Prediction Center.
 *
 * The feed (`KP_URL`, open data, no key, open CORS) lists the last week of 3-hour Kp values, oldest first. The card
 * keeps the last `KP_SLOTS` (three days): `kp0` is the oldest slot and `kp23` the latest, with `kpEnd` the latest
 * slot's start in hours since 1970 (UTC). It polls every 30 minutes while the card is near the viewport and the tab is
 * visible, backs off on failure, keeps the last good value (CACHED) and falls back to a fixed fixture (SAMPLE).
 *
 * Every response is hostile until `parseKp` passes it (on the fetch, and again in `map`, which pushed payloads take
 * too): a list of at most `KP_MAX_ROWS` rows, each a `YYYY-MM-DDTHH:MM:SS` time and a Kp from 0 to 9. The feed has sent
 * rows as objects (`{ time_tag, Kp }`) and, before that, as arrays under a header row; both shapes pass. A row dated
 * more than `KP_FUTURE_H` hours past now is dropped (a feed can't know the future), and a list with no other row fails.
 */
import { createSource, fetchJson, type Data, type Source, type SourceEnv } from './source'
import { bad, list, num, obj, str } from './parse'
import { broadcast, poll } from './transports'
import { inViewEnv } from './view'

export const KP_URL = 'https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json'
/** Three days of 3-hour slots. */
export const KP_SLOTS = 24
/** The feed holds about a week (56 rows); far more is not this feed. */
export const KP_MAX_ROWS = 400
export interface KpRow { at: number; kp: number }
/** Rows (and a cached latest slot) dated past now by more than this are not believed. */
export const KP_FUTURE_H = 6
/** The card stops saying NOW and LIVE once the latest slot ended more than this long ago (the feed has fallen behind). */
export const KP_STALE_H = 6
const TIME = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/
/** A feed time (UTC, no zone) → hours since 1970. */
function hoursOf(tag: string): number {
  const m = TIME.exec(tag)
  if (!m) bad('Kp time')
  const [, y, mo, d, h, mi] = m!.map(Number)
  const ms = Date.UTC(y, mo - 1, d, h, mi)
  if (!Number.isFinite(ms) || y < 1990 || y > 2200) bad('Kp time')
  return ms / 3_600_000
}
/** The feed's rows, oldest first; the header row of the array shape is skipped, and rows dated past `now` + `KP_FUTURE_H` dropped. */
export function parseKp(raw: unknown, now = Date.now()): KpRow[] {
  const rows: KpRow[] = [], latest = now / 3_600_000 + KP_FUTURE_H
  for (const r of list(raw, 'Kp rows', KP_MAX_ROWS)) {
    if (Array.isArray(r)) {
      if (r[0] === 'time_tag') continue
      const kp = typeof r[1] === 'string' ? Number(r[1]) : r[1]
      rows.push({ at: hoursOf(str(r[0], 'Kp time', 32)), kp: num(kp, 'Kp', 0, 9) })
    } else {
      const o = obj(r, 'Kp row')
      rows.push({ at: hoursOf(str(o.time_tag, 'Kp time', 32)), kp: num(o.Kp, 'Kp', 0, 9) })
    }
  }
  const kept = rows.filter(r => r.at <= latest)
  if (!kept.length) bad(rows.length ? 'Kp rows (all in the future)' : 'Kp rows (empty)')
  return kept.sort((a, b) => a.at - b.at)
}
/**
 * Rows → data: the last three days, each slot by its time (3 hours apart, back from the latest row), so a dropped row
 * can't shift the slots after it. A slot with no row takes the latest row before it, or the oldest row when none is.
 */
export function mapKp(raw: unknown, now = Date.now()): Data {
  const rows = parseKp(raw, now), last = rows[rows.length - 1], out: Data = { kpEnd: last.at }
  let r = 0
  for (let i = 0; i < KP_SLOTS; i++) {
    const at = last.at - 3 * (KP_SLOTS - 1 - i)
    while (r + 1 < rows.length && rows[r + 1].at <= at + .5) r++
    out[`kp${i}`] = rows[r].kp
  }
  return out
}
/**
 * Fixture: three days up to the slot from 09:00 UTC on 1 Jan 2026 (the golden clock). A quiet start at 0.67, an
 * unsettled night a day and a half ago, a lull at 2, then a sudden storm: 7 three hours ago (the red fringe shows
 * there) and 5 now. Shots reach each with one slider key: Home (0.67), PageDown (2) and the left arrow (7).
 */
export const KP_FIXTURE_END = Date.UTC(2026, 0, 1, 9) / 1000
const FIXTURE_KP = [.67, 1, 1.33, 1, 1.67, 2, 2.33, 3, 3.67, 4.33, 4.67, 4, 3.33, 3, 2.67, 3, 3.67, 3.33, 2.67, 2.33, 2, 2, 7, 5]
export const KP_FIXTURE = FIXTURE_KP.map((Kp, i) => ({
  time_tag: new Date((KP_FIXTURE_END - (KP_SLOTS - 1 - i) * 3 * 3600) * 1000).toISOString().slice(0, 19), Kp, a_running: 0, station_count: 8,
}))
export const kpKeys = Array.from({ length: KP_SLOTS }, (_, i) => `kp${i}`)

/**
 * A reply slower than this counts as a failure: the request is aborted (so a hung connection can't pile up behind the
 * next poll), and the source keeps what it shows (the cache or the fixture) and backs off.
 */
export const KP_TIMEOUT_MS = 15_000
async function fetchKp(e: SourceEnv): Promise<unknown> {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null
  let timer: unknown
  const late = new Promise<never>((_, no) => { timer = e.setTimeout(() => { ctl?.abort(); no(new Error(`no reply in ${KP_TIMEOUT_MS / 1000} s`)) }, KP_TIMEOUT_MS) })
  try {
    const raw = await Promise.race([fetchJson<unknown>(e, KP_URL, undefined, 64_000, ctl?.signal), late])
    parseKp(raw, e.now())
    return raw
  } finally { e.clearTimeout(timer) }
}

/** A browser probe (`launch` in scripts/lib/cdp.ts sets `__DOT_PROBE__`) keeps the fixture: probes and their shots never wait on NOAA. */
const PROBE = (globalThis as { __DOT_PROBE__?: unknown }).__DOT_PROBE__ === true

export function kpSource(intervalMs = 30 * 60_000, env: SourceEnv | (() => SourceEnv) = inViewEnv('[data-card-id="live-aurora"]'), probe = PROBE): Source<unknown> {
  return createSource<unknown>({
    id: 'kp', statusKey: 'kpStatus', staleMs: 3 * intervalMs,
    fixture: mapKp(KP_FIXTURE, KP_FIXTURE_END * 1000),
    map: mapKp,
    transports: probe ? [] : [poll(fetchKp, intervalMs, { baseMs: 30_000, maxMs: 60 * 60_000 }), broadcast('kp')],
  }, env)
}
