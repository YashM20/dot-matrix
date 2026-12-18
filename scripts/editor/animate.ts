/**
 * #18 checks, E4 animate slice 1: the machine of a frame (states, edges, triggers) in the editor document. Edges keep to
 * the four triggers; a v2 document (and a link or a clip, which carry no version) opens as v3 (now v4, bindings.ts) with free words made
 * triggers and dangling edges dropped; a v3 document validates to itself; the machine travels in frame links and Studio
 * JSON; the pure runs (press, release, `*`, after, manual, reduced motion); a transition draws the edge's mask between
 * the two states' dots (through the engine) and ends on the target's; prototype mode fires press and release from the
 * pointer, changes what frames show and never the document. `pnpm verify` runs them through `editorAnimateChecks()`
 * (group `editor-animate`). Alone: `node_modules/.bin/tsx scripts/editor/animate.ts`.
 */
import { addEdge, edgeFor, hasMachine, MACHINE_LIMITS, machineIssue, normMachine, renameState, setEdge, startAt, startRun, take, tick, trigger, TRIGGERS } from '../../src/components/editor/machine'
import { addFrame, blankCard, docFromJSON, docToJSON, EDITOR_VERSION, frameById, migrateDoc, seedDoc, themeOf, validateDoc, type EditorDoc } from '../../src/components/editor/doc'
import { decodeLink, encodeLink, linkPayload, type LinkPayload } from '../../src/components/editor/link'
import { protoFire, protoPointer, startProto, stopProto } from '../../src/components/editor/proto'
import { useEditor } from '../../src/components/editor/store'
import { cardFromJSON, cardToJSON, compileCard, historyOf, irLayer, type MachineEdge, type StudioCard } from '../../src/components/studio/doc'
import { firingFrame, sampleCard, stateData } from '../../src/components/studio/playback'
import type { DotInstance } from '../../src/engine/types'

type Assert = (name: string, cond: boolean, detail?: string) => void
const edge = (from: string, to: string, on: string, o: Partial<MachineEdge> = {}): MachineEdge => ({ from, to, on, mask: 'bayer', ease: 'linear', ms: 400, ...o })

/** A 40×40 card whose one code layer lights all of it at `data.k`, with states off (k 0) and on (k 1). */
function lampCard(machine: MachineEdge[]): StudioCard {
  const c = blankCard({ cols: 40, rows: 40, pitch: 4 }, 'lamp')
  c.layers = [irLayer('data.k', { name: 'lamp' })]
  c.data = { k: 0 }
  c.states = [{ name: 'off', data: { k: 0 } }, { name: 'on', data: { k: 1 } }]
  c.machine = machine
  return c
}
const docOf = (card: StudioCard, v = EDITOR_VERSION): EditorDoc => ({ ...addFrame({ kind: 'dot480.editor', v, name: 'a', frames: [] }, card, { at: { x: 0, y: 0 } }).doc, v })
const lit = (ds: DotInstance[]) => ds.filter(d => d.r > .2 && d.opacity > .06).length

