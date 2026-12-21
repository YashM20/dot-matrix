/**
 * What a board does when its chunk loads and before its first draw (#794). The live sweep's slowest board pages each
 * spent 20 ms of a runner's main thread evaluating their board's chunk, at 4x CPU in Lighthouse's count about 80 ms in
 * one task. Pinned here, one check each:
 *   - SQUARES drew the mirror's test portrait and imported it from the MIRROR board, so /squares/ and every
 *     /widget/sq-* page also loaded and ran the mirror board's chunk. The portrait lives in its own module now.
 *   - MIRROR's Hand Pond built its hand mask, and LEVELS' LOCK-ON its whole city, when the module loaded. Both build
 *     on their first draw now, so a page where the card draws in the worker or not at all never pays for it.
 *   - PHYSICS' world cards stepped their whole lead-in (up to 4 s of steps) in the first draw: FLAG's cloth was a
 *     176 ms task at 4x when it came up in ALL's search. They warm up in slices first now (`prepare`), and the first
 *     draw after it steps nothing and shows the frame a cold draw shows.
 * Run alone: `pnpm exec tsx scripts/verify/board-load.ts`.
 */
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { sampleLayers } from '../../src/engine/sampler/gridSampler'
import { dot480 } from '../../src/engine/theme/tokens'
import type { World } from '../../src/engine/physics'
import { withChrome } from '../../src/widgets/chrome'
import type { WidgetPreset } from '../../src/widgets/types'
import { checker, type Assert } from '../lib/check'

const BOARDS = resolve('src/widgets/boards')

/** Every module a file reaches through relative value imports (type-only imports load nothing). */
function reach(file: string, seen = new Set<string>()): Set<string> {
  if (seen.has(file)) return seen
  seen.add(file)
  const src = readFileSync(file, 'utf8')
  for (const m of src.matchAll(/^\s*(import|export)\s+(type\s+)?[^'"]*?from\s+'(\.[^']+)'/gm)) {
    if (m[2]) continue
    const base = resolve(dirname(file), m[3])
    const next = [`${base}.ts`, `${base}.tsx`, resolve(base, 'index.ts')].find(f => { try { readFileSync(f); return true } catch { return false } })
    if (next) reach(next, seen)
  }
  return seen
}

let loads = 0
/** Fresh instances of a module (each its own copy of every module-level value), as a page that just loaded it has.
 *  Each import names its file, so the verify scan (scripts/lib/import-graph.ts) can follow it, and a counter, not the
 *  clock, keeps two loads in one millisecond apart. */
const FRESH = {
  'mirror-pond-rest': () => import(`../../src/widgets/boards/mirror-pond-rest.ts?fresh=${++loads}`),
  'levels-hud-city': () => import(`../../src/widgets/boards/levels-hud-city.ts?fresh=${++loads}`),
  'physics-flag': () => import(`../../src/widgets/boards/physics-flag.ts?fresh=${++loads}`),
  'physics-ink': () => import(`../../src/widgets/boards/physics-ink.ts?fresh=${++loads}`),
  'physics-pit': () => import(`../../src/widgets/boards/physics-pit.ts?fresh=${++loads}`),
  'physics-splash': () => import(`../../src/widgets/boards/physics-splash.ts?fresh=${++loads}`),
}
const fresh = <T>(name: keyof typeof FRESH): Promise<T> => FRESH[name]() as Promise<T>

export async function boardLoadChecks(assert: Assert) {
  // SQUARES reaches the portrait, not the MIRROR board
  {
    const mods = reach(resolve(BOARDS, 'squares.ts'))
    const mirror = [...mods].filter(f => /[\\/]mirror(-pond(-rest)?)?\.ts$/.test(f))
    assert('board-load: SQUARES loads the portrait without the MIRROR board', mods.has(resolve(BOARDS, 'mirror-portrait.ts')) && !mirror.length, mirror.map(f => relative(BOARDS, f)).join(', '))
  }
  // Hand Pond's hand: nothing built at load, built by the first draw
  {
    const rest = await fresh<typeof import('../../src/widgets/boards/mirror-pond-rest')>('mirror-pond-rest')
    const atLoad = rest.restBuilt()
    const hand = rest.restProbe()
    assert('board-load: mirror-pond builds its hand on first use, not at load', !atLoad && rest.restBuilt() && hand.handTiles.length > 0 && hand.outline.some(Boolean), `at load ${atLoad}, tiles ${hand.handTiles.length}`)
  }
  // LOCK-ON's city: nothing built at load, built by the first bake
  {
    const city = await fresh<typeof import('../../src/widgets/boards/levels-hud-city')>('levels-hud-city')
    const atLoad = city.cityBuilt(), out = new Float32Array(48 * 48)
    city.bakeCity({ x: 40, y: 40, scale: .6, alt: 40 }, 3, 48, 72, 72, 70, out)
    assert('board-load: LOCK-ON builds its city on the first bake, not at load', !atLoad && city.cityBuilt() && out.some(v => v > 0), `at load ${atLoad}`)
  }
  // PHYSICS: the lead-in in slices before the first draw; that draw then steps nothing and matches a cold one
  {
    const bad: string[] = [], said: string[] = []
    for (const [file, world, card] of [['physics-flag', 'flagWorld', 'physicsFlag'], ['physics-ink', 'inkWorld', 'physicsInk'], ['physics-pit', 'pitWorld', 'physicsPit'], ['physics-splash', 'splashWorld', 'physicsSplash']] as const) {
      const warm = await fresh<Record<string, unknown>>(file), cold = await fresh<Record<string, unknown>>(file)
      const p = warm[card] as WidgetPreset, w = warm[world] as World, c = cold[card] as WidgetPreset
      const run = p.prepare?.({ ...p.defaults }, false) as { step?: () => boolean } | undefined
      let slices = 0
      while (run?.step && slices < 2000) { slices++; if (!run.step()) break }
      const before = w.sim.head.n, ctx = { t: 0, data: { ...p.defaults } }
      const a = sampleLayers(withChrome(p)(ctx), p.grid, p.style, dot480), stepped = w.sim.head.n - before
      const b = sampleLayers(withChrome(c)({ t: 0, data: { ...c.defaults } }), c.grid, c.style, dot480)
      const same = a.length === b.length && a.every((d, i) => d.x === b[i].x && d.y === b[i].y && d.r === b[i].r && d.color === b[i].color && d.opacity === b[i].opacity)
      said.push(`${p.id} ${slices} slices`)
      if (slices < (p.id === 'phys-flag' ? 2 : 1) || stepped || !same || p.prepare?.({ ...p.defaults }, false) !== undefined) bad.push(`${p.id}: slices ${slices}, first draw stepped ${stepped}, same ${same}`)
    }
    assert('board-load: PHYSICS world cards warm up in slices and their first draw steps nothing', !bad.length, bad.join('; ') || said.join(', '))
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { assert, done } = checker('board-load')
  await boardLoadChecks(assert)
  done('board-load checks pass')
}
