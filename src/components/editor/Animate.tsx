/**
 * The inspector's ANIMATE tab: the selected frame's timeline (play, scrub, length) and its enter / change / exit
 * tracks, its states (named data presets), its MACHINE (E4, #18: the edges between states, each with a trigger, a
 * mask, an ease and a length; the old Studio machine panel) and PROTOTYPE, which runs every frame's machine on the
 * canvas (`proto.ts`), and BINDINGS (`BindingsPanel.tsx`: sources that drive data keys and layer parameters). The model is
 * React-free in `machine.ts` and `bindings.ts`.
 */
import type { KeyboardEvent, PointerEvent } from 'react'
import { ease, masks, type EaseName, type MaskName } from '../../engine/motion'
import type { MachineEdge, Motion } from '../studio/doc'
import { trackSpans, type Track as TrackName } from '../studio/playback'
import { addEdge, MACHINE_LIMITS, removeEdge, renameState, runOf, setEdge, startAt, TRIGGERS, type Trigger } from './machine'
import type { EditorFrame } from './doc'
import { protoFire, protoTake, startProto, stopProto } from './proto'
import { compiledOf } from './render'
import { Bindings } from './BindingsPanel'
import { driverOf } from './bindings'
import { isParamKey } from '../studio/params'
import { getEditor, useEditor } from './store'
import { useTarget } from './target'
import { MiniDots, Num, Pick, Section, useCurve, useMask } from './ui'

const MASKS = Object.keys(masks) as MaskName[], EASES = Object.keys(ease) as EaseName[], LENGTHS = [1.5, 2, 3, 4, 6, 8, 12]
const ANY = '*'
const up = (x: string) => (x === ANY ? 'ANY' : x.toUpperCase())

function Track({ f, track, motion, t0, t1 }: { f: EditorFrame; track: TrackName; motion: Motion; t0: number; t1: number }) {
  const { card } = useTarget(), L = f.card.timeline.length
  const set = (p: Partial<Motion>, tag?: string) => card(c => ({ ...c, transitions: { ...c.transitions, [track]: { ...c.transitions[track], ...p } } }), tag)
  const curve = useCurve(motion.ease), mask = useMask(motion.mask)
  return <div className="ed-track" role="group" aria-label={`${track} track`}>
    <div className="ed-track-head"><b>{track.toUpperCase()}</b><div className="ed-lane" aria-hidden="true"><i style={{ left: `${(t0 / L) * 100}%`, width: `${Math.max(1, ((t1 - t0) / L) * 100)}%` }} /></div></div>
    <div className="ed-grid2">
      <Pick label="MASK" value={motion.mask} options={MASKS} onChange={m => set({ mask: m })} />
      <Pick label="EASE" value={motion.ease} options={EASES} onChange={e => set({ ease: e })} />
      <Num label="MS" value={motion.ms} min={0} max={5000} step={10} onChange={ms => set({ ms }, `ms:${track}`)} />
      {track === 'change' ? <Num label="AT S" value={f.card.timeline.changeAt} min={0} max={L} step={.05} onChange={changeAt => card(c => ({ ...c, timeline: { ...c.timeline, changeAt } }), 'changeAt')} /> : <span />}
    </div>
    <div className="ed-track-viz"><MiniDots layers={mask} label={`${motion.mask} mask order`} /><MiniDots layers={curve} label={`${motion.ease} ease curve`} /></div>
  </div>
}

