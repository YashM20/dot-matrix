/**
 * The wallpaper maker's preview (#133, #680): the same dots as the download, drawn smaller, on two canvases. The back
 * one is the wallpaper (its surface, the dot grid's pattern when on), the front one only the card's box. Drag moves
 * the card, a pinch scales it, the arrow keys nudge it (Shift: ten steps).
 *
 * Smooth on a phone: while a pointer moves, only the front canvas's CSS transform changes (the compositor moves the
 * bitmap). No re-sample and no React render until release, which commits once (`onPlace`) and the parent re-samples
 * at the new pitch and offset. The drag preview places the card with `placeAxis`, as the committed plan does.
 */
import { useLayoutEffect, useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { renderCanvas } from '../../engine/renderer/canvasRenderer'
import type { ClipSource } from '../../export/record'
import { boardTime } from '../xray/actions'
import { placeAxis, type WallPlan } from './wall'

/** A committed move: the offset from the centred place, and a new pitch after a pinch. */
export interface PlaceMove { dx: number; dy: number; pitch?: number }
interface Props {
  src: ClipSource; plan: WallPlan; label: string
  animated: boolean; reduce: boolean; fps: number
  /** Offsets snap to whole pitches (DOT GRID on). */
  snap: boolean
  /** The pitches a pinch may land on. */
  range: { min: number; max: number }
  busy: boolean
  onPlace: (m: PlaceMove) => void
}
type Gesture = { pts: Map<number, { x: number; y: number }>; x0: number; y0: number; d0: number; dx: number; dy: number; scale: number; pinch: boolean }

const spread = (pts: Gesture['pts']) => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y) }

