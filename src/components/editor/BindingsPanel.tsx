/**
 * BINDINGS in ANIMATE (E4, #18): the selected frame's source bindings, one block each like a MACHINE edge: what it
 * drives (a data key or a layer parameter), its source (LFO, clock, pointer, a fixture), the LFO's shape, rate and
 * depth, and the MIN..MAX the source maps onto. Every edit is one undo step. The model is React-free in `bindings.ts`.
 */
import type { LfoShape, SourceId } from '../studio/doc'
import { LFO_RATE, LFO_SHAPES } from '../studio/checks'
import { DEFAULT_LFO, SOURCES } from '../studio/playback'
import { drives } from '../studio/params'
import { addBinding, removeBinding, setBinding, targetsOf } from './bindings'
import type { EditorFrame } from './doc'
import { useTarget } from './target'
import { Num, Pick, Section } from './ui'

const IDS = SOURCES.map(s => s.id), LABEL = new Map(SOURCES.map(s => [s.id, s.label]))

export function Bindings({ f, keys }: { f: EditorFrame; keys: readonly string[] }) {
  const { card } = useTarget()
  const c = f.card, targets = targetsOf(c, keys), name = new Map(targets.map(t => [t.key, t.label]))
  const rows = c.bindings.map((b, i) => [b, i] as const).filter(([b]) => drives(b))
  const free = targets.some(t => !rows.some(([b]) => b.key === t.key))
  const set = (i: number, p: Parameters<typeof setBinding>[2], tag?: string) => card(x => setBinding(x, i, p), tag)
  return <Section title="BINDINGS" aside={`${rows.length}`}>
    {rows.map(([b, i]) => (
      <div key={i} className="ed-edge" role="group" aria-label={`Binding ${name.get(b.key) ?? b.key} from ${LABEL.get(b.source!) ?? b.source}`}>
        <div className="ed-grid2">
          <Pick label="DRIVES" value={b.key} options={targets.map(t => t.key)} fmt={k => name.get(k) ?? k} onChange={key => set(i, { key })} />
          <Pick label="SOURCE" value={b.source as SourceId} options={IDS} fmt={s => LABEL.get(s) ?? s} onChange={source => set(i, { source })} />
          {b.source === 'lfo' && <>
            <Pick label="SHAPE" value={(b.lfo ?? DEFAULT_LFO).shape} options={LFO_SHAPES} fmt={s => s.toUpperCase()} onChange={(shape: LfoShape) => set(i, { lfo: { shape } })} />
            <Num label="RATE HZ" value={(b.lfo ?? DEFAULT_LFO).rate} min={LFO_RATE.min} max={LFO_RATE.max} step={.05} onChange={rate => set(i, { lfo: { rate } }, `brate:${f.id}:${i}`)} />
            <Num label="DEPTH" value={(b.lfo ?? DEFAULT_LFO).depth} min={0} max={1} step={.05} onChange={depth => set(i, { lfo: { depth } }, `bdepth:${f.id}:${i}`)} />
            <span />
          </>}
          <Num label="MIN" value={b.min} step={b.step} onChange={min => set(i, { min }, `bmin:${f.id}:${i}`)} />
          <Num label="MAX" value={b.max} step={b.step} onChange={max => set(i, { max }, `bmax:${f.id}:${i}`)} />
        </div>
        {b.source === 'pointer.down' && <p className="ed-hint">Reads 1 only in a prototype. While editing, a press selects and drags, so PRESSED stays 0 and the layer holds still under it.</p>}
        <div className="ed-row-btns"><button type="button" className="ed-danger" aria-label={`Remove binding ${name.get(b.key) ?? b.key}`} onClick={() => card(x => removeBinding(x, i))}>REMOVE</button></div>
      </div>
    ))}
    <div className="ed-row-btns"><button type="button" disabled={!free} onClick={() => card(x => addBinding(x, keys))}>+ BINDING</button></div>
    <p className="ed-hint">{targets.length ? 'A source drives a data key or a layer\'s position, radius or angle each frame, mapped onto MIN to MAX. Clocks read the local time; POINTER PRESSED is 1 while a press holds the frame in a prototype; fixtures are the live board\'s sample data.' : 'Add a code, text or sites layer to bind its values to a source.'}</p>
  </Section>
}
