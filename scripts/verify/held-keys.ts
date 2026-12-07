/**
 * Held keys on a game card's page (#566, src/components/widget/heldKeys.ts): Space, Enter and NumpadEnter on a focused
 * button or link outside the card stay the page's, so a card that maps them never swallows back, prev, next or a
 * footer link. Inside the card and on the page body the card gets them; typing and the open palette keep every key.
 * On its own: `pnpm exec tsx scripts/verify/held-keys.ts`.
 */
import { pageKeeps } from '../../src/components/widget/heldKeys'
import { checker, type Assert } from '../lib/check'

/** A stand-in element: its tag and the selectors `closest()` finds from it. */
const el = (tagName: string, ancestors: string[] = [], isContentEditable = false) =>
  ({ tagName, isContentEditable, closest: (sel: string) => (sel.split(',').some(s => ancestors.includes(s.trim())) ? {} : null) }) as unknown as HTMLElement

export function heldKeyChecks(assert: Assert): void {
  const closed = () => false, open = () => true
  const link = el('A', ['a']), button = el('BUTTON', ['button']), inCard = el('DIV', ['[role="button"]', '.dot-card']), body = el('BODY')
  const page = ['Space', 'Enter', 'NumpadEnter'].map(code => [code, pageKeeps(code, link, closed), pageKeeps(code, button, closed)] as const)
  assert('#566 Space, Enter and NumpadEnter on a focused page link or button stay the page\'s', page.every(([, a, b]) => a && b), JSON.stringify(page))
  assert('#566 the card still gets Enter and Space inside itself, on the page body, and its other keys on a link', !pageKeeps('Enter', inCard, closed) && !pageKeeps('Space', inCard, closed) && !pageKeeps('Enter', body, closed) && !pageKeeps('ArrowUp', link, closed) && !pageKeeps('KeyW', button, closed))
  assert('#566 typing and the open palette keep every key', pageKeeps('KeyW', el('INPUT'), closed) && pageKeeps('Space', el('DIV', [], true), closed) && pageKeeps('ArrowUp', body, open))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/held-keys.ts')) {
  const { assert, done } = checker('held key')
  heldKeyChecks(assert)
  done('held key checks passed')
}
