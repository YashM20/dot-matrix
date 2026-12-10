/**
 * #19 checks (E7, MAKE frames in the sample worker): which cards the worker may sample (none with a visitor program;
 * those stay in the IR sandbox), that a frame sampled from its spec the worker's way is the main thread's frame dot for
 * dot (live, timeline and another state), that the worker keeps the last spec per frame and refuses a frame it has
 * no spec for, and that both sides paint a frame with the same calls. `pnpm verify` runs them (group `editor-worker`).
 * Alone: `node_modules/.bin/tsx scripts/editor/worker.ts`.
 */
import { addFrame, presetCard, seedDoc, themeOf, type EditorFrame } from '../../src/components/editor/doc'
import { frameDots } from '../../src/components/editor/render'
import { irLayer, sitesLayer, textLayer, type StudioCard } from '../../src/components/studio/doc'
import { dropSpec, paintFrame, specDots, workerFrame } from '../../src/workers/editorFrames'
import type { EditorFrameRequest } from '../../src/workers/protocol'
import type { DotInstance } from '../../src/engine/types'

type Assert = (name: string, cond: boolean, detail?: string) => void
const sameDots = (a: DotInstance[], b: DotInstance[]) => a.length === b.length && JSON.stringify(a) === JSON.stringify(b)

export function editorWorkerChecks(assert: Assert) {
  const seed = seedDoc(), [preset, , program] = seed.frames
  const withLayer = (c: StudioCard, l: StudioCard['layers'][number]): StudioCard => ({ ...c, layers: [...c.layers, l] })
  const text = withLayer(preset.card, textLayer('HELLO'))
  const ring1 = withLayer(preset.card, sitesLayer()), ringProg = withLayer(preset.card, sitesLayer({ src: 'u' }))
  const spec = withLayer(preset.card, { id: 'sx', name: 'spec', tone: 'auto', z: 9, blend: 'normal', visible: false, kind: 'spec', spec: { kind: 'ir', src: 'u' } as never })
  assert('#19 worker frames: preset, text and plain sites cards may sample in the worker; any visitor program (IR layer, a sites source, a spec source, hidden or not) stays in the IR sandbox',
    workerFrame(preset.card) && workerFrame(text) && workerFrame(ring1) && !workerFrame(program.card) && !workerFrame(withLayer(preset.card, irLayer('u'))) && !workerFrame(ringProg) && !workerFrame(spec))

  // the worker's sample of a spec is the main thread's frame (the same compile and playback, a structured-clone copy)
  const d = addFrame(seed, text).doc, f = d.frames[d.frames.length - 1] as EditorFrame
  const clone = structuredClone(f.card), theme = themeOf(f)
  const req = (card: number, o: EditorFrameRequest['o'], s?: StudioCard): EditorFrameRequest => ({ kind: 'editor', card, seq: 1, theme, o, px: { w: 10, h: 10 }, ...(s && { spec: s }) })
  const diffs: string[] = []
  for (const [i, o] of ([{ t: 0 }, { t: 1.3 }, { t: .5, timeline: true }, { t: 2, state: f.card.states[1]?.name }, { t: .7, pointer: { x: 10, y: 12, down: true } }] as EditorFrameRequest['o'][]).entries()) {
    const mine = frameDots(f, o), theirs = specDots(req(900, o, i === 0 ? clone : undefined)).dots
    if (!sameDots(mine, theirs)) diffs.push(`${JSON.stringify(o)}: ${mine.length} vs ${theirs.length}`)
  }
  assert('#19 worker frames: a frame sampled from its cloned spec (sent once, kept for the next requests) is the main thread\'s frame dot for dot: live, timeline, another state, a pointer', !diffs.length && frameDots(f, { t: 0 }).length > 100, diffs.join(' | '))

  let threw = '', refused = ''
  dropSpec(900)
  try { specDots(req(900, { t: 0 })) } catch (e) { threw = String(e) }
  try { specDots(req(901, { t: 0 }, program.card)) } catch (e) { refused = String(e) }
  assert('#19 worker frames: a dropped frame has no spec (the page sends it again after a refusal), and a card with a program is refused even when sent', /no spec/.test(threw) && /IR sandbox/.test(refused), `${threw} | ${refused}`)

  // both sides paint through `paintFrame`: the surface over the whole backing store, then the dots scaled to it
  const calls: string[] = []
  const ctx = new Proxy({}, { get: (_, k) => (k === 'fillStyle' ? undefined : (...a: unknown[]) => { calls.push(`${String(k)}(${a.map(x => (typeof x === 'number' ? +x.toFixed(3) : typeof x)).join(',')})`) }), set: (_, k, v) => { calls.push(`${String(k)}=${v}`); return true } }) as CanvasRenderingContext2D
  const card = presetCard('level-03'), pitch = card.grid.pitch ?? 4
  paintFrame(ctx, card, [], theme, 200, 100)
  assert('#19 paintFrame: the theme surface fills the backing store, then a scale from card px to it', calls[0] === 'setTransform(1,0,0,1,0,0)' && calls[1] === `fillStyle=${theme.surface}` && calls[2] === 'fillRect(0,0,200,100)' && calls[3] === `setTransform(${+(200 / (card.grid.cols * pitch)).toFixed(3)},0,0,${+(100 / (card.grid.rows * pitch)).toFixed(3)},0,0)`, calls.slice(0, 4).join(' '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/worker.ts')) {
  let failed = 0
  editorWorkerChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor worker check(s) failed`); process.exit(1) }
  console.log('\nAll editor worker checks passed')
  process.exit(0)
}
