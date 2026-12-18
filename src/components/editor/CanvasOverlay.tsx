/**
 * The editor canvas's overlay in screen space (split from Canvas.tsx): frame labels, hover and selection outlines, resize,
 * bounds and sites handles, typing in place, the marquee, smart guides and gaps, the frame being drawn, the quick bar,
 * the long-press menu and the brush ring.
 *
 * Every mark sits in world space through CSS (`camX` / `camY` / `camLen`, view.ts): the viewport holds the camera, so a
 * pan or zoom moves the marks with the frames and renders nothing (#745). Only the quick bar, placed in px to stay in
 * the viewport, reads the committed camera; it hides while a gesture moves the view.
 */
import { useSyncExternalStore, type CSSProperties } from 'react'
import type { StudioLayer } from '../studio/doc'
import { frameById, frameSize, layerOf, pitchOf, topDown, type DrawnAt, type EditorDoc, type EditorFrame, type Sel } from './doc'
import type { Handle } from './input'
import { canResize, framesBox, selCount, selFrames, selLayers, type Box, type Gap, type Guide } from './select'
import { hasBounds, layerBox, siteHandles } from './direct'
import { isRaster, specHandleLabel, specHandles, windowBox } from './specHandles'
import { InText, LongPressMenu, QuickBar } from './OnCanvas'
import { getEditor, useEditor, type EditorStore } from './store'
import { camBox, camLen, camX, camY } from './view'
import type { Hover } from './gestures'
import { boundLayer, drawnAt, drawnData, drawnOf, subscribeDrawn } from './drawn'

const CORNERS: Handle[] = ['nw', 'ne', 'sw', 'se']
/** The frame the overlay follows as it draws (a bound layer selected or hovered) and where it drew. */
interface Follow { id?: string; at?: DrawnAt }
/** Where frame `f` drew, for its layer boxes: the followed draw (state, so memoised renders see it), else the last noted. */
const atFor = (follow: Follow, f: EditorFrame) => (follow.id === f.id ? follow.at : drawnAt(f))
const SITE_LABEL: Record<string, string> = { c: 'Centre', r: 'Radius', sweep: 'Arc sweep', start: 'Arc start', a: 'Line start' }
/** A frame on screen, or a box inside it (frame px). */
const box = (f: EditorFrame, b?: [number, number, number, number]): CSSProperties => {
  const { w, h } = frameSize(f), [x0, y0, x1, y1] = b ?? [0, 0, w, h]
  return camBox([f.x + x0, f.y + y0, f.x + x1, f.y + y1])
}
/** A point handle at frame px (`x`, `y`). */
const at = (f: EditorFrame, x: number, y: number): CSSProperties => ({ left: camX(f.x + x), top: camY(f.y + y) })
const handles = (group: boolean, id?: string) => CORNERS.map(hd => <i key={hd} className={`ed-handle ${hd}`} data-handle={hd} data-frame-id={id} data-group={group ? '1' : undefined} />)

/** What the selection shows: its frame and layer, the frames picked, the group box, and for one layer its box and bar. */
function selectionOf(doc: EditorDoc, sel: Sel, tool: EditorStore['tool'], typing: EditorStore['typing'], follow: Follow) {
  const selFrame = frameById(doc, sel.frame), selLayer = layerOf(doc, sel)
  const selFr = selFrames(sel), selSet = new Set(selFr) // the overlay re-renders per pointer move
  const picked = selFr.map(id => frameById(doc, id)).filter((f): f is EditorFrame => !!f && !f.hidden), many = picked.length > 1
  const groupBox = many ? framesBox(doc, picked.map(f => f.id)) : undefined
  const resizable = !many && !!selFrame && !selLayer && !selFrame.card.reference && !selFrame.locked
  const pickedLayers = selFrame && sel.layer ? selLayers(sel).map(id => selFrame.card.layers.find(l => l.id === id)).filter((l): l is StudioLayer => !!l) : []
  // E3: one layer selected → its box, its own handles (sites, spec bounds) and the quick bar
  const one = selFrame && !selFrame.hidden && selLayer && selCount(sel) === 1 ? selLayer : undefined
  const free = !!one && !!selFrame && !selFrame.locked && !selFrame.locks?.includes(one.id)
  const direct = free && !selFrame.card.reference && tool === 'move' && !typing
  const oneBox = one && selFrame ? layerBox(selFrame, one, atFor(follow, selFrame)) ?? [0, 0, frameSize(selFrame).w, frameSize(selFrame).h] : undefined
  const showBar = !!oneBox && free && (tool === 'move' || (tool === 'draw' && one.kind === 'paint'))
  return { selFrame, selLayer, selSet, picked, many, groupBox, resizable, pickedLayers, one, direct, oneBox, showBar, follow }
}

