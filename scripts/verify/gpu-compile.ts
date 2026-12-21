/**
 * GPU cards' first frame (#794): the WebGL2 renderer's compile path, on a fake WebGL2 context in Node, and the CPU
 * first frame of a GPU card. One check per fix:
 *   - a live frame never waits on a compile in the task that started it, and with KHR_parallel_shader_compile not until
 *     the GPU says it is done (`gpuCompiling`, src/engine/renderer/webgl/programs.ts)
 *   - the loader's warm-up starts the shared programs ahead of the first frame; a software rasterizer starts none and
 *     marks the page slow, so its GPU cards draw on the CPU from their first frame
 *   - a GPU card drawn on the CPU counts every cell of its window, so its first frame goes in bands (firstFrame.ts)
 * Run alone: `pnpm exec tsx scripts/verify/gpu-compile.ts`.
 */
import { DotGL, warmDotGL } from '../../src/engine/renderer/webgl/dotgl'
import { splitGPULayers } from '../../src/engine/renderer/webgl/passes'
import { BAND_FIRST_DOTS, estimateDots } from '../../src/components/firstFrame'
import { withChrome } from '../../src/widgets/types'
import { gpuBoard, gpuStarfield } from '../../src/widgets/boards/gpu'
import { checker, type Assert } from '../lib/check'

const LINK_STATUS = 0x8b82, COMPLETION = 0x91b1, RENDERER = 0x1f01

/** A WebGL2 context that records what is asked of it: link-status queries are the calls that wait for the GPU. */
function fakeGL(o: { parallel: boolean; renderer?: string }) {
  const log = { compiled: 0, linked: 0, linkAsked: 0, completionAsked: 0, flushed: 0 }
  let done = false, id = 0
  const gl = {
    VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, LINK_STATUS, RENDERER,
    getExtension: (name: string) => (name === 'KHR_parallel_shader_compile' && o.parallel ? { COMPLETION_STATUS_KHR: COMPLETION } : name === 'EXT_color_buffer_float' ? {} : null),
    getParameter: (p: number) => (p === RENDERER ? o.renderer ?? 'ANGLE (Fake GPU)' : null),
    createShader: () => ({ id: id++ }), shaderSource() {}, compileShader: () => { log.compiled++ },
    createProgram: () => ({ id: id++ }), attachShader() {}, linkProgram: () => { log.linked++ },
    getProgramParameter: (_p: unknown, name: number) => {
      if (name === COMPLETION) { log.completionAsked++; return done }
      if (name === LINK_STATUS) { log.linkAsked++; return true }
      return null
    },
    deleteShader() {}, isContextLost: () => false, flush: () => { log.flushed++ },
    getShaderInfoLog: () => '', getProgramInfoLog: () => '',
  }
  const canvas = { width: 1, height: 1, getContext: (kind: string) => (kind === 'webgl2' ? gl : null) }
  return { dot: new DotGL(canvas as unknown as HTMLCanvasElement), log, finish: () => { done = true } }
}
const nextTask = () => new Promise(go => setTimeout(go, 1))

export async function gpuCompileChecks(assert: Assert) {
  const frame = withChrome(gpuStarfield)({ t: 1, data: {} }), g = gpuStarfield.grid
  const passes = splitGPULayers(frame, g, gpuStarfield.style, g.pitch!).passes

  // with KHR_parallel_shader_compile: compiles start at once, nothing waits, and the frame draws once the GPU is done
  {
    const { dot, log, finish } = fakeGL({ parallel: true })
    const first = dot.prepare(passes), started = log.linked, askedFirst = log.linkAsked + log.completionAsked
    await nextTask()
    const compiling = dot.prepare(passes), askedLink = log.linkAsked
    finish()
    const ready = dot.prepare(passes), links = log.linkAsked
    assert('gpu compile: with the parallel-compile extension a frame starts its 3 programs, asks nothing in that task, and waits on no link until the GPU is done (#794)',
      !first && started === 3 && askedFirst === 0 && !compiling && askedLink === 0 && ready && links === 3 && log.flushed >= 1,
      `first ${first}, ${started} linked, ${askedFirst} asked at once; next task ${compiling} with ${askedLink} link queries; done ${ready} with ${links}`)
  }
  // without it: the link is asked from the next task on, never in the task that started the compile
  {
    const { dot, log } = fakeGL({ parallel: false })
    const first = dot.prepare(passes), asked = log.linkAsked
    await nextTask()
    const ready = dot.prepare(passes)
    assert('gpu compile: without the extension the link status (the wait) is asked a task after the compile starts (#794)',
      !first && asked === 0 && ready && log.linkAsked === 3, `first ${first} with ${asked} link queries; next task ${ready} with ${log.linkAsked}`)
  }
  // the loader's warm-up: the two shared programs start before any card draws, unwaited; a software rasterizer starts none
  {
    const hw = fakeGL({ parallel: true }), sw = fakeGL({ parallel: true, renderer: 'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)' })
    warmDotGL(hw.dot); warmDotGL(sw.dot)
    assert('gpu compile: the warm-up starts the 2 shared programs and waits on none; a software rasterizer starts none and reads slow (#794)',
      hw.log.linked === 2 && hw.log.linkAsked + hw.log.completionAsked === 0 && !hw.dot.slow && sw.log.linked === 0 && sw.dot.slow,
      `hardware ${hw.log.linked} started, ${hw.log.linkAsked} waited, slow ${hw.dot.slow}; software ${sw.log.linked} started, slow ${sw.dot.slow}`)
  }
  // a GPU card on the CPU (no WebGL2: Lighthouse's Chrome) samples every cell of its window: its first frame goes in bands
  {
    const light = gpuBoard.map(p => ({ id: p.id, n: estimateDots(withChrome(p)({ t: 0, frame: 0, data: {}, grid: p.grid, pure: true }), p.grid) })).filter(x => x.n <= BAND_FIRST_DOTS)
    assert('gpu compile: every GPU card reads heavy for the banded first frame (the starfield\'s sparse stars read light) (#794)',
      !light.length, light.map(x => `${x.id} ~${x.n}`).join(', '))
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/gpu-compile.ts')) {
  const { assert, done } = checker('gpu-compile')
  void gpuCompileChecks(assert).then(() => done('gpu-compile: all checks passed'))
}
