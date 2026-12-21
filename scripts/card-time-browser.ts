/**
 * Per-card frame cost in a real Chrome (#416): sample and Canvas draw timed apart, for the cards of the given boards, at
 * the backing scale of each viewport in scripts/lib/viewport.ts (the board's card width there, times its device pixel
 * ratio). `pnpm bench` times the sample only, in Node; the site also draws every frame (on the main thread, or in the
 * sample worker on an `OffscreenCanvas`), and a card whose draw costs more than its sample shows only here.
 * Runs `SQ.time` of scripts/lib/squares-page.ts (bundled by esbuild). A report, never fails on a timing.
 * `--split` cards (default `sq-ammann`) are also timed with the split fill of #434 (off on the site:
 * src/engine/renderer/canvasSplit.ts), and with `--sweep` each `--parts` card gets a sweep of split sizes (dots a fill;
 * slow, so CI leaves it out).
 *
 * `--gl` cards (default `sq-ammann`, #707 item 14) are also drawn through the WebGL2 dot renderer: its time (with the
 * dot list it reads, `toDots`) beside the Canvas draw, and its pixels against the Canvas fill and the CPU reference at
 * each viewport's scale (PNGs in `.snapshots/card-time/`). On a runner WebGL2 is SwiftShader, a software rasterizer.
 *
 * Cost: the timed frames start `--warm` s into each card, but only the last `--warm-frames` frames before them are
 * drawn as a warm-up (24 settle the JIT; with 12 the first board's p95 read high), `--gl-warm-frames` for WebGL2 (12
 * compile the shaders, and each GL frame costs three full draws). Drawing the whole 6 s re-measured the same thing.
 * The GL breakdown (draw alone, copy, plain and hook dots, about two more full draws a frame) runs on every
 * `--gl-every`-th timed frame. Each step's seconds go to the log; past 60% of the probe's deadline it warns, so the
 * probe's `secs` in scripts/ci/probe-list.ts gets updated before a slow runner hits the deadline.
 *
 *   npx tsx scripts/card-time-browser.ts [--boards squares,scenes] [--frames 48] [--warm 6] [--warm-frames 24] [--gl-warm-frames 12] [--gl-every 4] [--parts sq-ammann] [--split sq-ammann] [--gl sq-ammann] [--sweep]
 * Report → `.snapshots/card-time/report.json`, and a table in the job summary.
 */
import { execFileSync } from 'node:child_process'
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { launch } from './lib/cdp'
import { VIEWPORTS, boardGrid } from './lib/viewport'
import { boards } from '../src/widgets'
import { SPLIT_CHUNK } from '../src/engine/renderer/canvasSplit'

const argv = process.argv.slice(2)
const opt = (name: string, def: string) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : def }
const BOARDS = opt('boards', 'squares,scenes').split(','), FRAMES = +opt('frames', '48'), WARM = +opt('warm', '6'), WARM_FRAMES = +opt('warm-frames', '24'), GL_WARM_FRAMES = +opt('gl-warm-frames', '12'), GL_EVERY = +opt('gl-every', '4')
const SPLIT = new Set(opt('split', 'sq-ammann').split(',').filter(Boolean)), SWEEP = argv.includes('--sweep'), GL = opt('gl', 'sq-ammann').split(',').filter(Boolean)
const OUT = '.snapshots/card-time'
const t0 = performance.now(), steps: [string, number][] = []
let mark = t0
/** Seconds since the last step, logged and kept for the summary. */
const step = (name: string) => { const now = performance.now(), s = +((now - mark) / 1000).toFixed(1); mark = now; steps.push([name, s]); console.log(`  (${name}: ${s} s)`) }
mkdirSync(OUT, { recursive: true })
execFileSync('npx', ['esbuild', 'scripts/lib/squares-page.ts', '--bundle', '--format=iife', '--platform=browser', '--target=es2022', `--outfile=${OUT}/page.js`, '--log-level=warning'], { stdio: 'inherit', shell: true })
const html = resolve(OUT, 'page.html')
writeFileSync(html, `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><script>${readFileSync(join(OUT, 'page.js'), 'utf8').replace(/<\/script/gi, '<\\/script')}</script></body></html>`)