export async function editorAnimateChecks(assert: Assert) {
  // ── v2 → v3: free words become triggers, dangling edges go, a v3 document is itself
  const old = lampCard([edge('off', 'on', 'Press '), edge('on', 'off', 'tap'), edge('*', 'off', undefined as unknown as string), edge('on', 'gone', 'press'), edge('off', 'on', 'after'), edge('on', 'off', 'release', { after: 300 })])
  const v2 = docOf(old, 2), v3 = docFromJSON(JSON.stringify(v2)), m = v3.frames[0].card.machine
  assert('#18 migrate: a v2 document opens as the current version (v4); "Press " → press, unknown or missing words → manual, an edge to a missing state goes',
    EDITOR_VERSION === 4 && v3.v === EDITOR_VERSION && m.length === 5 && m.map(e => e.on).join() === 'press,manual,manual,after,release' && !m.some(e => e.to === 'gone'), m.map(e => e.on).join())
  assert('#18 migrate: an after edge gets a 1 s wait when it has none; a wait on any other edge is dropped',
    m[3].after === 1000 && m[4].after === undefined && !('after' in m[4]))
  assert('#18 migrate: a current document validates to itself (nothing copied), and migrateDoc leaves it alone; v1 and v2 go to the current version',
    validateDoc(v3) === v3 && migrateDoc(v3) === v3 && (migrateDoc({ ...v2, v: 1 }) as EditorDoc).v === EDITOR_VERSION && normMachine(v3.frames[0].card) === v3.frames[0].card)
  const seed2 = { ...structuredClone(seedDoc()), v: 2 }, seeded = docFromJSON(JSON.stringify(seed2))
  const future = (() => { try { docFromJSON(JSON.stringify({ ...seed2, v: EDITOR_VERSION + 1 })); return '' } catch (e) { return (e as Error).message } })()
  assert('#18 migrate: the v2 seed document opens as the current version with every frame; a newer document is refused', seeded.v === EDITOR_VERSION && seeded.frames.length === seed2.frames.length && /version/.test(future), future)
  const many = lampCard(Array.from({ length: MACHINE_LIMITS.edges + 1 }, () => edge('off', 'on', 'press')))
  const tooMany = (() => { try { docFromJSON(docToJSON(docOf(many))); return '' } catch (e) { return (e as Error).message } })()
  assert('#18 validate: more than 64 edges is refused with a reason; 64 opens', /65 edges/.test(tooMany) && !machineIssue(lampCard(Array.from({ length: 64 }, () => edge('off', 'on', 'press')))), tooMany)

  // ── the machine travels: frame links (old ones too), Studio JSON
  const card = lampCard([edge('off', 'on', 'press', { mask: 'radial', ease: 'emphasized', ms: 300 }), edge('on', 'off', 'release'), edge('*', 'off', 'after', { after: 2500 })])
  const d = docOf(card), p = linkPayload(d, [d.frames[0].id]) as LinkPayload, back = await decodeLink(await encodeLink(p))
  assert('#18 link: a frame link carries the machine (triggers, waits, masks) and opens to the same edges', JSON.stringify(back.frames[0].card.machine) === JSON.stringify(card.machine) && back.frames[0].card.states.length === 2)
  const oldLink = await decodeLink(await encodeLink({ ...p, frames: [{ ...p.frames[0], card: { ...p.frames[0].card, machine: [edge('off', 'on', 'click')] } }] }))
  assert('#18 link: an older link whose edge has a free word still opens (the word becomes manual)', oldLink.frames[0].card.machine[0]?.on === 'manual')
  const sj = cardFromJSON(cardToJSON(card))
  assert('#18 export: Studio JSON carries the machine, waits included', JSON.stringify(sj.machine) === JSON.stringify(card.machine))

  // ── edits
  const two = { ...card, states: [...card.states, { name: 'dim', data: { k: .5 } }] }
  const ren = renameState(two, 'on', 'lit!'), same = renameState(two, 'on', 'off'), empty = renameState(two, 'on', '***')
  assert('#18 edit: renaming a state renames its edges (bad characters dropped); a taken or empty name is refused',
    ren.states[1].name === 'lit' && ren.machine[0].to === 'lit' && ren.machine[1].from === 'lit' && ren.machine[2].from === '*' && same === two && empty === two)
  const st = startAt(two, 'dim'), added = addEdge(two)
  assert('#18 edit: START HERE moves a state first; + EDGE goes first → last state on press with the change track\'s motion',
    st.states.map(s => s.name).join() === 'dim,off,on' && startRun(st, 0).state === 'dim' && added.machine.length === 4 && added.machine[3].from === 'off' && added.machine[3].to === 'dim' && added.machine[3].on === 'press' && added.machine[3].ms === two.transitions.change.ms)
  const toAfter = setEdge(card, 0, { on: 'after' }), toPress = setEdge(toAfter, 0, { on: 'press' })
  assert('#18 edit: a trigger set to after gets a wait; set back, the wait goes', toAfter.machine[0].after === 1000 && toPress.machine[0].after === undefined && TRIGGERS.length === 4)

  // ── runs: press, release, `*` after the state's own, after waits, manual never from the pointer, reduced motion
  const c2 = lampCard([edge('off', 'on', 'press'), edge('on', 'off', 'release', { ms: 0 }), edge('*', 'off', 'press'), edge('on', 'on', 'manual')])
  const r0 = startRun(c2, 0), r1 = trigger(c2, r0, 'press', 100)!, r2 = trigger(c2, r1, 'release', 200)!
  assert('#18 run: starts in the first state; press takes off → on with a transition from off; release (0 ms) lands at once',
    r0.state === 'off' && r1.state === 'on' && r1.firing?.edge.from === 'off' && r1.firing.start === 100 && r1.since === 500 && r2.state === 'off' && !r2.firing)
  const rStar = trigger(c2, r1, 'press', 150)!
  assert('#18 run: an edge from ANY leaves a state with no edge of its own (and names the real from state); manual never fires from the pointer',
    rStar.state === 'off' && rStar.firing?.edge.from === 'on' && edgeFor(c2, 'off', 'press')?.to === 'on' && !trigger(lampCard([edge('off', 'on', 'manual')]), r0, 'press', 0) && !trigger(c2, r0, 'release', 0))
  const still = trigger(c2, r0, 'press', 100, true)!
  assert('#18 run: with reduced motion the change shows at once (no transition)', still.state === 'on' && !still.firing && still.since === 100)
  const blink = lampCard([edge('off', 'on', 'after', { after: 1000, ms: 200 }), edge('on', 'off', 'after', { after: 300, ms: 0 })])
  const b0 = startRun(blink, 0), b1 = tick(blink, b0, 999), b2 = tick(blink, b0, 1000), b3 = tick(blink, b2, 1150), b4 = tick(blink, b2, 1200), b5 = tick(blink, b4, 1500)
  assert('#18 run: after edges wait in their state, the transition runs its ms, the next wait counts from its end (a blink loop)',
    b1 === b0 && b2.state === 'on' && b2.firing?.start === 1000 && b3 === b2 && !b4.firing && b4.state === 'on' && b5.state === 'off' && hasMachine(blink) && !hasMachine(lampCard([edge('off', 'on', 'manual')])))

  // ── a transition draws through the engine: from-state dots at its start, the mask in between, the to-state's at its end
  const theme = themeOf({ theme: 'dot480' }), inp = { card: c2, compiled: compileCard(c2), theme }
  const fire = take(r0, c2.machine[0], 1000).firing!
  const a = firingFrame(inp, 0, fire, 1000), mid = firingFrame(inp, 0, fire, 1200), z = firingFrame(inp, 0, fire, 1400)
  const offN = lit(sampleCard(inp, 0, stateData(c2, 'off'))), onN = lit(sampleCard(inp, 0, stateData(c2, 'on')))
  assert('#18 draw: a press transition starts on the off dots, is part way at half time and ends on the on dots (done)',
    lit(a.dots) === offN && !a.done && lit(mid.dots) > offN && lit(mid.dots) < onN && z.done && lit(z.dots) === onN, `${offN} ${lit(mid.dots)} ${onN}`)

  // ── prototype mode on the store: pointer press / release fire, the document never changes, STOP restores
  const doc = docOf(c2), id = doc.frames[0].id
  useEditor.setState({ h: historyOf(doc), preview: { other: 'x' }, tool: 'move', sel: { frame: id } })
  const s = useEditor.getState
  startProto(0)
  const begun = s().proto && s().tool === 'hand' && s().preview[id] === 'off'
  const took = protoPointer('down', 7, { x: 20, y: 20 }), afterDown = s().preview[id], miss = protoPointer('down', 8, { x: 900, y: 900 })
  const upTook = protoPointer('up', 7), afterUp = s().preview[id], strayUp = protoPointer('up', 9)
  assert('#18 prototype: on, frames start in their first state and the tool is the hand; a press on the frame fires press, its release fires release',
    begun && took && afterDown === 'on' && upTook && afterUp === 'off', `${begun} ${took} ${afterDown} ${afterUp}`)
  assert('#18 prototype: a press on empty canvas, or a release with no press, is left to the gestures', !miss && !strayUp)
  protoFire(id, 'press')
  const untouched = s().h.present === doc && s().h.past.length === 0
  stopProto()
  assert('#18 prototype: it never edits the document (no undo step); STOP brings back the tool and what each frame previewed',
    untouched && !s().proto && s().tool === 'move' && s().preview.other === 'x' && s().preview[id] === undefined && !protoPointer('down', 1, { x: 20, y: 20 }))
  // an edge edit through the store is one undo step
  useEditor.setState({ h: historyOf(doc) })
  s().edit(x => ({ ...x, frames: x.frames.map(f => ({ ...f, card: setEdge(f.card, 0, { on: 'after' }) })) }))
  assert('#18 edit: an edge change is one undo step, and undo restores the trigger', s().h.past.length === 1 && frameById(s().h.present, id)!.card.machine[0].on === 'after' && (s().undo(), frameById(s().h.present, id)!.card.machine[0].on === 'press'))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/animate.ts')) {
  let failed = 0
  await editorAnimateChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor animate check(s) failed`); process.exit(1) }
  console.log('\nAll editor animate checks passed')
  process.exit(0)
}
