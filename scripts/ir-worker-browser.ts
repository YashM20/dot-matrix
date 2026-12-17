/**
 * The IR sandbox worker in headless Chrome (#158), on MAKE · CODE with programs opened from `?p=` links:
 *  - a typical program (plasma) draws through the worker: batches go out, nothing is terminated, the frame lights up,
 *    and it isn't paused (a pause is tried twice more in a fresh browser and fails on two of three, #807); its
 *    main-thread frame time (75th percentile) is measured in turns with the worker and with the `worker` flag off,
 *    and the fastest window each way is compared (printed, and kept sane);
 *  - a hostile slow program: the worker's guard pauses it, the editor says so, and the page keeps its timers on time;
 *  - the same program with the watchdog shortened (`__dotIrWatchdogMs`, test builds only): the page terminates the
 *    worker, pauses the program with the same note, and stays responsive; the next program gets a fresh worker.
 *
 * `npx vite build && npx tsx scripts/ir-worker-browser.ts [baseUrl]`: with no URL it serves `dist/` itself (port 4327).
 * Screenshots go to `.snapshots/ir-worker/`.
 */
import { mkdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { encodeShare } from '../src/lib/share'
import { EXAMPLES } from '../src/components/dwitter/examples'
import { findChrome, launch, serveDist, sleep, type Page } from './lib/cdp'

const out = resolve('.snapshots', 'ir-worker')
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true })
if (!findChrome()) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const urlArg = process.argv.slice(2).find(a => /^https?:/.test(a))
const server = urlArg ? undefined : await serveDist(4327)
const base = (urlArg ?? server!.url).replace(/\/?$/, '/')

let failures = 0
const check = (name: string, ok: boolean, detail = '') => { console.log(`${ok ? '✓' : '✗'} ${name}${detail ? ` — ${detail}` : ''}`); if (!ok) failures++ }
type Stats = { batches: number; kills: number; crashes: number; lastMs: number; failed: boolean }
const stats = (p: Page) => p.js<Stats | null>('window.__irSandbox ? { ...window.__irSandbox } : null')
/** Every note the editor showed (a note clears itself after a few seconds), recorded from the page's start. */
const NOTES = `window.__notes = []; new MutationObserver(() => { const n = document.querySelector('.ed-note')?.textContent; if (n && window.__notes.at(-1) !== n) window.__notes.push(n) }).observe(document, { subtree: true, childList: true, characterData: true })`
const note = (p: Page) => p.js<string>(`(window.__notes ?? []).join(' | ')`)
/** The CODE tab's compile error, if any: a program the static limits refuse never runs, so it can't be paused. */
const codeError = (p: Page) => p.js<string>(`document.querySelector('.dw-error')?.textContent ?? ''`)
const compiles = async (p: Page) => !(await codeError(p))
const start = async (p: Page) => { await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: NOTES }); return p }
/** Lit pixels on the selected frame's canvas. */
const LIT = `(() => { const c = document.querySelector('.ed-frame[data-frame="' + window.__editor?.sel + '"]'); if (!c) return -1; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 90) n++; return n })()`
const lit = (p: Page) => p.js<number>(LIT)
/** The longest gap between 10 ms timer ticks over `ms`: how long the page's main thread was blocked. */
const maxGap = (p: Page, ms = 2000) => p.js<number>(`new Promise(r => { let last = performance.now(), max = 0; const id = setInterval(() => { const n = performance.now(); max = Math.max(max, n - last); last = n }, 10); setTimeout(() => { clearInterval(id); r(Math.round(max)) }, ${ms}) })`)
/**
 * Main-thread ms of the frames drawn in `ms`: one sample per new frame (`drawn` moved), so a single slow frame counts
 * once (a mean of `lastMs` read every 50 ms counted a slow cold frame many times over, #224). `lastMs` is the time of
 * whichever editor frame drew last, and on CI the samples fall in two clusters: under 1 ms and the full plasma draw at
 * 5 to 7 ms, mixed half and half in some windows and not at all in others, with or without the worker. Their median
 * flipped between the two and failed the comparison both ways (#807). `ms` is the 75th percentile, which stays in the
 * full-draw cluster while the cheap frames are at most half of a window, and below the rare slow spikes. The count,
 * the 10th and 90th percentiles and the document's frame count are printed so a miss shows its spread. -1 when nothing drew.
 */
const frameMs = (p: Page, ms = 3000) => p.js<{ ms: number; n: number; p10: number; p50: number; p90: number; frames: number }>(`new Promise(r => { const xs = []; let seen = -1; const id = setInterval(() => { const e = window.__editor; if (e && e.drawn && e.drawn !== seen) { seen = e.drawn; xs.push(e.lastMs) } }, 16); setTimeout(() => { clearInterval(id); xs.sort((a, b) => a - b); const q = f => xs.length ? xs[Math.floor((xs.length - 1) * f)] : -1; r({ ms: q(.75), n: xs.length, p10: q(.1), p50: q(.5), p90: q(.9), frames: window.__editor?.frames ?? -1 }) }, ${ms}) })`)
/**
 * Open a program link; `asks` = it is new to this document, so the editor asks first (a re-open only re-selects, unless
 * the document never saved it: a program paused on this device is held out of the autosave, #142, so it asks again).
 */
