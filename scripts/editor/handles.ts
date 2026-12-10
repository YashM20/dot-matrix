/**
 * #33 checks, the last on-canvas handles: a ring's or disc's centre dragged apart from the layer's other params, the
 * handles of a spec generator's params (rect / box corners, rule ends, disc and ring centre and radius, line points,
 * icon and CJK size) and a raster's window corners (a crop that re-cuts the asset). Every drag lands on whole cells of
 * the layer's own grid and is one undo step. `pnpm verify` runs them through `editorHandleChecks()` (group
 * `editor-handles`); `scripts/editor.ts` runs them too. Alone: `node_modules/.bin/tsx scripts/editor/handles.ts`.
 */
import { addFrame, addLayer, blankCard, editLayer, EDITOR_VERSION, layerDots, lit, type EditorDoc, type EditorFrame } from '../../src/components/editor/doc'
import { dragSiteHandle, siteHandles } from '../../src/components/editor/direct'
import { dragSpecHandle, recutRaster, specHandles, windowBox, windowOf, type GenLayer, type RasterLayer } from '../../src/components/editor/specHandles'
import { useEditor } from '../../src/components/editor/store'
import { historyOf, sitesLayer, type SpecLayer, type StudioLayer } from '../../src/components/studio/doc'
import { decodeSamples, encodeSamples, fromBase64, toBase64 } from '../../src/spec/codec'
import type { GeneratorLayerSpec, LayerSpec, RasterLayerSpec } from '../../src/spec/types'
import { validateSpecLayer } from '../../src/spec/validate'

type Assert = (name: string, cond: boolean, detail?: string) => void
const TAU = Math.PI * 2
const P = 4 // card pitch of the test frame

function frameWith(...layers: StudioLayer[]): EditorDoc {
  let d = addFrame({ kind: 'dot480.editor', v: EDITOR_VERSION, name: 't', frames: [] }, blankCard({ cols: 80, rows: 80, pitch: P }), { at: { x: 0, y: 0 } }).doc
  for (const l of layers) d = addLayer(d, d.frames[0].id, l)
  return d
}
const spec = <S extends LayerSpec>(s: S): SpecLayer & { spec: S } => ({ id: `s${Math.random().toString(36).slice(2, 7)}`, name: 'spec', kind: 'spec', tone: 'preset', z: 0, blend: 'normal', visible: true, spec: s })
/** The lit dots of `l` as sorted "x,y" in card cells (through compileCard and the sampler). */
const dots = (l: StudioLayer) => { const f = frameWith(l).frames[0]; return layerDots(f, f.card.layers.find(x => x.id === l.id)!).filter(lit).map(d => `${(d.x / P - .5).toFixed(2)},${(d.y / P - .5).toFixed(2)}`).sort() }
const shift = (ds: string[], dc: number, dr: number) => ds.map(s => { const [x, y] = s.split(',').map(Number); return `${(x + dc).toFixed(2)},${(y + dr).toFixed(2)}` }).sort()
/** Frame px of the centre of card cell c, r. */
const cpx = (c: number, r: number) => [(c + .5) * P, (r + .5) * P] as const
const ids = (f: EditorFrame, l: StudioLayer) => specHandles(f, l).map(h => h.id).join()
const near = (a: number, b: number) => Math.abs(a - b) < 1e-9

