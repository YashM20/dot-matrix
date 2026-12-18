/**
 * The timeline strip under the canvas (E4, #18, desktop): the selected frame's timeline as lanes, one for its motion
 * (enter / change / exit), one per data key the change moves and one per binding a source drives, each drawn as a row
 * of dots, with the change pair's states marked and a playhead to scrub. It shows while ANIMATE is open, the one place
 * a frame previews the timeline (EDITOR-PLAN §5), and sets the same t as ANIMATE's scrub, so the frame draws that
 * moment. A phone keeps the scrub slider in the ANIMATE sheet and has no strip. The model is in `timeline.ts`.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { renderCanvas } from '../../engine/renderer/canvasRenderer'
import { sampleLayers } from '../../engine/sampler/gridSampler'
import type { Field, Layer } from '../../engine/types'
import { useThemeTokens } from '../../site/theme/useTheme'
import { tileStyle } from '../../widgets/types'
import { isParamKey } from '../studio/params'
import { compiledOf } from './render'
import { getEditor, useEditor } from './store'
import { fracAt, laneValue, lanesOf, stateMarks, stepTime, timeAt, trackAt, type Lane } from './timeline'
import { useTarget } from './target'
import './timeline.css'

const PITCH = 3, ROWS = 5
const up = (x: string) => (x === '*' ? 'ANY' : x.toUpperCase())

/** A lane's dots: `cols` cells over the lane's width, the cell centres at the times the strip maps them to. */
function laneLayers(lane: Lane, length: number, cols: number): Layer[] {
  const tOf = (u: number) => ((u * (cols - 1) + .5) / cols) * length
  const base: Layer = { field: (_u, v) => (v > .99 ? .4 : .18), tone: 'faint' }
  if (lane.kind === 'motion') {
    const on = (change: boolean): Field => u => { const s = trackAt(lane.spans, tOf(u)); return s && (s.track === 'change') === change ? 1 : 0 }
    return [base, { field: on(false), tone: 'mid' }, { field: on(true), tone: 'value' }]
  }
  const curve: Field = (u, v) => { const y = laneValue(lane, tOf(u)); return y !== undefined && Math.abs(v - (1 - y)) <= .5 / (ROWS - 1) ? 1 : 0 }
  return [base, { field: curve, tone: lane.kind === 'binding' && lane.live ? 'mid' : 'value' }]
}

function LaneDots({ lane, length, width }: { lane: Lane; length: number; width: number }) {
  const ref = useRef<HTMLCanvasElement>(null), theme = useThemeTokens()
  const cols = Math.max(8, Math.floor(width / PITCH)), pitch = width / cols
  useEffect(() => {
    const c = ref.current, ctx = c?.getContext('2d')
    if (!c || !ctx || !(width > 0)) return
    const k = Math.min(2, window.devicePixelRatio || 1)
    c.width = Math.round(width * k); c.height = Math.round(ROWS * pitch * k)
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.clearRect(0, 0, width, ROWS * pitch)
    renderCanvas(ctx, sampleLayers(laneLayers(lane, length, cols), { cols, rows: ROWS, pitch }, { ...tileStyle, quantizeSteps: 4 }, theme))
  }, [lane, length, cols, pitch, width, theme])
  return <canvas ref={ref} className="ed-strip-dots" style={{ width, height: ROWS * pitch }} aria-hidden="true" />
}

/** The strip's height reaches the stage (`--ed-strip-h`), so the status note sits above it. */
function useStageInset(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const el = ref.current, stage = el?.parentElement
    if (!el || !stage) return
    const ro = new ResizeObserver(() => stage.style.setProperty('--ed-strip-h', `${el.offsetHeight}px`))
    ro.observe(el)
    return () => { ro.disconnect(); stage.style.removeProperty('--ed-strip-h') }
  }, [ref])
}

export function TimelineStrip() {
  const right = useEditor(s => s.right), proto = useEditor(s => s.proto)
  const { f } = useTarget()
  if (!f || right !== 'animate' || proto) return null
  return <Strip key={f.id} />
}