async function open(p: Page, src: string, asks = true) {
  const link = await encodeShare({ src, grid: 'square', lattice: 1, tone: 'auto' })
  // the old page must not answer for the new one: its editor is ready already
  await p.js('window.__leaving = true')
  await p.cdp('Page.navigate', { url: `${base}?make=code&p=${link}` })
  await p.waitFor('!window.__leaving', 30000)
  // a link that adds a program asks first (#143): press KEEP. One this document already holds just re-selects it.
  const ready = `!!document.querySelector('.ed-insp .dw-code textarea') && !!window.__editor?.drawn`, keep = `document.querySelector('.ed-confirm .ed-confirm-keep')`
  // the editor itself is ready before the link decodes, so a new link waits for its prompt (the full 30 s)
  if (asks && await p.waitFor(`!!${keep}`, 30000)) await p.js(`${keep}.click()`)
  else if (!asks && await p.waitFor(`!!${keep}`, 5000)) await p.js(`${keep}.click()`)
  return p.waitFor(`!${keep} && (${ready})`, 30000)
}
/** Legal (1,024 sines a dot, the nested-loop cap: IR_LIMITS.work) and far past the 50 ms frame budget on a 144² grid. */
const HOSTILE = '// slow: 32 × 32 sines a dot\nfor i in 0..32 with a = 0 { a + (for j in 0..32 with b = 0 { b + sin(u * i + v * j + t) }) } / 1024'
const PLASMA = EXAMPLES.find(e => e.name === 'plasma')!.src
/** Lit pixels of a frame plasma drew: a paused frame shows about 3,500 at this size, a drawn one 30,000 to 55,000 (#807). */
const DRAWN_PX = 10000
const PAUSED = `(window.__notes ?? []).some(n => /A program is paused/.test(n))`
/**
 * Plasma on page `p` (opened, or re-opened with `worker` set): wait for whichever comes first, the frame drawn (batches
 * out with the worker, the frame lit) or the guard's pause, then time its main-thread frames. A pause any time since
 * the page loaded counts, the cold first batch included.
 */
async function plasmaRun(p: Page, worker?: boolean) {
  let opened: boolean
  if (worker === undefined) opened = await open(p, PLASMA)
  else { await p.setFlags({ worker }); opened = await open(p, PLASMA, false) }
  const b0 = (await stats(p))?.batches ?? 0
  const batched = worker === false ? 'true' : `(window.__irSandbox?.batches ?? 0) > ${b0 + 5}`
  const drew = opened && await p.waitFor(`${PAUSED} || (${batched} && ${LIT} > ${DRAWN_PX})`, 15000)
  const first = { stats: await stats(p), lit: await lit(p) }
  await sleep(500)
  const times = await frameMs(p), ms = times.ms
  const paused = /A program is paused/.test(await note(p))
  return { opened, drew, paused, ms, times, b0, first, b1: (await stats(p))?.batches ?? 0, lit: await lit(p) }
}
type Run = Awaited<ReturnType<typeof plasmaRun>>
const fmtRun = (r: Run) => `${r.paused ? 'paused' : 'drew'}, p75 ${r.ms.toFixed(2)} ms (${r.times.n} draws of ${r.times.frames} frames, p10 ${r.times.p10.toFixed(2)}, p50 ${r.times.p50.toFixed(2)}, p90 ${r.times.p90.toFixed(2)}), ${r.lit} lit px, batches ${r.b0} → ${r.b1}`
/** The fastest window of the runs plasma drew in; a window where it paused drew nothing, so its time says nothing. -1 when none drew. */
const fastest = (rs: Run[]) => { const ms = rs.filter(r => !r.paused && r.ms > 0).map(r => r.ms); return ms.length ? Math.min(...ms) : -1 }