export function Preview({ src, plan, label, animated, reduce, fps, snap, range, busy, onPlace }: Props) {
  const stage = useRef<HTMLDivElement>(null), back = useRef<HTMLCanvasElement>(null), front = useRef<HTMLCanvasElement>(null)
  const fit = useRef(1), gesture = useRef<Gesture | null>(null)

  // the paint: before the browser shows the new plan, so a released card never flashes back to where it was
  useLayoutEffect(() => {
    const st = stage.current, b = back.current, f = front.current, bx = b?.getContext('2d'), fx = f?.getContext('2d')
    if (!st || !b || !f || !bx || !fx) return
    const box = st.parentElement!
    const paint = () => {
      const r = box.getBoundingClientRect(), k = Math.min(r.width / src.width, r.height / src.height), dpr = Math.min(2, devicePixelRatio || 1), s = k * dpr
      fit.current = k
      st.style.width = `${src.width * k}px`; st.style.height = `${src.height * k}px`
      const w = Math.max(1, Math.round(src.width * s)), h = Math.max(1, Math.round(src.height * s))
      if (b.width !== w) b.width = w
      if (b.height !== h) b.height = h
      bx.setTransform(1, 0, 0, 1, 0, 0); bx.fillStyle = src.background; bx.fillRect(0, 0, w, h)
      bx.setTransform(s, 0, 0, s, 0, 0); src.underlay?.(bx)
      // the card's box with a margin of two cells (a big dot or a joined square can reach past it), on device px
      const m = plan.pitch * 2, x0 = Math.round((plan.x - m) * s), y0 = Math.round((plan.y - m) * s)
      const fw = Math.max(1, Math.round((plan.cols * plan.pitch + 2 * m) * s)), fh = Math.max(1, Math.round((plan.rows * plan.pitch + 2 * m) * s))
      if (f.width !== fw) f.width = fw
      if (f.height !== fh) f.height = fh
      f.style.left = `${x0 / dpr}px`; f.style.top = `${y0 / dpr}px`; f.style.width = `${fw / dpr}px`; f.style.height = `${fh / dpr}px`
      fx.setTransform(1, 0, 0, 1, 0, 0); fx.clearRect(0, 0, fw, fh)
      fx.setTransform(s, 0, 0, s, -x0, -y0); renderCanvas(fx, src.frame(animated ? boardTime() : 0))
      if (!gesture.current) f.style.transform = ''
      // the label row's device px band on the card canvas (rows 0 to 6), for the probe's LABEL read
      f.dataset.labelRow = `${Math.round(m * s)},${Math.round((m + 7 * plan.pitch) * s)}`
      b.dataset.ready = f.dataset.ready = '1'
    }
    const ro = new ResizeObserver(paint)
    ro.observe(box)
    paint()
    if (!animated || reduce) return () => ro.disconnect()
    let raf = 0, last = 0
    const step = 1000 / Math.min(fps, 20)
    const tick = (now: number) => { raf = requestAnimationFrame(tick); if (now - last >= step) { last = now; paint() } }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); ro.disconnect() }
  }, [src, plan, animated, reduce, fps])

  const offset = () => ({ dx: plan.x - plan.cx, dy: plan.y - plan.cy })
  /** Where the card lands for a move of (mx, my) output px from its committed place, as the plan would put it. */
  const landed = (mx: number, my: number) => {
    const o = offset(), cw = plan.cols * plan.pitch, ch = plan.rows * plan.pitch
    return { x: placeAxis(plan.cx, o.dx + mx, plan.width - cw, plan.pitch, snap), y: placeAxis(plan.cy, o.dy + my, plan.height - ch, plan.pitch, snap) }
  }
  const pinchScale = (s: number) => Math.min(range.max, Math.max(range.min, plan.pitch * s)) / plan.pitch

  function down(e: PointerEvent<HTMLDivElement>) {
    if (busy || (e.pointerType === 'mouse' && e.button !== 0)) return
    e.currentTarget.setPointerCapture(e.pointerId)
    const was = gesture.current, pts = was?.pts ?? new Map<number, { x: number; y: number }>()
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    // a second finger turns the drag into a pinch, measured from here
    const pinch = pts.size >= 2
    gesture.current = { pts, x0: was?.x0 ?? e.clientX, y0: was?.y0 ?? e.clientY, d0: pinch ? spread(pts) || 1 : 0, dx: 0, dy: 0, scale: 1, pinch: !!was?.pinch || pinch }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current, f = front.current
    if (!g || !f || !g.pts.has(e.pointerId)) return
    g.pts.set(e.pointerId, { x: e.clientX, y: e.clientY })
    if (g.pinch) {
      if (g.pts.size < 2) return
      g.scale = pinchScale(spread(g.pts) / g.d0)
      f.style.transform = `scale(${g.scale})`
      return
    }
    const at = landed((e.clientX - g.x0) / fit.current, (e.clientY - g.y0) / fit.current)
    g.dx = at.x - plan.x; g.dy = at.y - plan.y
    f.style.transform = `translate(${g.dx * fit.current}px, ${g.dy * fit.current}px)`
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const g = gesture.current
    if (!g || !g.pts.delete(e.pointerId) || g.pts.size) return
    gesture.current = null
    const o = offset()
    if (g.pinch && g.scale !== 1) onPlace({ ...o, pitch: Math.round(plan.pitch * g.scale) })
    else if (!g.pinch && (g.dx || g.dy)) onPlace({ dx: o.dx + g.dx, dy: o.dy + g.dy })
    else if (front.current) front.current.style.transform = ''
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    const dir = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key]
    if (!dir || busy) return
    e.preventDefault()
    const n = (e.shiftKey ? 10 : 1) * (snap ? plan.pitch : 1), at = landed(dir[0] * n, dir[1] * n)
    if (at.x !== plan.x || at.y !== plan.y) onPlace({ dx: at.x - plan.cx, dy: at.y - plan.cy })
  }

  return <div className="wall-stage" ref={stage} tabIndex={0} role="group" aria-label={`${label}. Drag the card or use the arrow keys to move it; pinch to resize.`}
    onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onKeyDown={key}>
    <canvas ref={back} role="img" aria-label={label} />
    <canvas ref={front} className="wall-card" aria-hidden="true" />
  </div>
}
