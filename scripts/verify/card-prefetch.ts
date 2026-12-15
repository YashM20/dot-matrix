/**
 * Prefetch on a card (#752, src/site/prefetch.ts), the parts that need no browser:
 *  - `thrifty`: Save-Data, 2g and slow-2g load nothing on a guess; 3g, 4g and a browser that says nothing do;
 *  - `capped`: at most two loads in flight, a key once while it waits or loads, the oldest waiting load drops past four,
 *    and a finished or failed load lets the next one start;
 *  - the module reads nothing from the URL (AGENTS.md: never prefetch from the URL).
 * The browser half is the card-open probe (scripts/site/card-open.ts): a rest on a card fetches the card page before
 * the tap, and loading `/` fetches none.
 * On its own: `npx tsx scripts/verify/card-prefetch.ts`.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'
import { capped, MAX_LIVE, MAX_WAITING, thrifty } from '../../src/site/prefetch'

const tick = () => new Promise(r => setTimeout(r, 0))

export async function cardPrefetchChecks(assert: Assert) {
  assert('card prefetch: Save-Data skips', thrifty({ saveData: true, effectiveType: '4g' }))
  assert('card prefetch: 2g and slow-2g skip', thrifty({ effectiveType: '2g' }) && thrifty({ effectiveType: 'slow-2g' }))
  assert('card prefetch: 3g, 4g and no connection info load', !thrifty({ effectiveType: '3g' }) && !thrifty({ effectiveType: '4g', saveData: false }) && !thrifty(undefined) && !thrifty({}))

  assert('card prefetch: two at once, four waiting', MAX_LIVE === 2 && MAX_WAITING === 4)
  const started: string[] = [], finish = new Map<string, (ok: boolean) => void>()
  const job = (key: string) => () => { started.push(key); return new Promise<void>((res, rej) => finish.set(key, ok => (ok ? res() : rej(new Error(key))))) }
  const load = capped()
  for (const k of ['a', 'b', 'c', 'a', 'd', 'e', 'f', 'g']) load(k, job(k))
  assert('card prefetch: at most two loads start at once', started.join() === 'a,b', started.join())
  // waiting: c d e f g, past four the oldest (c) dropped; `a` again was a duplicate of a load in flight
  finish.get('a')!(true); await tick(); await tick()
  assert('card prefetch: a finished load starts the oldest one still waiting', started.join() === 'a,b,d', started.join())
  finish.get('b')!(false); await tick(); await tick()
  assert('card prefetch: a failed load frees its place too', started.join() === 'a,b,d,e', started.join())
  load('e', job('e')); load('a', job('a')); await tick()
  assert('card prefetch: a key in flight is not queued again, a finished one may load again', started.join() === 'a,b,d,e', started.join())
  for (const k of ['d', 'e', 'f', 'g']) { finish.get(k)?.(true); await tick(); await tick() }
  assert('card prefetch: the queue drains in order', started.join() === 'a,b,d,e,f,g,a', started.join())

  const src = readFileSync(new URL('../../src/site/prefetch.ts', import.meta.url), 'utf8')
  assert('card prefetch: reads nothing from the URL', !/\blocation\b|URLSearchParams|document\.URL/.test(src))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/card-prefetch.ts')) {
  const { assert, done } = checker('card prefetch')
  await cardPrefetchChecks(assert)
  done('card prefetch: all checks passed')
}
