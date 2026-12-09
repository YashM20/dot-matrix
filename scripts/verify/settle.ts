/**
 * The idle gate on a cold card page for `pnpm verify` (#617, src/site/settle.ts): App holds the idle-time chunks (the
 * command layer, the live band, the board sheet) until the card page says it has drawn, so on a phone they stop racing
 * the card's own chunks to its largest paint. Checks the gate's behaviour, and that App's idle hook and the card page are
 * wired to it. On its own: `node_modules/.bin/tsx scripts/verify/settle.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { HOLD_MS, holdSettle, onSettled, settle } from '../../src/site/settle'
import { checker, type Assert } from '../lib/check'

export function settleChecks(assert: Assert) {
  let now = 0
  onSettled(() => now++)
  assert('settle: a page that never held runs its idle work at once', now === 1)

  // the hold's own timer, caught instead of waited for
  const timers: { f: () => void; ms: number }[] = [], real = globalThis.setTimeout
  const hold = () => {
    globalThis.setTimeout = ((f: () => void, ms: number) => { timers.push({ f, ms }); return 0 }) as typeof setTimeout
    try { holdSettle() } finally { globalThis.setTimeout = real }
  }
  hold()
  let held = 0, dropped = 0
  const off = onSettled(() => held++)
  onSettled(() => dropped++)()
  assert('settle: a held page waits', held === 0)
  settle()
  assert('settle: settle() runs what waited, once', held === 1)
  settle()
  assert('settle: a second settle() runs nothing again', held === 1)
  assert('settle: a waiter removed by its cleanup never runs', dropped === 0)
  off()

  // a card page whose view never says so (its chunk failed) settles on its own
  hold()
  let late = 0
  onSettled(() => late++)
  assert(`settle: a hold arms a ${HOLD_MS} ms fallback`, timers.length === 2 && timers.every(t => t.ms === HOLD_MS))
  timers[1].f()
  assert('settle: the fallback settles a page that never said so', late === 1)

  const app = readFileSync('src/App.tsx', 'utf8'), page = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8')
  const idle = /const useIdle = \(\) => \{[\s\S]*?\n\}/.exec(app)?.[0] ?? ''
  assert('settle: App\'s idle hook waits for the page to settle', /onSettled\(/.test(idle))
  assert('settle: App holds a cold card page', /prefetchBoard\(hint\); holdSettle\(\)/.test(app))
  assert('settle: the card page settles once it is past loading', /if \(state\.status !== 'loading'\) settle\(\)/.test(page))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  settleChecks(assert)
  done('settle checks passed')
}
