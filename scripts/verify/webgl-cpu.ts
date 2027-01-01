/**
 * P5-A) WebGL2 renderer, CPU half: pass mapping ≡ sampler, routing, colours (GPU half: `npx tsx scripts/webgl.ts` in
 * headless Chrome). Called from scripts/verify.ts (the `webgl` group).
 */
import type { Assert } from '../lib/check'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { Layer } from '../../src/engine/types'
import { withChrome } from '../../src/widgets'
import { baseStyle, tileStyle } from '../../src/widgets/types'
import { gpuTag, gpuValues, hasGPULayers, parseColor, passDots, passToDots, splitGPULayers, type GPUField } from '../../src/engine/renderer/webgl'
import { GPU_FRAME_MS, PROBE_INSTANCES, gpuCost, nextFrameAt, overBudget, predictMs, softwareGL } from '../../src/engine/renderer/webgl/budget'
import { evalFS } from '../../src/engine/renderer/webgl/shaders'
import { gpuBoard } from '../../src/widgets/boards/gpu'
import { gpuHole } from '../../src/widgets/boards/gpu-hole'
import { PACK_TEXTURES, packTexturesOf } from '../../src/engine/renderer/webgl/packTex'

export function webglCpuChecks(assert: Assert) {
  const key = (d: { x: number; y: number; r: number; opacity: number; color: string }) => `${d.x.toFixed(2)},${d.y.toFixed(2)},${d.r.toFixed(3)},${d.opacity.toFixed(3)},${d.color}`
  const atDensity = (l: Layer, density: number): Layer => { const g = gpuTag(l.field)!, f: GPUField = Object.assign((u: number, v: number) => l.field(u, v), { bounds: l.field.bounds, gpu: { ...g, density, sizeMax: undefined } }); return { ...l, field: f } }
  let same = true, detail = ''
  for (const p of gpuBoard) {
    // layer by layer: where two tagged layers light one cell the CPU keeps the brighter, the GPU draws both passes
    // (the black hole's red threads over its gas, #932)
    for (const l of withChrome(p)({ t: 1.3, data: {} }).filter(l => hasGPULayers([l]))) {
      const cpu = sampleLayers([l], p.grid, p.style, dot480).map(key).sort()
      const gpu = splitGPULayers([atDensity(l, 1)], p.grid, p.style, p.grid.pitch!).passes.flatMap(q => passToDots(q, dot480)).map(key).sort()
      const ok = cpu.length === gpu.length && cpu.every((k, i) => k === gpu[i])
      same &&= ok; detail += `${p.id} ${cpu.length}${ok ? '' : `≠${gpu.length}`} `
    }
  }
  assert('webgl: a GPU pass at density 1 draws exactly the CPU sampler\'s dots (gpu board, each tagged layer, t = 1.3)', same, detail)
  const counts = gpuBoard.map(p => passDots(splitGPULayers(withChrome(p)({ t: 0, data: {} }), p.grid, p.style, p.grid.pitch!).passes))
  assert('webgl: gpu-plasma draws ≥ 500k GPU dots; every gpu card ≥ 250k', counts[0] >= 5e5 && counts.every(n => n >= 2.5e5), counts.join(' / '))
  const plain: Layer = { field: () => 1 }, sited: Layer = { field: gpuValues(() => 1), sites: [[1, 1]] }, grid = { cols: 8, rows: 8 }
  const r1 = splitGPULayers([plain, sited, { field: gpuValues(() => .5) }], grid, baseStyle, 4), r2 = splitGPULayers([{ field: gpuValues(() => 1) }], grid, { ...baseStyle, jitter: .5 }, 4)
  assert('webgl: routing — untagged, site and jittered layers stay on the CPU, tagged lattice layers become passes', r1.cpu.length === 2 && r1.passes.length === 1 && r2.passes.length === 0 && !hasGPULayers([plain]))
  const c = (s: string) => parseColor(s).map(x => Math.round(x * 255)).join(',')
  assert('webgl: colours parse (#rgb, #rrggbb, #rrggbbaa, rgb(), rgba())', c('#FF3B30') === '255,59,48,255' && c('#fff') === '255,255,255,255' && c('#00000080') === '0,0,0,128' && c('rgba(255,255,255,0.08)') === '255,255,255,20' && c('rgb(10 20 30)') === '10,20,30,255')
  const fs = evalFS('float field(vec2 uv, float t, vec3 pointer, float data_a, float data_b) { return 0.0; }', 2)
  assert('webgl: IR eval shader passes data uniforms in key order and reads u/v from the CPU table', fs.includes('field(uv, uT, uPointer, uData[0], uData[1])') && fs.includes('uniform float uData[2]') && fs.includes('texelFetch(uUV'))
  // #626: the frame budget. SwiftShader on a CI runner spent ~7 s a gpu-plasma frame (~14 µs a pass dot) and hung Lighthouse
  const swift = gpuCost(20, 20 + PROBE_INSTANCES * .014, PROBE_INSTANCES)!, phone = gpuCost(4, 6, PROBE_INSTANCES)!
  assert('webgl: frame budget — a software-rasterizer timing predicts gpu-plasma over budget, a phone GPU timing under it, every gpu card is timed',
    overBudget(swift, counts[0]) && predictMs(swift, counts[0]) > 5000 && !overBudget(phone, counts[0]) && predictMs(phone, counts[0]) < GPU_FRAME_MS / 2 && counts.every(n => n > PROBE_INSTANCES),
    `swiftshader ${predictMs(swift, counts[0]).toFixed(0)} ms, phone ${predictMs(phone, counts[0]).toFixed(0)} ms`)
  assert('webgl: frame budget — failed or empty timings are not a verdict, a slower probe than base is not negative',
    gpuCost(NaN, 5, 10) === null && gpuCost(1, 5, 0) === null && gpuCost(5, 3, 100)!.per === 0)
  // #643: a software rasterizer skips the timing draws (they held the main thread ~330 ms on CI); real GPUs are still timed
  const soft = ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)', 'Google SwiftShader', 'llvmpipe (LLVM 15.0.7, 256 bits)', 'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)']
  const hard = ['ANGLE (Qualcomm, Adreno (TM) 610, OpenGL ES 3.2)', 'Mali-G57 MC2', 'Apple GPU', 'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)', 'WebKit WebGL', '']
  assert('webgl: frame budget — SwiftShader, llvmpipe and the Basic Render Driver count as software, phone and desktop GPUs do not',
    soft.every(softwareGL) && !hard.some(softwareGL), [...soft, ...hard].map(n => `${softwareGL(n) ? 'sw' : 'hw'}:${n.slice(0, 24)}`).join(' | '))
  // #932: a tag's sizeMax grows that pass's fine dots only; the CPU's dots and an untagged pass keep the style's
  const grown = gpuValues(() => 1), flat = gpuValues(() => 1); grown.gpu!.sizeMax = 1.55
  const gp = splitGPULayers([{ field: grown }, { field: flat }], grid, tileStyle, 4).passes, gd = gp.map(q => passToDots(q, dot480)[0].r / q.sizeScale)
  const cpuR = sampleLayers([{ field: grown }], grid, tileStyle, dot480)[0].r
  assert('webgl: a GPU tag\'s sizeMax grows only its own pass (the CPU\'s dots and other passes keep the style\'s)',
    gp.length === 2 && Math.abs(gd[0] - 1.55) < 1e-9 && Math.abs(gd[1] - tileStyle.sizeMax) < 1e-9 && Math.abs(cpuR - tileStyle.sizeMax) < 1e-9 && tileStyle.sizeMax !== 1.55,
    `grown ${gd[0]}, plain ${gd[1]}, cpu ${cpuR}`)
  // #932: an IR pass names the pack textures it samples; the black hole's programs need the gas, the rest of the board none
  const glslOf = (l: Layer) => gpuTag(l.field)?.ir?.glsl ?? ''
  const hole = withChrome(gpuHole)({ t: 0, data: {} }).map(glslOf).filter(Boolean).map(packTexturesOf)
  const others = gpuBoard.filter(p => p.id !== 'gpu-hole').flatMap(p => withChrome(p)({ t: 0, data: {} }).map(glslOf).filter(Boolean)).map(packTexturesOf)
  assert('webgl: IR passes name their pack textures (the black hole\'s two programs the gas, no other gpu card any)',
    !!PACK_TEXTURES.uDisc && hole.length === 2 && hole.every(n => n.join() === 'uDisc') && others.length > 0 && others.every(n => n.length === 0), `hole ${hole.map(n => n.join()).join(' / ')}, others ${others.length}`)
  assert('webgl: frame pacing — a 1 ms frame never delays a 12 fps tick, a 100 ms frame holds the next for 300 ms',
    nextFrameAt(0, 1) < 1000 / 12 && nextFrameAt(50, 100) === 350 && nextFrameAt(50, -1) === 50)
}
