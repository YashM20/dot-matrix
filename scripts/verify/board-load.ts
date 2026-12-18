/**
 * What a board chunk does when it loads (#794): the live sweep's slowest board pages each spent 20 ms of a runner's
 * main thread evaluating their board's chunk, at 4x CPU in Lighthouse's count about 80 ms in one task. Two causes are
 * pinned here, one check each:
 *   - SQUARES drew the mirror's test portrait and imported it from the MIRROR board, so /squares/ and every
 *     /widget/sq-* page also loaded and ran the mirror board's chunk. The portrait lives in its own module now.
 *   - MIRROR's Hand Pond built its hand mask, and LEVELS' LOCK-ON its whole city, when the module loaded. Both build
 *     on their first draw now, so a page where the card draws in the worker or not at all never pays for it.
 * Run alone: `pnpm exec tsx scripts/verify/board-load.ts`.
 */
import { readFileSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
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

/** A fresh instance of a module (its own copy of every module-level value), as a page that just loaded it has. */
const fresh = <T>(file: string): Promise<T> => import(`${pathToFileURL(resolve(BOARDS, file)).href}?fresh=${Date.now()}`) as Promise<T>

export async function boardLoadChecks(assert: Assert) {
  // SQUARES reaches the portrait, not the MIRROR board
  {
    const mods = reach(resolve(BOARDS, 'squares.ts'))
    const mirror = [...mods].filter(f => /[\\/]mirror(-pond(-rest)?)?\.ts$/.test(f))
    assert('board-load: SQUARES loads the portrait without the MIRROR board', mods.has(resolve(BOARDS, 'mirror-portrait.ts')) && !mirror.length, mirror.map(f => relative(BOARDS, f)).join(', '))
  }
  // Hand Pond's hand: nothing built at load, built by the first draw
  {
    const rest = await fresh<typeof import('../../src/widgets/boards/mirror-pond-rest')>('mirror-pond-rest.ts')
    const atLoad = rest.restBuilt()
    const hand = rest.restProbe()
    assert('board-load: mirror-pond builds its hand on first use, not at load', !atLoad && rest.restBuilt() && hand.handTiles.length > 0 && hand.outline.some(Boolean), `at load ${atLoad}, tiles ${hand.handTiles.length}`)
  }
  // LOCK-ON's city: nothing built at load, built by the first bake
  {
    const city = await fresh<typeof import('../../src/widgets/boards/levels-hud-city')>('levels-hud-city.ts')
    const atLoad = city.cityBuilt(), out = new Float32Array(48 * 48)
    city.bakeCity({ x: 40, y: 40, scale: .6, alt: 40 }, 3, 48, 72, 72, 70, out)
    assert('board-load: LOCK-ON builds its city on the first bake, not at load', !atLoad && city.cityBuilt() && out.some(v => v > 0), `at load ${atLoad}`)
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { assert, done } = checker('board-load')
  await boardLoadChecks(assert)
  done('board-load checks pass')
}