/** The brush ring's cell in world px (CSS scales it by the zoom): the painted layer's lattice on the frame under the pointer (or the selected one). */
function brushCellOf(doc: EditorDoc, hover: Hover, selFrame: EditorFrame | undefined, selLayer: StudioLayer | undefined) {
  const f = hover.frame ? frameById(doc, hover.frame) : selFrame, l = selLayer?.kind === 'paint' ? selLayer : f && topDown(f.card).find(x => x.kind === 'paint')
  return f ? pitchOf(f.card) * (l && 'lattice' in l ? l.lattice : 1) : 4
}

function FrameLabels({ frames, sel, selSet }: { frames: EditorFrame[]; sel: Sel; selSet: Set<string> }) {
  return frames.filter(f => !f.hidden).map(f => {
    const on = selSet.has(f.id) || sel.frame === f.id
    return <button key={f.id} type="button" tabIndex={-1} data-frame-label={f.id} className={`ed-flabel${on ? ' on' : ''}${f.locked ? ' locked' : ''}`} style={{ left: camX(f.x), top: camY(f.y, -22), maxWidth: camLen(frameSize(f).w, 48) }}
      onClick={e => { if (e.detail === 0) getEditor().select({ frame: f.id }) /* keyboard / script: pointer clicks select on press and release */ }}><span className="ed-name" dir="auto">{f.card.name}</span><small>{f.card.grid.cols}×{f.card.grid.rows}</small>{f.locked && <i className="ed-flock">LOCKED</i>}</button>
  })
}

/** Smart guides and the gaps they keep, while a drag snaps. */
function SnapGuides({ snaps }: { snaps: { guides: Guide[]; gaps: Gap[] } }) {
  return <>
    {snaps.guides.map((g, i) => <div key={`g${i}`} className={`ed-guide ed-guide--${g.axis}`} style={g.axis === 'x' ? { left: camX(g.at), top: camY(g.from), height: camLen(g.to - g.from) } : { top: camY(g.at), left: camX(g.from), width: camLen(g.to - g.from) }} />)}
    {snaps.gaps.map((g, i) => <div key={`p${i}`} className={`ed-gap ed-gap--${g.axis}`} style={g.axis === 'x' ? { left: camX(g.a), top: camY(g.at), width: camLen(g.b - g.a) } : { top: camY(g.a), left: camX(g.at), height: camLen(g.b - g.a) }}><small>{Math.round(g.b - g.a)}</small></div>)}
  </>
}

type Selection = ReturnType<typeof selectionOf>

/** The outline under the pointer: a frame, or a layer of it (not over a frame already selected as a whole). */
function HoverOutline({ doc, hover, selSet, follow }: { doc: EditorDoc; hover: Hover | undefined; selSet: Set<string>; follow: Follow }) {
  const f = hover?.frame ? frameById(doc, hover.frame) : undefined, l = f && hover?.layer ? f.card.layers.find(x => x.id === hover.layer) : undefined
  if (!f || (selSet.has(f.id) && !l)) return null
  return <div className="ed-hover" style={box(f, l && layerBox(f, l, atFor(follow, f)))} />
}

/** The selected frame (with its resize handles), the frames picked, and the group box around many. */
function FrameMarks({ s }: { s: Selection }) {
  const { selFrame, selLayer, many, picked, groupBox, resizable } = s
  return <>
    {selFrame && !selFrame.hidden && !many && <div className={`ed-sel${selLayer ? ' ed-sel--parent' : ''}`} style={box(selFrame)}>
      {resizable && handles(false, selFrame.id)}
    </div>}
    {many && picked.map(f => <div key={f.id} className="ed-sel ed-sel--pick" style={box(f)} />)}
    {groupBox && <div className="ed-sel ed-sel--group" style={camBox(groupBox)}>{canResize(picked) && handles(true)}</div>}
  </>
}

/** The selected layers' boxes, a spec field's bounds corners, a sites layer's handles (E3), a generator's or raster window's handles (#33). */
function LayerMarks({ s }: { s: Selection }) {
  const { selFrame, pickedLayers, one, direct, follow } = s
  if (!selFrame) return null
  const whole: [number, number, number, number] = [0, 0, frameSize(selFrame).w, frameSize(selFrame).h]
  return <>
    {pickedLayers.map(l => <div key={l.id} className={`ed-sel ed-sel--layer${hasBounds(l) ? ' ed-sel--bounds' : ''}`} data-layer-box={l.id} style={box(selFrame, layerBox(selFrame, l, atFor(follow, selFrame)) ?? whole)}>
      {direct && hasBounds(l) && CORNERS.map(hd => <i key={hd} className={`ed-handle ${hd}`} data-bounds={hd} aria-label={`Bounds corner ${hd}`} />)}
    </div>)}
    {/* a bound layer moves with its binding: handles on its saved values would edit what the canvas doesn't show */}
    {direct && one?.kind === 'sites' && !boundLayer(selFrame.card, one.id) && siteHandles(selFrame, one).map(hd => <i key={hd.id} className={`ed-handle ed-handle--site is-${hd.id}`} data-site={hd.id} aria-label={SITE_LABEL[hd.id] ?? 'Line end'}
      style={at(selFrame, hd.x, hd.y)} />)}
    {direct && isRaster(one) && <div className="ed-sel ed-sel--bounds" data-window-box={one.id} style={box(selFrame, windowBox(selFrame, one.spec))} />}
    {direct && one?.kind === 'spec' && specHandles(selFrame, one).map(hd => <i key={hd.id} className={`ed-handle ed-handle--site ed-handle--spec is-${hd.id}`} data-spec={hd.id} aria-label={specHandleLabel(hd.id)}
      style={at(selFrame, hd.x, hd.y)} />)}
  </>
}

