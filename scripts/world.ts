/**
 * Checks for the world board (#130, src/data/world.ts, src/engine/astro/geo.ts, src/widgets/boards/world*.ts):
 * - Payloads: malformed, out-of-range or oversized ISS and USGS responses throw a `ShapeError` before any map; the
 *   fixtures parse to the same mapping; quakes are newest first and capped; a source fed junk stays offline, a junk
 *   response after a good one keeps the good value (cached); an oversized Content-Length is refused unread.
 * - Polling: the ISS polls every 10 s, pauses while hidden (tab or card off screen) and sends nothing then.
 * - Geometry: the point under the Sun at the equinox and solstices, the globe's projection round-trips, the ground
 *   track passes through its fix and stays under the inclination, and one orbit later lies about 23° west.
 * - Land mask: a few known places are land or sea.
 * - Loading: a feed with nothing cached reads LOADING (its pending key) from the start until its first answer.
 * - Cards: one red each in every state; no two words overlap (every quake picked, both ISS views, long places); the
 *   quake picker snaps a tap to the nearest quake, hovering the map previews it, and the arrows clamp to the day's
 *   quakes; the frame time (warn-only); the Fuji tile and trail are sane, the hiker shows all the way up, the cone is
 *   symmetric with a narrow top, and the snow cap sits two tones above the sunlit rock (#465).
 * Fake env, no network. Called from verify.ts (`worldChecks(assert)`); also alone: `pnpm exec tsx scripts/world.ts`.
 */
import { ShapeError } from '../src/data/parse'
import type { FetchResponse } from '../src/data/source'
import { ISS_FIXTURE, ISS_MAX_POSITIONS, QUAKES_FIXTURE, QUAKES_MAX_FEATURES, QUAKES_SHOWN, issSource, mapIss, mapQuakes, parseIss, parseQuakes, quakesSource, shortPlace } from '../src/data/world'
import { textOf } from '../src/data/text'
import { groundTrack, ortho, periodOf, subsolar, unortho, wrapLon } from '../src/engine/astro/geo'
import { textId } from '../src/data/text'
import type { Layer } from '../src/engine/types'
import type { Pointer } from '../src/engine/context'
import { sampleLayersInto } from '../src/engine/sampler/gridSampler'
import { dot480 } from '../src/engine/theme/tokens'
import { withChrome, type WidgetPreset } from '../src/widgets'
import { isLand } from '../src/widgets/boards/world-land'
import { worldBoard } from '../src/widgets/boards/world'
import { worldTrail } from '../src/widgets/boards/world-trail'
import { peakOf } from '../src/widgets/boards/world-trail-terrain'
import { COLS, ROWS, sceneOf, silhouette, sunAt, terrainLayer } from '../src/widgets/boards/world-trail-scene'
import { worldIss } from '../src/widgets/boards/world-iss'
import { QMAP, worldQuakes } from '../src/widgets/boards/world-quakes'
import { onMap } from '../src/widgets/boards/world-kit'
import { detLint } from './lib/detLint'
import type { Assert } from './lib/check'
import { freezeWallClock } from './lib/freeze'
import { fmtLoaded, medianLoaded } from './lib/load'
import { fakeEnv, ok } from './live'

const rejects = (f: () => unknown) => { try { f(); return false } catch (e) { return e instanceof ShapeError } }
const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol

