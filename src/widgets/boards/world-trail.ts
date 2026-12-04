/**
 * World board, card 04 (#465): MOUNTAIN TRAIL. One real peak in tilted relief and the trail up it. The terrain is
 * baked from SRTM (`./world-trail-data.ts`), drawn on a coarse lattice and hillshaded under a low sun; the trail is a
 * bright dotted line and the hiker on it is the card's one red. Under the map, the trail's elevation profile.
 */
import type { Field, Layer, Tone } from '../../engine/types'
import { latticeGrid } from '../../engine/sampler/gridSampler'
import { layer, type WidgetPreset } from '../types'
import { T, grouped, tile, type Pt } from './world-kit'
import { fitView, heightAt, normalAt, peakOf, project, reliefAt, shadowAt, type Peak, type Projected, type View } from './world-trail-terrain'

/** Terrain lattice: sites 2 cells apart from row TOP down. */
const LAT = 2, TOP = 16
const SUB = latticeGrid({ cols: 144, rows: 144 }, LAT, [0, TOP])

export interface TrailLook { peak: string; view: 'oblique' | 'plan'; az: number; tilt: number; exag: number; contours: number; rows: number; dist?: number; zoom?: number; sunEl?: number }

/** A lattice layer from per-site values and tones (index into `tones`, -1 = none). */
function siteLayer(cols: number, rows: number, val: Float32Array, tone: Int8Array, tones: Tone[], origin: [number, number]): Layer {
  const sub = latticeGrid({ cols: 144, rows: 144 }, LAT, origin)
  const at = (u: number, v: number) => { const c = Math.round(u * (sub.cols - 1)), r = Math.round(v * (sub.rows - 1)); return c >= 0 && r >= 0 && c < cols && r < rows ? r * cols + c : -1 }
  const field: Field = (u, v) => { const k = at(u, v); return k < 0 || tone[k] < 0 ? 0 : val[k] }
  return { field, lattice: LAT, origin, toneOf: (_, u, v) => { const k = at(u, v); return k < 0 || tone[k] < 0 ? undefined : tones[tone[k]] } }
}

const TONES: Tone[] = ['faint', 'mid', 'idle', 'value']
/** The hillshaded terrain: tone and size from the light, minor contours every 100 m as mid lines, every 500 m brighter. */
function terrain(p: Peak, pr: Projected, look: TrailLook, sun: [number, number, number], knock: (k: number) => boolean): Layer {
  const { cols, rows } = pr.view, n = cols * rows, val = new Float32Array(n), tone = new Int8Array(n).fill(-1)
  const I = look.contours || 1e9, hs = new Float32Array(n).fill(NaN)
  for (let k = 0; k < n; k++) if (pr.gx[k] === pr.gx[k]) hs[k] = heightAt(p, pr.gx[k], pr.gy[k])
  let dmin = Infinity, dmax = -Infinity
  for (let k = 0; k < n; k++) if (hs[k] === hs[k]) { dmin = Math.min(dmin, pr.depth[k]); dmax = Math.max(dmax, pr.depth[k]) }
  for (let k = 0; k < n; k++) {
    if (hs[k] !== hs[k] || knock(k)) continue
    const x = pr.gx[k], y = pr.gy[k], [nx, ny, nz] = normalAt(p, x, y, look.exag)
    const lam = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]) * (1 - .75 * shadowAt(p, x, y, sun, look.exag))
    const far = look.view === 'plan' ? 0 : (pr.depth[k] - dmin) / Math.max(1e-6, dmax - dmin)
    let v = Math.max(0, Math.min(1, (.1 + .95 * lam ** 1.3 + .22 * reliefAt(p, x, y)) * (1 - .25 * far)))
    let t = v >= .5 ? 2 : v >= .26 ? 1 : 0
    if (look.contours > 0) {
      const band = Math.floor(hs[k] / I), r = k + 1, d = k + cols
      const edge = (q: number) => q < n && hs[q] === hs[q] && Math.floor(hs[q] / I) !== band
      const er = k % cols < cols - 1 && edge(r), ed = edge(d)
      if (er || ed) {
        const major = Math.floor(Math.max(hs[k], hs[er ? r : d]) / I) % 5 === 0
        if (major) { t = 2; v = .72 } else { t = 1; v = .46 }
      }
    }
    val[k] = Math.max(.12, v); tone[k] = t
  }
  return siteLayer(cols, rows, val, tone, TONES, [0, TOP])
}