export function Animate() {
  const { f, card } = useTarget(), play = useEditor(s => s.play), preview = useEditor(s => s.preview), proto = useEditor(s => s.proto), { setPlay, setPreview } = getEditor()
  if (!f) return <>
    <p className="ed-hint">Select a frame to animate it: enter, change and exit tracks with the engine's masks and eases, the states it moves between and the edges that move it.</p>
    <Prototype />
  </>
  const c = f.card, L = c.timeline.length, cur = preview[f.id] ?? c.states[0]?.name
  const si = Math.max(0, c.states.findIndex(s => s.name === cur)), state = c.states[si]
  const keys = [...new Set([...Object.keys(c.data), ...c.bindings.map(b => b.key), ...compiledOf(c).keys])].filter(k => !isParamKey(k))
  return <>
    <Prototype f={f} />
    {!proto && <Section title="TIMELINE" aside={`${f.card.name}`}>
      <div className="ed-transport">
        <button type="button" className="ed-play" aria-label={play.playing ? 'Pause timeline' : 'Play timeline'} onClick={() => setPlay({ playing: !play.playing })}>{play.playing ? 'PAUSE' : 'PLAY'}</button>
        <input type="range" min={0} max={L} step={.01} value={Math.min(play.t, L)} aria-label="Timeline time t (seconds)" onChange={e => setPlay({ playing: false, t: Number(e.target.value) })} />
        <output className="ed-t">t {Math.min(play.t, L).toFixed(2)} s</output>
      </div>
      <div className="ed-grid2">
        <Pick label="LENGTH" value={L} options={LENGTHS} fmt={x => `${x} s`} onChange={length => card(x => ({ ...x, timeline: { ...x.timeline, length, changeAt: Math.min(x.timeline.changeAt, length) } }))} />
        <label className="ed-check"><input type="checkbox" checked={c.animated} onChange={e => card(x => ({ ...x, animated: e.target.checked }))} /> ANIMATED</label>
      </div>
      <p className="ed-hint">While this tab is open the frame previews the timeline at t; elsewhere it runs live.</p>
    </Section>}
    {!proto && <Section title="TRACKS">{trackSpans(c).map(s => <Track key={s.track} f={f} track={s.track} motion={s.motion} t0={s.t0} t1={s.t1} />)}</Section>}
    <Section title="STATES" aside={`${c.states.length}`}>
      <div className="ed-chips" role="radiogroup" aria-label="Preview state">{c.states.map((s, i) => <button key={s.name} type="button" role="radio" aria-checked={i === si} onClick={() => setPreview(f.id, s.name)}>{s.name}{i === 0 && <small className="ed-start"> START</small>}</button>)}
        <button type="button" onClick={() => { let n = c.states.length; while (c.states.some(s => s.name === `s${n}`)) n++; const name = `s${n}`; card(x => ({ ...x, states: [...x.states, { name, data: { ...(state?.data ?? x.data) } }] })); setPreview(f.id, name) }}>+ STATE</button></div>
      {state && <div className="ed-grid2">
        <label className="ed-field"><span>NAME</span><input value={state.name} maxLength={32} spellCheck={false} aria-label="State name" onChange={e => { const next = renameState(c, state.name, e.target.value); if (next !== c) { card(() => next, `sname:${f.id}:${si}`); setPreview(f.id, next.states[si].name) } }} /></label>
        {si > 0 ? <button type="button" onClick={() => card(x => startAt(x, state.name))}>START HERE</button> : <span className="ed-hint">A prototype starts here.</span>}
      </div>}
      {state && keys.map(k => { const src = driverOf(c, k) // a driven key's state value draws nothing: shown as driven
        return <Num key={k} label={src ? `DATA.${k} · ${src}` : `DATA.${k}`} value={state.data[k] ?? c.data[k] ?? 0} step={.05} disabled={!!src} onChange={v => card(x => ({ ...x, states: x.states.map(s => (s.name === state.name ? { ...s, data: { ...s.data, [k]: v } } : s)) }), `state:${state.name}:${k}`)} /> })}
      {state && c.states.length > 1 && <div className="ed-row-btns"><button type="button" className="ed-danger" onClick={() => { card(x => ({ ...x, states: x.states.filter(s => s.name !== state.name), machine: x.machine.filter(m => m.from !== state.name && m.to !== state.name) })); setPreview(f.id, c.states[0].name) }}>REMOVE {state.name.toUpperCase()}</button></div>}
      {!proto && <p className="ed-hint">The change track goes from the first state to the second{c.machine.length ? ' (the first machine edge)' : ''}.</p>}
    </Section>
    <Machine f={f} />
    <Bindings f={f} keys={keys} />
  </>
}