/** The draw tool's brush ring at the pointer (not while the eyedropper picks). */
function BrushRing({ doc, hover, s }: { doc: EditorDoc; hover: Hover | undefined; s: Selection }) {
  const tool = useEditor(x => x.tool), picking = useEditor(x => x.picking), brush = useEditor(x => x.brush)
  if (tool !== 'draw' || picking || !hover) return null
  const d = camLen((brush.size * 2 - 1) * brushCellOf(doc, hover, s.selFrame, s.selLayer), 6)
  return <div className={`ed-brush${brush.erase ? ' erase' : ''}`} style={{ left: hover.sx, top: hover.sy, width: d, height: d }} />
}

/** On the selection: the quick bar over one layer (E3) and the long-press menu (E6), which hides the bar while open. */
function SelectionTools({ s, phone, landscape }: { s: Selection; phone: boolean; landscape: boolean }) {
  // the committed camera: the bar is placed in px; mid-gesture it hides (editor.css `[data-moving]`) and comes back placed
  const vpSize = useEditor(x => x.vp), menu = useEditor(x => x.menu), cam = useEditor(x => x.cam), { selFrame, one, oneBox, showBar } = s
  if (menu) return <LongPressMenu at={menu} vp={vpSize} f={showBar ? selFrame : undefined} l={showBar ? one : undefined} phone={phone} />
  if (!showBar || !one || !selFrame || !oneBox) return null
  const [x0, y0, x1, y1] = [selFrame.x + oneBox[0], selFrame.y + oneBox[1], selFrame.x + oneBox[2], selFrame.y + oneBox[3]]
  return <QuickBar key={one.id} f={selFrame} l={one} phone={phone} landscape={landscape} vp={vpSize} box={[x0 * cam.z + cam.x, y0 * cam.z + cam.y, x1 * cam.z + cam.x, y1 * cam.z + cam.y]} />
}

const noop = () => () => {}
const none = () => undefined
/**
 * A bound layer (E4) moves as its frame draws. While one is selected or under the pointer, the overlay takes that
 * frame's last draw as state (`drawn.ts`): it renders again each time the frame draws (a scrub, a live LFO), and the
 * draw is an input of the boxes, so the compiler's memoised boxes recompute with it. Otherwise it subscribes to nothing.
 */
function useFollowDrawn(doc: EditorDoc, sel: Sel, hover: Hover | undefined): Follow {
  const sf = frameById(doc, sel.frame), hf = hover?.frame && hover.layer ? frameById(doc, hover.frame) : undefined
  const f = sf && sel.layer && selLayers(sel).some(id => boundLayer(sf.card, id)) ? sf : hf && boundLayer(hf.card, hover!.layer) ? hf : undefined
  const id = f?.id
  const o = useSyncExternalStore(id ? subscribeDrawn : noop, id ? () => drawnOf(id) : none)
  return { id, at: f && o ? drawnData(f.card, o) : undefined }
}

export function CanvasOverlay({ phone, landscape, hover, draft, marq, snaps }: { phone: boolean; landscape: boolean; hover: Hover | undefined
  draft: [number, number, number, number] | undefined; marq: Box | undefined; snaps: { guides: Guide[]; gaps: Gap[] } | undefined }) {
  const doc = useEditor(x => x.h.present), tool = useEditor(x => x.tool), sel = useEditor(x => x.sel)
  const typing = useEditor(x => x.typing)
  const follow = useFollowDrawn(doc, sel, hover)
  const s = selectionOf(doc, sel, tool, typing, follow)
  const typingFrame = typing ? frameById(doc, typing.frame) : undefined, typingLayer = typingFrame?.card.layers.find(l => l.id === typing?.layer)
  return (
    <div className="ed-overlay">
      <FrameLabels frames={doc.frames} sel={sel} selSet={s.selSet} />
      <HoverOutline doc={doc} hover={hover} selSet={s.selSet} follow={follow} />
      <FrameMarks s={s} />
      <LayerMarks s={s} />
      <InText f={typingFrame} l={typingLayer} />
      {marq && <div className="ed-marquee" style={camBox(marq)} />}
      {snaps && <SnapGuides snaps={snaps} />}
      {draft && <div className="ed-sel ed-sel--draft" style={camBox([draft[0], draft[1], draft[0] + draft[2], draft[1] + draft[3]])}><small>{Math.round(draft[2] / 2.25)}×{Math.round(draft[3] / 2.25)}</small></div>}
      <SelectionTools s={s} phone={phone} landscape={landscape} />
      <BrushRing doc={doc} hover={hover} s={s} />
    </div>
  )
}
