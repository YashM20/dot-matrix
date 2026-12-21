/**
 * Game cards in the sampling worker (#707): LEVELS' STACK, LANDER and LOCK-ON and ARCADE's KNOCK, HOPLINE, POISE and
 * PINBALL used to throw in the worker, so every board drew their idle attract loop on the main thread (LANDER about
 * 8 ms a frame at 30 fps in CI's Chrome, PINBALL a table at 60 fps). Now the worker draws the attract loop while nobody
 * plays and no best is stored.
 *
 * Checks:
 *  - the worker's copy (a child process with `WorkerGlobalScope` set before any card module loads, since the flag is
 *    read once per module) draws the attract frames the main thread draws, dot for dot, and throws on none;
 *  - each card goes to the worker while idle (`localState()` false, a worker id), and stays on the main thread once
 *    a game starts (a press) or while a best score is stored, which the worker can't read;
 *  - the worker build's ARCADE stub holds every card, numbered as the board does (PINBALL draws its number itself).
 *
 *   tsx scripts/verify/game-worker.ts
 */
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import type { Assert } from '../lib/check'
import type { WidgetPreset } from '../../src/widgets/types'

const FILE = fileURLToPath(import.meta.url)
const IDS = ['lv-stack', 'lv-lander', 'lv-lock', 'arc-knock', 'arc-hopline', 'arc-poise', 'arc-pinball']
/** Attract times (s), increasing: one late in every loop (the loops run 15 to 24 s; PINBALL's 15 s loop wraps at 15.6). */
const TIMES = [.4, 3.25, 7.9, 11, 15.6, 23.9]
type Hashes = Record<string, string[]>

async function cards(): Promise<WidgetPreset[]> {
  const [{ lvStack }, { lvLander }, { lvLock }, { arcadeBoard }] = await Promise.all([
    import('../../src/widgets/boards/levels-stack'), import('../../src/widgets/boards/levels-lander'),
    import('../../src/widgets/boards/levels-hud'),
    // the worker build resolves `./arcade.ts` to its stub (vite.config.ts `mainThreadOnly`)
    process.argv.includes('--child') ? import('../../src/widgets/boards/arcade-worker-stub') : import('../../src/widgets/boards/arcade'),
  ])
  return [lvStack, lvLander, lvLock, ...arcadeBoard].filter(p => IDS.includes(p.id))
}

/** Each card's attract frames, hashed: a fresh card state, the card's defaults, no input. */
async function attractHashes(): Promise<Hashes> {
  const [{ sampleLayers }, { dot480 }, { withChrome }, { fnv1a, legacyKey }] = await Promise.all([
    import('../../src/engine/sampler/gridSampler'), import('../../src/engine/theme/tokens'), import('../../src/widgets/types'), import('../lib/goldenKey'),
  ])
  const out: Hashes = {}
  for (const p of await cards()) {
    const layers = withChrome(p)
    out[p.id] = TIMES.map((t, k) => {
      try { return String(fnv1a(sampleLayers(layers({ t, frame: k, data: { ...p.defaults }, grid: p.grid }), p.grid, p.style, dot480).map(legacyKey).join(';'))) }
      catch (e) { return `throws: ${(e as Error).message}` }
    })
    out[p.id].push(`label ${p.label ?? ''}`)
  }
  return out
}

function workerRun(): Promise<Hashes> {
  return new Promise((resolve, reject) => {
    const proc = spawn(process.execPath, ['--import', 'tsx', FILE, '--child'], { stdio: ['ignore', 'pipe', 'inherit'] })
    let text = ''
    proc.stdout.on('data', (b: Buffer) => { text += b.toString() })
    proc.on('error', reject)
    proc.on('close', code => {
      try { resolve(JSON.parse(text.trim().split('\n').pop() ?? '')) } catch { reject(new Error(`game-worker child exited ${code}: ${text.slice(-300)}`)) }
    })
  })
}