export async function worldChecks(assert: Assert) {
  // ── ISS payloads ──────────────────────────────────────────────────────────
  const pos = ISS_FIXTURE[1], iss = (patch: Record<string, unknown>) => () => parseIss([{ ...pos, ...patch }])
  const m = mapIss(ISS_FIXTURE)
  assert('world: ISS fixture maps to its last fix, heading north, in sunlight', m.issLat === pos.latitude && m.issLon === pos.longitude && m.issAsc === 1 && m.issSun === 1)
  assert('world: ISS positions are sorted by time, so the direction holds in any order', mapIss([...ISS_FIXTURE].reverse()).issAsc === 1 && mapIss([ISS_FIXTURE[1], { ...ISS_FIXTURE[0], latitude: 30, timestamp: pos.timestamp + 60 }]).issAsc === 1)
  assert(`world: ISS malformed or out of range → ShapeError (null, empty, over ${ISS_MAX_POSITIONS}, latitude 91, string longitude, altitude 9000, NaN speed, fractional time, odd visibility)`,
    [() => parseIss(null), () => parseIss([]), () => parseIss(Array.from({ length: ISS_MAX_POSITIONS + 1 }, () => pos)), iss({ latitude: 91 }), iss({ longitude: '12' }),
      iss({ altitude: 9000 }), iss({ velocity: NaN }), iss({ timestamp: 1.5 }), iss({ visibility: '<b>' }), iss({ visibility: 'x'.repeat(1e5) })].every(rejects))

  // ── USGS payloads ─────────────────────────────────────────────────────────
  const feat = QUAKES_FIXTURE.features[0], fc = (features: unknown) => ({ type: 'FeatureCollection', features })
  const withProps = (p: Record<string, unknown>) => () => parseQuakes(fc([{ ...feat, properties: { ...feat.properties, ...p } }]))
  const withCoords = (c: unknown) => () => parseQuakes(fc([{ ...feat, geometry: { type: 'Point', coordinates: c } }]))
  const qs = parseQuakes(QUAKES_FIXTURE), mq = mapQuakes(QUAKES_FIXTURE)
  assert('world: quakes newest first; the newest three keep a short place; the rest are capped', qs.every((q, i) => i === 0 || qs[i - 1].at >= q.at) && mq.qCount === QUAKES_FIXTURE.features.length
    && textOf(mq.qPlace0) === 'SAUMLAKI, INDONESIA' && mq[`qMag${QUAKES_SHOWN - 1}`] === -9 && !(`qMag${QUAKES_SHOWN}` in mq))
  assert('world: short place drops a leading "N km DIR of", keeps any other name whole', shortPlace('60 km S of Whites City, New Mexico') === 'Whites City, New Mexico' && shortPlace('Gulf of Aden') === 'Gulf of Aden' && shortPlace('12 km WNW of Anza, CA') === 'Anza, CA' && shortPlace('South Sandwich Islands region') === 'South Sandwich Islands region')
  const many = fc(Array.from({ length: 300 }, (_, i) => ({ ...feat, properties: { ...feat.properties, time: i * 1000 } })))
  assert('world: a big day maps only the newest quakes, and counts them all', mapQuakes(many).qCount === 300 && mapQuakes(many).qAt0 === 299)
  assert('world: a quake without a magnitude is skipped, not an error', parseQuakes(fc([{ ...feat, properties: { ...feat.properties, mag: null } }])).length === 0)
  assert('world: a place string is cut, never rejected', parseQuakes(fc([{ ...feat, properties: { ...feat.properties, place: 'x'.repeat(10_000) } }]))[0].place.length === 80)
  assert(`world: USGS malformed or out of range → ShapeError (not a collection, over ${QUAKES_MAX_FEATURES} features, magnitude 12, string time, latitude 200, 4 coordinates, no geometry)`,
    [() => parseQuakes(null), () => parseQuakes({ type: 'Feature', features: [] }), () => parseQuakes(fc('all')), () => parseQuakes(fc(Array.from({ length: QUAKES_MAX_FEATURES + 1 }, () => feat))),
      withProps({ mag: 12 }), withProps({ time: 'today' }), withCoords([10, 200, 5]), withCoords([1, 2, 3, 4]), withCoords('here'), () => parseQuakes(fc([{ ...feat, geometry: null }]))].every(rejects))

  // ── sources on a fake env ─────────────────────────────────────────────────
  {
    const f = fakeEnv([() => ok([{ ...pos, latitude: 'up' }]), () => ok(ISS_FIXTURE), () => ok({ nope: 1 })])
    const src = issSource(10_000, f.env), off = src.subscribe(() => {})
    await f.advance(0)
    const first = src.snapshot()
    await f.advance(10_000)
    const good = src.snapshot()
    await f.advance(10_000)
    const after = src.snapshot()
    assert('world: ISS fed junk stays offline on the fixture; junk after a good fix keeps the fix (cached)',
      first.status === 'offline' && good.status === 'live' && good.data.issLat === pos.latitude && after.status === 'cached' && after.data.issLat === pos.latitude, `${first.status} → ${good.status} → ${after.status}`)
    assert('world: the ISS request asks for now and a minute ago, in seconds', /positions\?timestamps=\d+,\d+&units=kilometers$/.test(f.calls[1]?.url ?? '') && (() => { const [a, b] = f.calls[1].url.split('=')[1].split('&')[0].split(',').map(Number); return b - a === 60 })())
    off()
  }
  {
    const f = fakeEnv(Array.from({ length: 20 }, () => () => ok(ISS_FIXTURE)))
    const src = issSource(10_000, f.env), off = src.subscribe(() => {})
    await f.advance(0); await f.advance(30_000)
    const visible = f.calls.length
    f.setHidden(true); await f.advance(120_000)
    const hidden = f.calls.length
    f.setHidden(false); await f.advance(0)
    assert('world: ISS polls every 10 s while visible, sends nothing while hidden (tab or card off screen), and asks again on return', visible === 4 && hidden === visible && f.calls.length === visible + 1, `${visible}, ${hidden}, ${f.calls.length}`)
    off(); await f.advance(60_000)
    assert('world: the last card gone, the ISS stops polling', f.calls.length === visible + 1 && f.pending() === 0)
  }
  {
    const huge: FetchResponse = { ok: true, status: 200, headers: { get: h => (h === 'content-length' ? '99000000' : null) }, json: async () => { throw new Error('read the body') } }
    const f = fakeEnv([() => huge])
    const src = quakesSource(5 * 60_000, f.env), off = src.subscribe(() => {})
    await f.advance(0)
    assert('world: a quakes response over 4 MB is refused before its body is read', src.snapshot().status === 'offline' && /over 4000000 bytes/.test(src.snapshot().error ?? ''), src.snapshot().error ?? '')
    off()
  }

  // ── geometry ──────────────────────────────────────────────────────────────
  const eq = subsolar(Date.UTC(2026, 2, 20, 12)), jun = subsolar(Date.UTC(2026, 5, 21, 12)), dec = subsolar(Date.UTC(2026, 11, 21, 0))
  assert('world: the point under the Sun: near 0° at the March equinox noon, 23.4°N in June, 23.4°S at midnight in December (over the date line)',
    near(eq.lat, 0, .6) && near(eq.lon, 0, 3) && near(jun.lat, 23.44, .1) && near(dec.lat, -23.44, .1) && near(Math.abs(dec.lon), 180, 3), JSON.stringify({ eq, jun, dec }))
  let worst = 0
  for (let i = 0; i < 400; i++) {
    const lat = -80 + (i * 37) % 160, lon = -179 + (i * 71) % 358, lat0 = -40 + (i % 9) * 10, lon0 = -180 + (i % 13) * 30, p = ortho(lat, lon, lat0, lon0)
    if (!p.front) continue
    const back = unortho(p.x, p.y, lat0, lon0)
    worst = Math.max(worst, back ? Math.abs(back.lat - lat) + Math.abs(wrapLon(back.lon - lon)) * Math.cos((lat * Math.PI) / 180) : 99)
  }
  assert('world: the globe projection round-trips (front side, to the precision of the deterministic sine)', worst < 1e-5, `${worst}`)
  const fix = { lat: 28.24, lon: 72.31, alt: 421.6, ascending: true }, P = periodOf(fix.alt)
  const at0 = groundTrack(fix, 0), orbit = groundTrack(fix, P), track = Array.from({ length: 200 }, (_, i) => groundTrack(fix, (i - 100) * 30))
  assert('world: the ground track passes through its fix, stays under 51.64°, heads north when ascending, and lies ~23° west one orbit on',
    near(at0.lat, fix.lat, 1e-6) && near(wrapLon(at0.lon - fix.lon), 0, 1e-6) && track.every(p => Math.abs(p.lat) <= 51.65) && groundTrack(fix, 60).lat > fix.lat
    && near(P / 60, 92.8, .5) && near(orbit.lat, fix.lat, 1e-6) && near(wrapLon(fix.lon - orbit.lon), 23.2, .6), `${(P / 60).toFixed(2)} min, ${wrapLon(fix.lon - orbit.lon).toFixed(2)}°`)
  assert('world: the land mask: Sahara, Siberia, Amazon, Australia are land; the mid-Pacific, mid-Atlantic, Indian Ocean are sea',
    isLand(23, 10) && isLand(62, 100) && isLand(-5, -60) && isLand(-25, 134) && !isLand(0, -150) && !isLand(30, -40) && !isLand(-20, 80))

  // ── loading ───────────────────────────────────────────────────────────────
  {
    const f = fakeEnv([() => new Error('offline'), () => ok(ISS_FIXTURE)])
    const src = issSource(10_000, f.env), seen: string[] = []
    const off = src.subscribe(sn => seen.push(`${sn.status}:${sn.data.issWait}`))
    const first = seen[seen.length - 1]
    await f.advance(0)
    const failed = seen[seen.length - 1]
    await f.advance(30_000)
    assert('world: a feed with nothing cached reads LOADING until its first answer, a failure included; the fixture never does',
      issSource(10_000, f.env).fixture.issWait === 0 && first === 'offline:1' && failed === 'offline:0' && seen.includes('live:0') && !seen.slice(seen.indexOf(failed)).some(x => x.endsWith(':1')), seen.join(' '))
    off()
  }

  // ── cards ─────────────────────────────────────────────────────────────────
  const Real = Date
  freezeWallClock()
  try {
    const states = [{ issStatus: 2, qStatus: 2 }, { issStatus: 1, qStatus: 1 }, { issStatus: 0, qStatus: 0 }, { issStatus: 0, qStatus: 0, issWait: 1, qWait: 1 }]
    // @ts-expect-error (#553): open type error, fix and drop this line
    const reds = states.map(st => worldBoard.map(p => p.layers({ t: 0, data: { ...p.defaults, ...st } }).filter(l => l.tone === 'active').length).join())
    assert('world: one red per card while live, cached, on sample data and loading', reds.every(r => r.split(',').every(n => n === '1')), reds.join(' / '))

    // words never overlap: every quake picked, both ISS views, a long place name and a long region
    // a lattice layer's bounds are lattice cells from its origin: map them back to card cells
    // @ts-expect-error (#553): open type error, fix and drop this line
    const card = (l: Layer, [c0, r0, c1, r1]: number[]) => { const L = l.lattice ?? 1, [ox, oy] = l.origin ?? [0, 0]; return [ox + c0 * L, oy + r0 * L, ox + c1 * L, oy + r1 * L] }
    const boxes = (ls: Layer[]) => ls.flatMap(l => (l.field.text && l.field.bounds ? [{ text: l.field.text, b: card(l, l.field.bounds) }] : []))
    const clash = (ls: Layer[]) => {
      const bs = boxes(ls), out: string[] = []
      for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
        const [a, b] = [bs[i].b, bs[j].b]
        if (a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]) out.push(`"${bs[i].text}" × "${bs[j].text}"`)
      }
      return out
    }
    const long = { qPlace0: textId('Kepulauan Barat Daya Regency Region, Maluku Barat Daya Islands Region'), qPlace1: textId('Some Very Long Region Name, Islands Of The South'), qAt0: 0 }
    const datas = [...Array.from({ length: QUAKES_SHOWN }, (_, pick) => ({ ...worldQuakes.defaults, pick })), { ...worldQuakes.defaults, ...long }]
    const overlaps = [
      // @ts-expect-error (#553): open type error, fix and drop this line
      ...datas.flatMap(d => clash(worldQuakes.layers({ t: 0, data: d })).map(c => `quakes pick ${d.pick}: ${c}`)),
      ...[0, 1].flatMap(view => clash(worldIss.layers({ t: 0, data: { ...worldIss.defaults, view, issLat: -51.6, issLon: -179.9, issVel: 34_999, issAlt: 999 } })).map(c => `iss view ${view}: ${c}`)),
    ]
    assert('world: no two words overlap on the quake card (every pick, long places) or the ISS card (both views)', overlaps.length === 0, overlaps.slice(0, 4).join('; '))

    // the picker: a tap snaps to the nearest quake, hovering previews it, arrows stop at the day's last quake
    const pickCtl = worldQuakes.controls!.find(c => c.key === 'pick')!, d = worldQuakes.defaults!
    const q = (i: number) => onMap(QMAP, d[`qLat${i}`], d[`qLon${i}`])
    const tapped = [3, 7, 12].map(i => pickCtl.map!(q(i)[0] + .8, q(i)[1] - .6, 0))
    const ptr = (x: number, y: number): Pointer => ({ id: 1, x, y, inside: true, down: false, tDown: 0, tUp: 0, vx: 0, vy: 0, pressure: 0 })
    const said = (ls: Layer[]) => ls.map(l => l.field.text).filter(Boolean).join('|')
    const hover = said(worldQuakes.layers({ t: 0, data: d, pointers: [ptr(...q(5))] })), picked5 = said(worldQuakes.layers({ t: 0, data: { ...d, pick: 5 } }))
    const past = said(worldQuakes.layers({ t: 0, data: { ...d, pick: QUAKES_SHOWN - 1 } })), last = said(worldQuakes.layers({ t: 0, data: { ...d, pick: d.qCount - 1 } }))
    assert('world: a tap picks the nearest quake, hovering the map shows it, a pick past the day’s quakes shows the last one',
      tapped.join() === '3,7,12' && hover === picked5 && past === last && pickCtl.map!(72, 130, 4) === 4, `${tapped} ${hover === picked5} ${past === last}`)

    const frame = (p: WidgetPreset) => sampleLayersInto(withChrome(p)({ t: 0, data: { ...p.defaults } }), p.grid, p.style, dot480)
    for (const p of worldBoard) {
      for (let i = 0; i < 3; i++) frame(p)
      const r = medianLoaded(() => frame(p), 9)
      assert(`world: ${p.id} frame ≤ 4 ms (layers + sample, median warm × load)`, r.ms <= 4 * r.load, `${fmtLoaded(r)}, ${frame(p).n} dots`)
    }

    // the mountain trail (#465): the baked tile and trail stay sane, and the hiker shows (the one red) all the way up
    const fuji = peakOf('fuji'), walked = fuji.dist[fuji.dist.length - 1]
    assert('world: the Fuji tile tops out near 3,776 m and the Yoshida Trail climbs from the 5th Station (2,305 m) to the rim over about 7 km',
      Math.abs(fuji.top - 3776) < 100 && Math.abs(fuji.elev[0] - 2305) < 60 && fuji.elev[fuji.elev.length - 1] > 3650 && walked > 6500 && walked < 7500,
      `top ${Math.round(fuji.top)}, start ${Math.round(fuji.elev[0])}, end ${Math.round(fuji.elev[fuji.elev.length - 1])}, ${Math.round(walked)} m`)
    const hidden = Array.from({ length: 41 }, (_, i) => i / 40).filter(w => worldTrail.layers({ t: 0, data: { walk: w, sun: .3 } }).filter(l => l.tone === 'active').length !== 1)
    assert('world: the hiker is on screen at every point of the trail', !hidden.length, hidden.join())
    // it reads as Fuji's cone: the two flanks match in the silhouette, the flat top is narrow and centred
    const sc = sceneOf(), sil = silhouette(sc), crest = Math.min(...sil), flat = sil.reduce((n, r) => n + (r === crest ? 1 : 0), 0)
    // the cone's axis: the median middle of the silhouette at the heights below the crest (the crater rim is uneven)
    const centres = Array.from({ length: 18 }, (_, j) => { const r = crest + 3 + j, l = sil.findIndex(v => v <= r); return (l + sil.findLastIndex(v => v <= r)) / 2 }).sort((a, b) => a - b)
    const mid = centres[9], at = (x: number) => { const i = Math.floor(x), f = x - i; return sil[i] * (1 - f) + sil[Math.min(COLS - 1, i + 1)] * f }, gaps: number[] = []
    for (let d = 2; d <= 22; d++) if (mid - d >= 0 && mid + d < COLS - 1) gaps.push(Math.abs(at(mid - d) - at(mid + d)))
    const asym = gaps.reduce((a, b) => a + b, 0) / gaps.length
    assert("world: the trail card's cone is near-symmetric (flank rows at matching offsets ≤ 1 apart on average, ≤ 3 at worst), its top narrow (≤ 15% of the width) and centred",
      asym <= 1 && Math.max(...gaps) <= 3 && flat <= COLS * .15 && Math.abs(mid - (COLS - 1) / 2) <= 3, `mean ${asym.toFixed(2)}, worst ${Math.max(...gaps).toFixed(1)}, top ${flat}/${COLS}, axis column ${mid}`)
    // the snow cap stands two tone steps above the sunlit rock below it, at every sun
    const TONE = ['faint', 'mid', 'idle', 'value'], caps: string[] = []
    for (const ph of [0, .25, .5, .75, 1]) {
      const L = terrainLayer(sc, ph, 0, new Uint8Array(COLS * ROWS)), rows = L.field.cells!.rows, { dir } = sunAt(ph), sum = [0, 0], n = [0, 0]
      sc.sites.forEach((k, i) => {
        if (sc.nx[i] * dir[0] + sc.ny[i] * dir[1] + sc.nz[i] * dir[2] <= .06) return
        const tone = L.toneOf!(0, (k % COLS) / (COLS - 1), Math.floor(k / COLS) / (rows - 1))
        if (tone) { sum[sc.snow[i]] += TONE.indexOf(tone); n[sc.snow[i]]++ }
      })
      const rock = sum[0] / n[0], cap = sum[1] / n[1]
      if (!(cap - rock >= 2)) caps.push(`sun ${ph}: cap ${cap.toFixed(2)}, rock ${rock.toFixed(2)}`)
    }
    assert("world: the trail card's snow cap beats the sunlit rock by two tone steps at every sun", !caps.length, caps.join('; '))
  } finally {
    globalThis.Date = Real
  }

  const det = detLint(['src/engine/astro/geo'])
  assert('det: no engine-specific Math in src/engine/astro/geo.ts', !det.violations.length && det.scanned.length === 1, det.violations.map(x => `${x.file}:${x.line} ${x.rule}`).join('; '))
}

const self = process.argv[1]?.replace(/\\/g, '/')
if (self && import.meta.url.endsWith(self.split('/').slice(-2).join('/'))) {
  const { assert, done } = (await import('./lib/check')).checker('world')
  await worldChecks(assert)
  done()
}