function Strip() {
  const { f } = useTarget(), play = useEditor(s => s.play), { setPlay } = getEditor()
  const root = useRef<HTMLDivElement>(null), tracks = useRef<HTMLDivElement>(null), ruler = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)
  useStageInset(root)
  // the lane width, for the dots and the time mapping
  useEffect(() => {
    const el = ruler.current
    if (!el) return
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  const c = f!.card, L = c.timeline.length
  const lanes = useMemo(() => {
    const keys = [...new Set([...Object.keys(c.data), ...c.bindings.map(b => b.key), ...compiledOf(c).keys])].filter(k => !isParamKey(k))
    return lanesOf(c, keys)
  }, [c])
  // the playhead follows the loop's t every frame (the store hears it a few times a second while playing)
  useEffect(() => {
    let raf = 0, last = -1
    const step = () => {
      raf = requestAnimationFrame(step)
      const t = getEditor().play.t
      if (t !== last && tracks.current) { last = t; tracks.current.style.setProperty('--p', String(fracAt(t, L))) }
    }
    raf = requestAnimationFrame(step)
    return () => cancelAnimationFrame(raf)
  }, [L])
  const scrubTo = (clientX: number) => {
    const r = ruler.current?.getBoundingClientRect()
    if (r) setPlay({ playing: false, t: timeAt(clientX - r.left, r.width, L) })
  }
  const down = (e: PointerEvent<HTMLDivElement>) => {
    const r = ruler.current?.getBoundingClientRect()
    if (e.button !== 0 || !r || e.clientX < r.left) return // the lane names don't scrub
    e.currentTarget.setPointerCapture?.(e.pointerId)
    scrubTo(e.clientX)
  }
  const move = (e: PointerEvent<HTMLDivElement>) => { if (e.currentTarget.hasPointerCapture?.(e.pointerId)) scrubTo(e.clientX) }
  const key = (e: KeyboardEvent) => {
    const t = stepTime(e.key, Math.min(play.t, L), L, e.shiftKey)
    if (t === undefined) return
    e.preventDefault()
    setPlay({ playing: false, t })
  }
  const t = Math.min(play.t, L), secs = Array.from({ length: Math.floor(L) + 1 }, (_, i) => i)
  return <div ref={root} className="ed-strip" role="region" aria-label={`Timeline of ${c.name}`}>
    <div className="ed-strip-head">
      <button type="button" className="ed-play" aria-label={play.playing ? 'Pause timeline' : 'Play timeline'} onClick={() => setPlay({ playing: !play.playing })}>{play.playing ? 'PAUSE' : 'PLAY'}</button>
      <output className="ed-t">t {t.toFixed(2)} s</output>
      <span className="ed-strip-len">of {L} s</span>
    </div>
    <div ref={tracks} className="ed-strip-tracks" style={{ ['--p' as string]: fracAt(t, L) }} onPointerDown={down} onPointerMove={move}>
      <div className="ed-strip-row ed-strip-row--ruler">
        <span className="ed-strip-name">TIME</span>
        <div ref={ruler} className="ed-strip-lane ed-strip-ruler" role="slider" tabIndex={0} aria-label="Timeline time t (seconds)" aria-valuemin={0} aria-valuemax={L} aria-valuenow={t} aria-valuetext={`${t.toFixed(2)} seconds`} onKeyDown={key}>
          {secs.map(s => <small key={s} className="ed-strip-tick" style={{ left: `${fracAt(s, L) * 100}%` }}>{s}</small>)}
          {stateMarks(c).map(m => <b key={m.name} className="ed-strip-mark" style={{ left: `${fracAt(m.t, L) * 100}%` }}>{up(m.name)}</b>)}
        </div>
      </div>
      {lanes.map(lane => <div key={lane.id} className="ed-strip-row" role="group" aria-label={`${lane.label}${lane.kind === 'motion' ? '' : `, ${lane.sub}`}`}>
        <span className="ed-strip-name" title={lane.kind === 'motion' ? undefined : lane.sub}>{lane.label}{lane.kind !== 'motion' && <small>{lane.sub}</small>}</span>
        <div className="ed-strip-lane">{width > 0 && <LaneDots lane={lane} length={L} width={width} />}</div>
      </div>)}
    </div>
  </div>
}
