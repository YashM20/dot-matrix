/**
 * #19 checks (E7, WebGL frames): which renderer each editor frame picks. A frame whose layers are tagged for the GPU
 * (the GPU board's cards as preset frames) draws on WebGL2 when it works; every other frame, the timeline preview, a
 * card with a visitor program and a GPU card whose GPU layers are hidden draw on Canvas. The layers the GPU path draws
 * are the Canvas path's frame dot for dot (same t, same state), and the editor never makes a WebGL context of its own.
 * `pnpm verify` runs them (group `editor-gl`). Alone: `node_modules/.bin/tsx scripts/editor/gl.ts`.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { presetCard, seedDoc, themeOf, type EditorFrame } from '../../src/components/editor/doc'
import { frameDots } from '../../src/components/editor/render'
import { frameLayers, frameRenderer, gpuCard } from '../../src/components/editor/glFrames'
import { setRun } from '../../src/components/editor/machine'
import { irLayer, textLayer, type StudioCard } from '../../src/components/studio/doc'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { gpuTag } from '../../src/engine/renderer/webgl/tag'

type Assert = (name: string, cond: boolean, detail?: string) => void

export function editorGLChecks(assert: Assert) {
  const plasma = presetCard('gpu-plasma'), stars = presetCard('gpu-starfield'), level = presetCard('level-03')
  const withLayer = (c: StudioCard, l: StudioCard['layers'][number]): StudioCard => ({ ...c, layers: [...c.layers, l] })
  // the GPU layer of a preset frame is the preset's own layer, tagged as on the board
  const gpuIndex = frameLayers(plasma, { t: 0 }).findIndex(l => !!gpuTag(l.field))
  const hidden: StudioCard = { ...plasma, layers: plasma.layers.map(l => (l.kind === 'preset-layer' && l.params.index === gpuIndex ? { ...l, visible: false } : l)) }
  const live = { t: 1.2 }, picks = (c: StudioCard, o: { t: number; timeline?: boolean } = live) => [frameRenderer(c, o, true), frameRenderer(c, o, false)].join('/')

  assert('#19 webgl frames: a GPU card as a preset frame (plasma, starfield) draws on WebGL2 when it works, on Canvas when it does not (not loaded, lost, refused, too slow)',
    gpuIndex >= 0 && picks(plasma) === 'webgl/canvas' && picks(stars) === 'webgl/canvas', `${gpuIndex} ${picks(plasma)} ${picks(stars)}`)
  assert('#19 webgl frames: an untagged card (a level, the seed document, a text frame) stays on Canvas, never WebGL by convenience',
    picks(level) === 'canvas/canvas' && seedDoc().frames.every(f => picks(f.card) === 'canvas/canvas') && picks(withLayer(level, textLayer('HI'))) === 'canvas/canvas')
  assert('#19 webgl frames: the timeline preview, a GPU card with a visitor program, and one whose GPU layer is hidden draw on Canvas',
    picks(plasma, { t: .4, timeline: true }) === 'canvas/canvas' && picks(withLayer(plasma, irLayer('u'))) === 'canvas/canvas' && !gpuCard(hidden) && picks(hidden) === 'canvas/canvas')

  // prototype mode (E4): a frame mid transition draws the edge's mask on CPU dots, so it keeps Canvas until the edge ends
  const edge = { from: plasma.states[0]?.name ?? '', to: plasma.states[1]?.name ?? '', on: 'press', mask: 'wipe', ease: 'linear', ms: 400 } satisfies StudioCard['machine'][number]
  const before = frameRenderer(plasma, live, true, 'fire')
  setRun('fire', { state: edge.to, since: 400, firing: { edge, start: 0 } })
  const during = frameRenderer(plasma, live, true, 'fire')
  setRun('fire', undefined)
  assert('#19 webgl frames: a GPU frame in the middle of a prototype transition draws on Canvas (its mask works on CPU dots), and WebGL2 again once the edge ends',
    before === 'webgl' && during === 'canvas' && frameRenderer(plasma, live, true, 'fire') === 'webgl', `${before} ${during}`)

  // the GPU path draws the same frame: its layers sampled on the CPU are the Canvas path's dots (live, another state)
  const f = { id: 'g', x: 0, y: 0, card: plasma, theme: 'dot480' } as unknown as EditorFrame, theme = themeOf(f), grid = { ...plasma.grid, pitch: plasma.grid.pitch ?? 4 }
  const diffs: string[] = []
  for (const o of [{ t: 0 }, { t: 2.7 }, { t: 1, state: plasma.states[1]?.name }]) {
    const mine = sampleLayers(frameLayers(plasma, o), grid, plasma.style, theme), theirs = frameDots(f, o)
    if (mine.length !== theirs.length || JSON.stringify(mine) !== JSON.stringify(theirs)) diffs.push(`${JSON.stringify(o)}: ${mine.length} vs ${theirs.length}`)
  }
  assert('#19 webgl frames: the layers the GPU path splits are the Canvas path\'s frame dot for dot (same t, same state), so a fallback shows the same card', !diffs.length && frameDots(f, { t: 0 }).length > 1000, diffs.join(' | '))

  // the context limit: GPU frames share the page's one WebGL2 context, the editor opens none of its own
  const dir = 'src/components/editor', own = readdirSync(dir).filter(n => /\.tsx?$/.test(n) && /getContext\(\s*['"](webgl2?|experimental-webgl)/.test(readFileSync(`${dir}/${n}`, 'utf8')))
  assert('#19 webgl frames: no editor module opens a WebGL context (frames draw through the shared one, sharedDotGL)', !own.length, own.join(', '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('editor/gl.ts')) {
  let failed = 0
  editorGLChecks((name, cond, detail = '') => { console.log(`${cond ? '✓' : '✗'} ${name}${detail && !cond ? ` · ${detail}` : ''}`); if (!cond) failed++ })
  if (failed) { console.error(`\n${failed} editor WebGL check(s) failed`); process.exit(1) }
  console.log('\nAll editor WebGL checks passed')
  process.exit(0)
}