/** The edges of the selected frame's machine, one block each: FROM → TO, WHEN (and AFTER MS), MASK, EASE, MS. */
function Machine({ f }: { f: EditorFrame }) {
  const { card } = useTarget(), proto = useEditor(s => s.proto)
  const c = f.card, names = c.states.map(s => s.name)
  const set = (i: number, p: Partial<MachineEdge>, tag?: string) => card(x => setEdge(x, i, p), tag)
  return <Section title="MACHINE" aside={`${c.machine.length} EDGE${c.machine.length === 1 ? '' : 'S'}`}>
    {c.machine.map((e, i) => (
      <div key={i} className="ed-edge" role="group" aria-label={`Edge ${i + 1}: ${up(e.from)} to ${up(e.to)} on ${e.on}`}>
        <div className="ed-grid2">
          <Pick label="FROM" value={e.from} options={[ANY, ...names]} fmt={up} onChange={from => set(i, { from })} />
          <Pick label="TO" value={e.to} options={names} fmt={up} onChange={to => set(i, { to })} />
          <Pick label="WHEN" value={e.on as Trigger} options={TRIGGERS} fmt={x => x.toUpperCase()} onChange={on => set(i, { on })} />
          {e.on === 'after' ? <Num label="AFTER MS" value={e.after ?? 0} min={0} max={MACHINE_LIMITS.after} step={50} onChange={after => set(i, { after }, `after:${f.id}:${i}`)} /> : <span />}
          <Pick label="MASK" value={e.mask} options={MASKS} onChange={mask => set(i, { mask })} />
          <Pick label="EASE" value={e.ease} options={EASES} onChange={x => set(i, { ease: x })} />
          <Num label="MS" value={e.ms} min={0} max={5000} step={10} onChange={ms => set(i, { ms }, `ems:${f.id}:${i}`)} />
        </div>
        <div className="ed-row-btns">
          {proto && <button type="button" onClick={() => protoTake(f.id, e)}>FIRE</button>}
          <button type="button" className="ed-danger" aria-label={`Remove edge ${i + 1}`} onClick={() => card(x => removeEdge(x, i))}>REMOVE</button>
        </div>
      </div>
    ))}
    <div className="ed-row-btns"><button type="button" disabled={!names.length || c.machine.length >= MACHINE_LIMITS.edges} onClick={() => card(addEdge)}>+ EDGE</button></div>
    <p className="ed-hint">{names.length < 2 ? 'Add a second state, then an edge to it. ' : ''}In a prototype, PRESS and RELEASE fire from the pointer on the frame, AFTER fires once the frame has waited that long in its state, and MANUAL only from FIRE. An edge from ANY leaves every state.</p>
  </Section>
}

/** PROTOTYPE: run every frame's machine on the canvas; with a frame selected, its state and a PRESS button for the keyboard. */
function Prototype({ f }: { f?: EditorFrame }) {
  const proto = useEditor(s => s.proto), now = useEditor(s => (f ? s.preview[f.id] : undefined))
  const live = f && runOf(f.id)
  // the hold button: pointer or Space / Enter down presses the frame, up releases it
  const down = () => { if (f) protoFire(f.id, 'press') }, lift = () => { if (f) protoFire(f.id, 'release') }
  // on a phone the sheet steps down when a prototype starts, so the frames are there to press
  const start = () => { if (proto) return stopProto(); startProto(); if (getEditor().sheet) getEditor().setSheet(null) }
  const key = (e: KeyboardEvent, fn: () => void) => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) { e.preventDefault(); fn() } }
  return <Section title="PROTOTYPE" aside={proto ? 'ON' : undefined}>
    <div className="ed-row-btns">
      <button type="button" aria-pressed={proto} onClick={start}>{proto ? 'STOP' : 'PROTOTYPE'}</button>
      {proto && live && <button type="button" onPointerDown={(e: PointerEvent) => { e.currentTarget.setPointerCapture?.(e.pointerId); down() }} onPointerUp={lift} onPointerCancel={lift}
        onKeyDown={e => key(e, down)} onKeyUp={e => key(e, lift)} aria-label={`Press frame ${f.card.name}`}>PRESS</button>}
    </div>
    {proto && f && <p className="ed-hint" role="status">{live ? <>Now <b>{(now ?? '').toUpperCase()}</b>.</> : 'This frame has no edges to run.'}</p>}
    <p className="ed-hint">{proto ? 'Press a frame to fire its edges. A drag on empty canvas pans. Esc stops.' : 'Runs the machine of every frame on the canvas: frames start in their first state, presses fire edges, nothing is edited.'}</p>
  </Section>
}