const km = (m: number) => `${(m / 1000).toFixed(1)} KM`
export function trailCard(id: string, look: TrailLook): WidgetPreset {
  return {
    id, name: 'Mountain Trail', label: 'MOUNTAIN TRAIL', group: 'composite', ...tile,
    layers: ctx => {
      const p = peakOf(look.peak), t = ctx.t, plan = look.view === 'plan'
      const home: View = plan
        ? { az: Math.PI, tilt: Math.PI / 2 - 1e-3, cols: SUB.cols, rows: look.rows, cx: 0, cy: 0, scale: 1, exag: 1, dist: 1e5 }
        : { az: look.az, tilt: look.tilt, cols: SUB.cols, rows: look.rows, cx: 0, cy: 0, scale: 1, exag: look.exag, dist: look.dist ?? 150 }
      const pr = project(p, fitView(p, home, 0, plan ? 0 : 7, plan ? 0 : look.zoom ?? 1.6))
      // the sun: low, from the viewer's left round behind the viewer to the right, every 30 s (east is on the left
      // of a camera standing north), so the faces in view are lit from the side the sun shows on
      const phase = plan ? .3 : ((t / 30) % 1), sAz = look.az + Math.PI / 2 + .3 - (Math.PI + .6) * phase, sEl = (look.sunEl ?? .42) + .2 * Math.sin(Math.PI * phase)
      const sun: [number, number, number] = [Math.sin(sAz) * Math.cos(sEl), Math.cos(sAz) * Math.cos(sEl), Math.sin(sEl)]

      // the trail on screen (card cells), kept where the ground in front doesn't hide it
      const cols = pr.view.cols, trail: Pt[] = [], along: number[] = []
      let last: Pt | null = null
      p.path.forEach((q, i) => {
        const [sx, sy, d] = pr.project(q[0], q[1], p.elev[i]), ix = Math.round(sx), iy = Math.round(sy)
        if (ix < 0 || iy < 0 || ix >= cols || iy >= pr.view.rows || d > pr.depth[iy * cols + ix] + 4) { last = null; return }
        const c: Pt = [sx * LAT, TOP + sy * LAT]
        if (!last || Math.hypot(c[0] - last[0], c[1] - last[1]) >= 2.6) { trail.push(c); along.push(p.dist[i]); last = c }
      })
      const total = p.dist[p.dist.length - 1], walk = .62, hk = along.findIndex(d => d >= walk * total), hiker = trail[Math.max(0, hk)]
      // terrain sites under the trail and the hiker step aside, so the line reads on any slope
      const near = (k: number) => {
        const x = (k % cols) * LAT, y = TOP + Math.floor(k / cols) * LAT
        if (hiker && Math.hypot(x - hiker[0], y - hiker[1]) < 3.4) return true
        for (const q of trail) if (Math.abs(x - q[0]) < 1.6 && Math.abs(y - q[1]) < 1.6) return true
        return false
      }
      const out: Layer[] = [terrain(p, pr, look, sun, near)]

      if (!plan) {
        // the sun's track over the peak and the sun on it
        const arc: Pt[] = [], cx = 72, cy = TOP + 62, rx = 66, ry = 54
        for (let a = -1.3; a <= 1.3 + 1e-9; a += .065) arc.push([cx + rx * Math.sin(a), cy - ry * Math.cos(a)])
        const sa = -1.3 + 2.6 * phase, sp: Pt = [cx + rx * Math.sin(sa), cy - ry * Math.cos(sa)]
        const sky = arc.filter(q => { const k = Math.round((q[1] - TOP) / LAT) * cols + Math.round(q[0] / LAT); return !(pr.gx[k] === pr.gx[k]) && Math.hypot(q[0] - sp[0], q[1] - sp[1]) > 5 })
        out.push(layer(T.dots(sky, .7), 'faint'))
        const sk = Math.round((sp[1] - TOP) / LAT) * cols + Math.round(sp[0] / LAT)
        if (!(pr.gx[sk] === pr.gx[sk])) out.push(layer(T.dots([sp], 4.2), 'value'), layer(T.dotRing(sp[0], sp[1], 4.6, { spacing: 2.2, size: .7 }), 'idle'))
      }
      out.push(layer(T.dots(trail, 1.2), 'value'))
      if (hiker) out.push(layer(T.dots([hiker], 3.6), 'active'))
      // the summit: a tick and its height in 5 × 7 type
      const [ssx, ssy] = pr.project(p.summit[0], p.summit[1], p.top), sx = ssx * LAT, sy = TOP + ssy * LAT
      const label = grouped(p.data.summitM)
      const lx = sx + 5 + T.size(label)[0] > 143 ? sx - 5 - T.size(label)[0] : sx + 5
      out.push(layer(T.dots([[sx, sy - 3], [sx, sy - 5.2], [sx, sy - 7.4]], .9), 'value'), layer(T.text(label, lx, sy - 11), 'value'))

      // header
      out.push(layer(T.text(p.data.name, 1, 10), 'value'), layer(T.text(p.data.place, 143, 10, { align: 'right' }), 'mid'))
      // the elevation profile: the ground under the trail, the walked part brighter, a white cursor at the hiker
      const py = TOP + look.rows * LAT + 3, ph = 130 - py, e0 = Math.min(...p.elev), e1 = Math.max(...p.elev)
      const fill: Pt[] = [], walked: Pt[] = [], ahead: Pt[] = []
      const elevAt = (d: number) => { let i = 1; while (i < p.dist.length - 1 && p.dist[i] < d) i++; const f = (d - p.dist[i - 1]) / Math.max(1e-6, p.dist[i] - p.dist[i - 1]); return p.elev[i - 1] + (p.elev[i] - p.elev[i - 1]) * Math.max(0, Math.min(1, f)) }
      const cur = 1 + Math.round(walk * 71) * 2
      for (let x = 1; x <= 143; x += 2) {
        const top = Math.round((py + ph - 1 - ((elevAt(((x - 1) / 142) * total) - e0) / Math.max(1, e1 - e0)) * (ph - 3)) / 2) * 2
        ;(x <= cur ? walked : ahead).push([x, top])
        for (let y = top + 2; y <= py + ph; y += 2) if (x !== cur) fill.push([x, y])
      }
      const curTop = walked[walked.length - 1][1]
      out.push(layer(T.dots(fill, .8), 'faint'), layer(T.dots(ahead, 1.3), 'mid'), layer(T.dots(walked.filter(q => q[0] !== cur), 1.3), 'idle'))
      out.push(layer(T.dots(Array.from({ length: Math.floor((py + ph - curTop) / 2) + 1 }, (_, j): Pt => [cur, curTop + j * 2]), 1.1), 'value'))
      const here = elevAt(walk * total)
      out.push(layer(T.text(`${grouped(here)} M`, 1, py), 'value'))
      out.push(layer(T.text(p.data.trail, 1, 135), 'idle'), layer(T.text(`${(walk * total / 1000).toFixed(1)}/${km(total)}`, 143, 135, { align: 'right' }), 'mid'))
      return out
    },
  }
}