export function editorHandleChecks(assert: Assert) {
  const f = frameWith().frames[0]

  // ── a ring's centre, apart from the layer
  const ring = sitesLayer({ params: { shape: 'ring', cx: 40, cy: 40, r: 16, spacing: 4.5, start: 0, sweep: TAU } })
  const arc = { ...ring, params: { ...ring.params, start: 1, sweep: 2 } }, disc = sitesLayer({ params: { shape: 'disc', cx: 40, cy: 40, r: 6 } })
  const c = siteHandles(f, ring).find(h => h.id === 'c')
  assert('#33 centre: a ring, an arc and a disc have a centre handle on their centre cell; a line has none',
    siteHandles(f, ring).map(h => h.id).join() === 'c,r,sweep' && siteHandles(f, arc).map(h => h.id).join() === 'c,r,sweep,start' && siteHandles(f, disc).map(h => h.id).join() === 'c,r'
      && !!c && near(c.x, 40.5 * P) && near(c.y, 40.5 * P) && !siteHandles(f, sitesLayer({ params: { shape: 'line' } })).some(h => h.id === 'c'))
  const moved = dragSiteHandle(f, arc, 'c', ...cpx(50.3, 30.6))
  assert('#33 centre: dragging it moves the centre to a whole cell; radius, start, sweep and the line end stay',
    moved.params.cx === 50 && moved.params.cy === 31 && moved.params.r === 16 && moved.params.start === 1 && moved.params.sweep === 2 && moved.params.x1 === arc.params.x1 && moved.params.y1 === arc.params.y1 && moved.size === arc.size && moved.src === arc.src, JSON.stringify(moved.params))
  assert('#33 centre: the moved arc draws the same dots, shifted by whole cells', dots(moved).join(' ') === shift(dots(arc), 10, -9).join(' ') && dots(arc).length > 0)
  const dm = dragSiteHandle(f, disc, 'c', ...cpx(20, 22))
  assert('#33 centre: a disc moves by its centre too and keeps its radius', dm.params.cx === 20 && dm.params.cy === 22 && dm.params.r === 6 && dots(dm).join(' ') === shift(dots(disc), -20, -18).join(' '))

  // ── generators: params on whole cells of the layer grid
  const gen = (name: GeneratorLayerSpec['name'], params: GeneratorLayerSpec['params'], o: Partial<GeneratorLayerSpec> = {}) => spec<GeneratorLayerSpec>({ kind: 'generator', name, params, ...o })
  const rect = gen('rect', [4, 5, 6, 3]), drag = (l: SpecLayer, id: string, x: number, y: number) => dragSpecHandle(f, l, id, x, y) as GenLayer
  const rh = specHandles(f, rect), se = rh.find(h => h.id === 'se')!, nw = rh.find(h => h.id === 'nw')!
  assert('#33 generator: a rect has four corner handles on the edges of its cells', ids(f, rect) === 'nw,ne,sw,se' && near(nw.x, 4 * P) && near(nw.y, 5 * P) && near(se.x, 10 * P) && near(se.y, 8 * P))
  const big = drag(rect, 'se', 12.4 * P, 10.6 * P), fromNw = drag(rect, 'nw', 1.8 * P, 2.2 * P), flat = drag(rect, 'nw', 30 * P, 30 * P)
  assert('#33 generator: a corner drag resizes in whole cells, the opposite corner stays, at least 1×1',
    big.spec.params.join() === '4,5,8,6' && fromNw.spec.params.join() === '2,2,8,6' && flat.spec.params.join() === '9,7,1,1', `${big.spec.params} / ${fromNw.spec.params} / ${flat.spec.params}`)
  assert('#33 generator: the resized rect draws its 8×6 cells', dots(big).join(' ') === Array.from({ length: 48 }, (_, i) => `${(4 + (i % 8)).toFixed(2)},${(5 + Math.floor(i / 8)).toFixed(2)}`).sort().join(' '), `${dots(big).length}`)
  // on a lattice with an origin: handles and drags in layer cells, the corners on the lattice
  const coarse = gen('box', [2, 2, 4, 3, 1], { lattice: 2, origin: [1, 1] }), cse = specHandles(f, coarse).find(h => h.id === 'se')!
  const cbig = drag(coarse, 'se', (1 + 9 * 2) * P, (1 + 7 * 2 + .6) * P)
  assert('#33 generator: on lattice 2 with an origin, the corner sits on the lattice and a drag lands on whole lattice cells', near(cse.x, (1 + 6 * 2) * P) && near(cse.y, (1 + 5 * 2) * P) && cbig.spec.params.join() === '2,2,7,5,1', `${cse.x} ${cse.y} ${cbig.spec.params}`)
  const hr = gen('hrule', [3, 4, 5, 2]), vr = gen('vrule', [3, 4, 5])
  const hrE = specHandles(f, hr)[0], hr2 = drag(hr, 'end', ...cpx(14.2, 9)), hr0 = drag(hr, 'end', ...cpx(-5, 4)), vr2 = drag(vr, 'end', ...cpx(0, 12.4))
  assert('#33 generator: a rule has an end handle on its last dot; it sets the length (≥ 1) and keeps the step and the row',
    ids(f, hr) === 'end' && near(hrE.x, 7.5 * P) && near(hrE.y, 4.5 * P) && hr2.spec.params.join() === '3,4,12,2' && hr0.spec.params[2] === 1 && vr2.spec.params.join() === '3,4,9', `${hr2.spec.params} ${hr0.spec.params} ${vr2.spec.params}`)
  const gd = gen('disc', [20, 20, 5]), gr = gen('ring', [30, 30, 10, { start: 0, sweep: Math.PI }])
  const grR = specHandles(f, gr).find(h => h.id === 'r')!, gdC = drag(gd, 'c', ...cpx(25, 26)), gdR = drag(gd, 'r', ...cpx(20, 28.4)), grC = drag(gr, 'c', ...cpx(31, 29))
  assert('#33 generator: a disc and a ring have centre and radius handles; the centre moves alone, the radius lands on whole cells (the ring\'s on the middle of its sweep)',
    ids(f, gd) === 'c,r' && ids(f, gr) === 'c,r' && near(grR.x, 40.5 * P) && near(grR.y, 30.5 * P) && gdC.spec.params.join() === '25,26,5' && gdR.spec.params.join() === '20,20,8'
      && grC.spec.params.slice(0, 3).join() === '31,29,10' && JSON.stringify(grC.spec.params[3]) === JSON.stringify({ start: 0, sweep: Math.PI }), `${grR.x} ${grR.y} ${gdR.spec.params}`)
  assert('#33 generator: the moved disc draws the same dots, shifted', dots(gdC).join(' ') === shift(dots(gd), 5, 6).join(' '))
  const ln = gen('line', [[[2, 2], [10, 2], [10, 9]], 1]), ln2 = drag(ln, 'p1', ...cpx(14.4, 4.6))
  assert('#33 generator: a line has a handle on each point; a drag moves that point alone, to a whole cell', ids(f, ln) === 'p0,p1,p2' && JSON.stringify(ln2.spec.params) === JSON.stringify([[[2, 2], [14, 5], [10, 9]], 1]), JSON.stringify(ln2.spec.params))
  const ic = gen('icon', ['star', 4, 4, 8]), cj = gen('cjk', ['日本', 4, 4, 8])
  assert('#33 generator: an icon and CJK text have a size corner; a drag sets the size in whole cells (≥ 1)',
    ids(f, ic) === 'se' && drag(ic, 'se', 16 * P, 14 * P).spec.params[3] === 12 && drag(ic, 'se', 0, 0).spec.params[3] === 1 && ids(f, cj) === 'se' && drag(cj, 'se', 40 * P, 14 * P).spec.params[3] === 10)
  assert('#33 generator: dot, sprite and bars have no handles (the layer drag moves them)', ids(f, gen('dot', [3, 3])) === '' && ids(f, gen('bars', [[1, 2], 0, 10, 5])) === '')
  assert('#33 generator: every dragged spec still validates', [big, fromNw, flat, cbig, hr2, hr0, vr2, gdC, gdR, grC, ln2].every(l => validateSpecLayer(l.spec).ok),
    [big, fromNw, flat, cbig, hr2, hr0, vr2, gdC, gdR, grC, ln2].map(l => validateSpecLayer(l.spec).errors.map(e => e.message).join()).filter(Boolean).join(' | '))

  // ── raster windows: a crop that re-cuts the asset
  const vals = Array.from({ length: 20 * 10 }, (_, i) => ((i * 37) % 11) / 10 + .05)
  const ras = (format: RasterLayerSpec['format'], extra: Partial<RasterLayerSpec> = {}) => spec<RasterLayerSpec>({ kind: 'raster', grid: { cols: 80, rows: 80 }, window: [10, 20, 29, 29], format, asset: encodeSamples(vals, format), ...extra })
  const r8 = ras('u8'), wb = windowBox(f, r8.spec), rd = (l: SpecLayer, id: string, x: number, y: number) => dragSpecHandle(f, l, id, x, y) as RasterLayer
  assert('#33 raster: a raster has four window corners on the window\'s box (its cells on the card)', ids(f, r8) === 'nw,ne,sw,se' && wb.join() === [10 * P, 20 * P, 30 * P, 30 * P].join())
  const crop = rd(r8, 'se', 20.3 * P, 25.6 * P), back = rd(r8, 'se', 40 * P, 35 * P), cropNw = rd(r8, 'nw', 14 * P, 22 * P)
  assert('#33 raster: a corner drag sets the window in whole cells (the opposite corner stays); the asset is re-cut to it',
    windowOf(crop.spec).join() === '10,20,19,25' && decodeSamples(crop.spec.asset, 'u8').length === 60 && windowOf(back.spec).join() === '10,20,39,34' && windowOf(cropNw.spec).join() === '14,22,29,29', `${windowOf(crop.spec)} ${windowOf(back.spec)} ${windowOf(cropNw.spec)}`)
  const inWin = (s: string, [c0, r0, c1, r1]: number[]) => { const [x, y] = s.split(',').map(Number); return x >= c0 && x <= c1 && y >= r0 && y <= r1 }
  const before = dots(r8), after = dots(crop)
  assert('#33 raster: the cropped raster draws exactly the dots it drew inside the new window', after.length > 0 && after.join(' ') === before.filter(s => inWin(s, [10, 20, 19, 25])).join(' '), `${after.length} of ${before.length}`)
  assert('#33 raster: a widened window draws the same dots (cells new to it read 0, as outside before)', dots(back).join(' ') === before.join(' '))
  const f32 = ras('f32'), f64 = ras('f64'), wide = (l: RasterLayer) => recutRaster(recutRaster(l.spec, [12, 21, 15, 24]), l.spec.window!)
  const keepIn = (s: RasterLayerSpec, w: number[]) => { const a = decodeSamples(s.asset, s.format), o = decodeSamples(f32.spec.asset, 'f32'); let ok = true; for (let r = w[1]; r <= w[3]; r++) for (let c = w[0]; c <= w[2]; c++) ok &&= a[(r - 20) * 20 + (c - 10)] === o[(r - 20) * 20 + (c - 10)]; return ok }
  assert('#33 raster: the re-cut keeps every sample it keeps bit for bit (f32 and f64)', keepIn(wide(f32), [12, 21, 15, 24]) && decodeSamples(wide(f64).asset, 'f64')[(21 - 20) * 20 + 2] === decodeSamples(f64.spec.asset, 'f64')[(21 - 20) * 20 + 2])
  const toned = ras('u8', { tones: { palette: ['active', 'faint'], asset: toBase64(Uint8Array.from(vals, (_, i) => (i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : 255))) } }), tc = rd(toned, 'nw', 12 * P, 20 * P)
  const tIdx = fromBase64(tc.spec.tones!.asset), oIdx = fromBase64(toned.spec.tones!.asset)
  assert('#33 raster: tone indices are re-cut with the samples', tIdx.length === 18 * 10 && tIdx[0] === oIdx[2] && tIdx[18 * 3 + 5] === oIdx[20 * 3 + 7])
  const full = spec<RasterLayerSpec>({ kind: 'raster', grid: { cols: 40, rows: 40 }, format: 'u8', asset: encodeSamples(new Array(1600).fill(1), 'u8') })
  const fb = windowBox(f, full.spec), fc = rd(full, 'se', 40 * P, 40 * P)
  assert('#33 raster: a raster on a coarser grid (40×40 over 80×80) shows its whole window over the card; a corner maps to its own cells', fb.join() === [0, 0, 80 * P, 80 * P].join() && windowOf(fc.spec).join() === '0,0,19,19', `${fb} ${windowOf(fc.spec)}`)
  assert('#33 raster: a drag that stays inside the same cells changes nothing; every cropped raster still validates', rd(r8, 'se', 29.6 * P, 29.7 * P) === r8 && [crop, back, cropNw, tc, fc].every(l => validateSpecLayer(l.spec).ok),
    [crop, back, cropNw, tc, fc].map(l => validateSpecLayer(l.spec).errors.map(e => e.message).join()).filter(Boolean).join(' | '))

  // ── one undo step per drag (the canvas runs begin / live per move / end)
  const d0 = frameWith(rect), fid = d0.frames[0].id, s = useEditor.getState()
  useEditor.setState({ h: historyOf(d0) })
  s.begin()
  for (const x of [11, 12, 13, 14]) useEditor.getState().live(d => editLayer(d, { frame: fid, layer: rect.id }, () => dragSpecHandle(d0.frames[0], rect, 'se', x * P, 9 * P)))
  useEditor.getState().end()
  const h = useEditor.getState().h, after1 = h.present.frames[0].card.layers.find(l => l.id === rect.id) as GenLayer
  assert('#33 undo: a handle drag of many moves is one undo step', h.past.length === 1 && after1.spec.params.join() === '4,5,10,4', `${h.past.length} ${after1.spec.params}`)
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/handles.ts')) {
  let failed = 0
  editorHandleChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor handle check(s) failed`); process.exit(1) }
  console.log('\nAll editor handle checks passed')
  process.exit(0)
}