export async function gameWorkerChecks(assert: Assert) {
  const worker = await workerRun()
  const main = await attractHashes()
  const bad = IDS.filter(id => JSON.stringify(main[id]) !== JSON.stringify(worker[id]))
  const threw = IDS.filter(id => worker[id]?.some(h => h.startsWith('throws')))
  assert('game worker: the worker draws the attract loop of STACK, LANDER, LOCK-ON, KNOCK, HOPLINE, POISE and PINBALL as the main thread does (#707)',
    !bad.length && !threw.length && IDS.every(id => worker[id]), `differ ${bad.join(', ') || 'none'}; throw ${threw.join(', ') || 'none'}; missing ${IDS.filter(id => !worker[id]).join(', ') || 'none'}`)
  const { arcadeBoard: board } = await import('../../src/widgets/boards/arcade')
  const { arcadeBoard: stub } = await import('../../src/widgets/boards/arcade-worker-stub')
  const numbers = (b: WidgetPreset[]) => b.map(p => `${p.id} ${p.number}`).join(', ')
  assert('game worker: the worker build\'s ARCADE stub holds every ARCADE card, numbered as on the board (#707)', numbers(stub) === numbers(board), `${numbers(stub)} vs ${numbers(board)}`)

  // which thread draws: the worker while idle, the main thread once a game starts or a best is stored
  const { registerPresets, workerIds } = await import('../../src/widgets/registry')
  const { withChrome } = await import('../../src/widgets/types')
  const { resetLock } = await import('../../src/widgets/boards/levels-hud')
  const { saveBest, forgetBests } = await import('../../src/widgets/boards/arcade-kit')
  const sessions = {
    'lv-stack': (await import('../../src/widgets/boards/levels-stack')).stackSession, 'lv-lander': (await import('../../src/widgets/boards/levels-lander')).landerSession,
    'arc-knock': (await import('../../src/widgets/boards/arcade-knock')).knockSession, 'arc-hopline': (await import('../../src/widgets/boards/arcade-hopline')).hoplineSession,
    'arc-poise': (await import('../../src/widgets/boards/arcade-poise')).poiseSession,
    'arc-pinball': { reset: (await import('../../src/widgets/boards/arcade-pinball')).resetPinball },
  } as Record<string, { reset(): void } | undefined>
  const ps = await cards()
  registerPresets(ps)
  const wrong: string[] = []
  for (const p of ps) {
    sessions[p.id]?.reset(); resetLock()
    if (workerIds.get(withChrome(p)) !== p.id) wrong.push(`${p.id}: no worker id`)
    if (p.localState?.() !== false) wrong.push(`${p.id}: idle stays on the main thread`)
    // a press: the attract frame first, then the first control's data going up (a key, a stepper tap, the aim pad)
    const key = p.controls?.[0]?.key ?? ''
    p.layers({ t: 30, frame: 1, data: { ...p.defaults }, grid: p.grid })
    p.layers({ t: 30.05, frame: 2, data: { ...p.defaults, [key]: 1 }, grid: p.grid })
    if (p.localState?.() !== true) wrong.push(`${p.id}: a game in play goes to the worker`)
    sessions[p.id]?.reset(); resetLock()
  }
  // a stored best: the worker draws best 0, so the card stays here (localStorage is absent in Node: the best is kept in memory)
  saveBest('stack', 5)
  if (ps.find(p => p.id === 'lv-stack')?.localState?.() !== true) wrong.push('lv-stack: a stored best goes to the worker')
  saveBest('pinball', 5)
  if (ps.find(p => p.id === 'arc-pinball')?.localState?.() !== true) wrong.push('arc-pinball: a stored best goes to the worker')
  // the bests were kept in memory only: drop them, so the next group in this process starts with none (#857)
  forgetBests()
  assert('game worker: idle game cards go to the worker; a game in play or a stored best stays on the main thread (#707)', !wrong.length, wrong.join('; ') || `${ps.length} cards`)
}

if (process.argv.includes('--child')) {
  ;(globalThis as { WorkerGlobalScope?: unknown }).WorkerGlobalScope = function WorkerGlobalScope() {}
  console.log(JSON.stringify(await attractHashes()))
} else if (/verify[\\/]game-worker\.ts$/.test(process.argv[1] ?? '')) {
  const { checker } = await import('../lib/check')
  const { assert, done } = checker('game worker')
  await gameWorkerChecks(assert)
  done('game worker checks passed')
}