interface Time { id: string; scale: number; dots: number; sample: number; sample95: number; draw: number; draw95: number; split?: number; split95?: number; gl?: number; gl95?: number; conv?: number }
const p = await launch(900, 900, { testHooks: false })
step('bundle and launch')
const rows: (Time & { board: string; viewport: string })[] = []
try {
  await p.cdp('Page.navigate', { url: pathToFileURL(html).href })
  if (!await p.waitFor('!!window.SQ', 30000)) throw new Error('the timing page did not load')
  for (const id of BOARDS) {
    const b = boards.find(x => x.id === id)
    if (!b) { console.log(`no board ${id}`); continue }
    for (const v of VIEWPORTS) {
      const css = Math.round(boardGrid(b.density ?? 'standard', v).card)
      console.log(`\n${id} @${v.id}: card ${css} px at ${v.dpr}×, ${FRAMES} frames after ${WARM} s (ms: sample median / p95, draw median / p95${[...SPLIT].some(s => b.items.some(c => c.id === s)) ? ', split fill median / p95' : ''})`)
      for (const c of b.items.filter(c => c.animated)) {
        const r = await p.js<Time>(`SQ.time(${JSON.stringify(c.id)}, ${FRAMES}, ${WARM}, ${css}, ${v.dpr}, undefined, ${WARM_FRAMES})`, 300_000)
        const o = SPLIT.has(c.id) ? await p.js<Time>(`SQ.time(${JSON.stringify(c.id)}, ${FRAMES}, ${WARM}, ${css}, ${v.dpr}, ${SPLIT_CHUNK}, ${WARM_FRAMES})`, 300_000) : undefined
        rows.push({ ...r, split: o?.draw, split95: o?.draw95, board: id, viewport: v.id })
        console.log(`  ${r.id.padEnd(14)} ×${String(r.scale).padEnd(4)} ${String(r.dots).padStart(6)} dots  sample ${r.sample.toFixed(2).padStart(6)} / ${r.sample95.toFixed(2).padStart(6)}  draw ${r.draw.toFixed(2).padStart(7)} / ${r.draw95.toFixed(2).padStart(7)}${o ? `  split ${o.draw.toFixed(2).padStart(7)} / ${o.draw95.toFixed(2).padStart(7)}` : ''}`)
      }
      step(`${id} @${v.id}`)
    }
  }
  // `--parts id,id`: where each card's draw time goes, by dot kind (one frame at t = 10)
  for (const id of opt('parts', '').split(',').filter(Boolean)) for (const v of VIEWPORTS) {
    const b = boards.find(x => x.items.some(c => c.id === id)), css = Math.round(boardGrid(b?.density ?? 'standard', v).card)
    console.log(`\n${id} @${v.id} draw by dot kind: ${JSON.stringify(await p.js(`SQ.parts(${JSON.stringify(id)}, 10, ${css}, ${v.dpr})`, 300_000))}`)
    if (!SWEEP) continue
    const sweep: string[] = []
    for (const split of [0, 64, 128, 256, 512, 1024, 2048]) { const r = await p.js<Time>(`SQ.time(${JSON.stringify(id)}, ${FRAMES}, ${WARM}, ${css}, ${v.dpr}, ${split}, ${WARM_FRAMES})`, 300_000); sweep.push(`${split || 'one'} ${r.draw} / ${r.draw95}`) }
    console.log(`${id} @${v.id} draw by split size (dots a fill: median / p95 ms): ${sweep.join(', ')}`)
  }
  if (opt('parts', '')) step('parts')
  // `--gl`: the same frames through WebGL2, and its pixels against the Canvas fill (#707 item 14)
  const info = await p.js<{ webgl2: boolean; renderer?: string }>('SQ.info()')
  console.log(`\nWebGL2: ${JSON.stringify(info)}`)
  if (info.webgl2 && GL.length) {
    await p.js('SQ.loadGL()')
    for (const id of GL) for (const v of VIEWPORTS) {
      const b = boards.find(x => x.items.some(c => c.id === id)), css = Math.round(boardGrid(b?.density ?? 'standard', v).card)
      const t = await p.js<{ scale: number; conv: number; conv95: number; gl: number; gl95: number; render: number; copy: number; plain: number; nPlain: number; hook: number; nHook: number; fell: number }>(`SQ.glTime(${JSON.stringify(id)}, ${FRAMES}, ${WARM}, ${css}, ${v.dpr}, ${GL_WARM_FRAMES}, ${GL_EVERY})`, 300_000)
      step(`${id} @${v.id} webgl time`)
      const px = await p.js<{ scale: number; px: number; drawn: boolean; glCanvas: Record<string, number>; canvasRef: Record<string, number>; glRef: Record<string, number>; png: Record<string, string> }>(`SQ.glPixels(${JSON.stringify(id)}, [0, 1.3, 4.2], ${t.scale})`, 300_000)
      for (const [k, url] of Object.entries(px.png)) writeFileSync(join(OUT, `${id}-${v.id}-${k}.png`), Buffer.from(url.split(',')[1], 'base64'))
      const row = rows.find(r => r.id === id && r.viewport === v.id)
      if (row) Object.assign(row, { gl: t.gl, gl95: t.gl95, conv: t.conv })
      const f = (d: Record<string, number>) => `${d.changed} px differ, ${d.over3} by > 3, ${d.over16} by > 16, max ${d.max}, mean ${d.mean}`
      console.log(`  ${id} @${v.id} ×${t.scale} webgl: toDots ${t.conv} / ${t.conv95}  draw ${t.gl} / ${t.gl95} ms${t.fell ? `, ${t.fell} frames fell back to Canvas` : ''}`)
      step(`${id} @${v.id} webgl pixels`)
      console.log(`    medians (every ${GL_EVERY}th frame): GL draw alone ${t.render}, copy into the 2D canvas ${t.copy}; ${t.nPlain} plain dots alone ${t.plain}, ${t.nHook} joined and turned cells alone ${t.hook} ms`)
      console.log(`    pixels over 3 frames (${px.px} px${px.drawn ? '' : ', GL refused a frame'}): webgl vs canvas ${f(px.glCanvas)}`)
      console.log(`    against the CPU reference: canvas ${f(px.canvasRef)} | webgl ${f(px.glRef)}`)
    }
  }
  // what draws the canvas here: chrome://gpu's feature status (a runner has no GPU: software, or SwiftShader for WebGL)
  await p.cdp('Page.navigate', { url: 'chrome://gpu' })
  const text = `(document.querySelector('info-view')?.shadowRoot?.textContent ?? document.body?.innerText ?? '')`
  await p.waitFor(`/Canvas/.test(${text})`, 15000)
  const gpu = String(await p.js(`${text}.replace(/\\s+/g, ' ')`).catch(() => ''))
  console.log(`\nchrome://gpu: ${['Canvas', 'Rasterization', 'WebGL2', 'GL_RENDERER'].map(k => gpu.match(new RegExp(`${k}:? ?[^:]{0,60}`))?.[0] ?? `${k} ?`).join(' | ')}`)
  if (p.logs.length) console.log(p.logs.slice(0, 6).join('\n'))
  step('chrome://gpu')
} finally { await p.close() }
// how close this run came to the deadline scripts/ci/probes.ts gives it (its `secs` × 3 + 30)
const total = +((performance.now() - t0) / 1000).toFixed(1), deadline = Number(process.env.DOT_PROBE_DEADLINE_S) || 0
const slowest = [...steps].sort((a, b) => b[1] - a[1])[0]
const timing = `card-time took ${total} s${deadline ? ` of its ${deadline} s deadline` : ''}; slowest step ${slowest[0]} (${slowest[1]} s)`
console.log(`\n${timing}`)
if (deadline && total > deadline * 0.6) console.log(`::warning title=card-time near its deadline::${timing}. Trim the probe or update its secs in scripts/ci/probe-list.ts.`)
writeFileSync(join(OUT, 'report.json'), JSON.stringify({ frames: FRAMES, warm: WARM, rows }, null, 1))
const md = ['| board | viewport | card | scale | sample (ms) | draw (ms) | draw p95 (ms) | split fill (ms) | split fill p95 (ms) | WebGL2 (ms) | WebGL2 p95 (ms) |', '| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |', ...rows.map(r => `| ${r.board} | ${r.viewport} | \`${r.id}\` | ${r.scale} | ${r.sample} | ${r.draw} | ${r.draw95} | ${r.split ?? ''} | ${r.split95 ?? ''} | ${r.gl === undefined ? '' : `${r.gl} (+${r.conv} toDots)`} | ${r.gl95 ?? ''} |`)]
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### Card frame cost in Chrome (#416)\n\n${md.join('\n')}\n\n${timing}: ${steps.map(([k, v]) => `${k} ${v} s`).join(', ')}\n`)