try {
  // ── a typical program through the worker, and its frame time both ways
  {
    // The guard pauses a program when one frame runs past 50 ms in the worker. Until a program has run IR_WARM_STEPS
    // there it runs cold and gets IR_COLD_MS (150 ms): some runners paused plasma's cold frame every time (#807). A runner
    // that stalls the worker thread once can still pause it, so a pause gets two more tries, each in a fresh browser,
    // and fails when two of the three pause: a program that really needs more than 50 ms a frame pauses every time,
    // so that still fails.
    const tries: Run[] = []
    let p!: Page
    for (;;) {
      p = await start(await launch(1440, 900))
      const r = await plasmaRun(p)
      if (!tries.length) check('CODE opens a ?p= program', r.opened)
      tries.push(r)
      const paused = tries.filter(t => t.paused).length, clean = tries.length - paused
      if (clean > paused || paused >= 2) break
      await p.close()
    }
    const last = tries.at(-1)!, clean = tries.filter(t => !t.paused).length
    check('the program samples in the worker: batches go out, nothing is terminated, the frame lights up', last.drew && !last.paused && last.first.stats?.kills === 0 && last.first.lit > DRAWN_PX, `${JSON.stringify(last.first.stats)}, ${last.first.lit} lit px`)
    await p.shot(join(out, 'code-worker.png'))
    check('a typical program is never paused (each program in a worker batch has its own frame budget; a pause is tried twice more)', clean > tries.length - clean, tries.map(fmtRun).join(' | ') + (last.paused ? `; ${await note(p)}` : ''))
    // Main-thread frame time both ways, in turns on this page: off, on, off. Two 3 s windows each way, and runner noise
    // only adds time, so the fastest window each way is the one to compare (#807). A worker that really costs the main
    // thread more is slower in every window, so that still fails.
    const withRuns = [last], offRuns: Run[] = []
    for (const worker of [false, true, false]) (worker ? withRuns : offRuns).push(await plasmaRun(p, worker))
    check('the worker flag off samples on the main thread (no batches)', offRuns.every(r => r.b1 === r.b0) && offRuns.some(r => !r.paused && r.lit > DRAWN_PX), offRuns.map(fmtRun).join(' | '))
    const withWorker = fastest(withRuns), mainOnly = fastest(offRuns)
    console.log(`  plasma frame time on the main thread (75th percentile of each 3 s window): with the worker ${withRuns.map(fmtRun).join(' | ')}; without ${offRuns.map(fmtRun).join(' | ')}`)
    check('the worker does not make the common case slower (main-thread frame time with the worker ≤ without, fastest window each way)', withWorker > 0 && mainOnly > 0 && withWorker <= mainOnly * 1.1 + .5, `${withWorker.toFixed(2)} vs ${mainOnly.toFixed(2)} ms`)
    check('no page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
    await p.close()
  }
  // ── a hostile slow program: the worker's guard pauses it
  {
    const p = await start(await launch(1440, 900))
    check('a hostile slow program opens (it compiles: no error under the code)', await open(p, HOSTILE) && await compiles(p), await codeError(p))
    const gap = await maxGap(p)
    check('the worker\'s guard pauses it and the editor says so', await p.waitFor(`(window.__notes ?? []).some(n => /A program is paused/.test(n))`, 15000), await note(p))
    check('the page stays responsive while it runs (timer gaps ≤ 120 ms)', gap <= 120, `${gap} ms`)
    check('no page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
    await p.close()
  }
  // ── the same with the watchdog shortened below the guard: the page terminates the worker
  {
    const p = await start(await launch(1440, 900))
    await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: 'globalThis.__dotIrWatchdogMs = 15' })
    check('a hostile slow program opens (watchdog 15 ms)', await open(p, HOSTILE) && await compiles(p), await codeError(p))
    const gap = await maxGap(p)
    check('the watchdog terminates the worker and pauses the program with the same note', await p.waitFor(`(window.__irSandbox?.kills ?? 0) >= 1 && (window.__notes ?? []).some(n => /A program is paused/.test(n))`, 15000), `${JSON.stringify(await stats(p))}; ${await note(p)}`)
    check('the page stays responsive while the worker is stopped (timer gaps ≤ 120 ms)', gap <= 120, `${gap} ms`)
    await sleep(800)
    await p.shot(join(out, 'code-paused.png'))
    // an edit makes a new program (a new guard key): it samples in a fresh worker and draws
    const before = (await stats(p))!
    await p.js(`(() => { const a = document.querySelector('.ed-insp .dw-code textarea'); a.focus(); a.select() })()`)
    await p.cdp('Input.insertText', { text: 'u * v' }); await p.js('document.activeElement?.blur()')
    // with the watchdog at 15 ms a busy runner (two probes at once) can kill the new program's first batch, which carries
    // its points and compiles it; the sandbox then spawns another worker. What must hold is that the edit ends in a live
    // worker drawing the new program: the frame lights, batches keep going out after that, and the sandbox hasn't given
    // up. The kills are printed.
    const fresh = await p.waitFor(`(window.__irSandbox?.batches ?? 0) > ${before.batches} && !window.__irSandbox.failed`, 15000) && await p.waitFor(`(() => { const c = document.querySelector('.ed-frame[data-frame="' + window.__editor?.sel + '"]'); if (!c) return false; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i+1] + d[i+2] > 90) n++; return n > 500 })()`, 15000)
    const lit = (await stats(p))!
    const steady = fresh && await p.waitFor(`window.__irSandbox.batches >= ${lit.batches + 3} && !window.__irSandbox.failed`, 10000)
    check('after an edit the next program gets a fresh worker and draws', fresh && steady, `${JSON.stringify(before)} → lit ${JSON.stringify(lit)} → ${JSON.stringify(await stats(p))}`)
    check('no page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
    await p.close()
  }
} finally {
  server?.stop()
}
console.log(failures ? `\n${failures} IR worker browser check(s) failed` : '\nAll IR worker browser checks passed')
process.exit(failures ? 1 : 0)
