/**
 * Card page link checks for `pnpm verify` (#540 Phase B): the previous / next rule on a toy board, and for every card
 * the card page (`src/components/widget/CardLinks.tsx`: the board's items, `catalogCards`) and the static block
 * (`scripts/site/seo-html.ts`: `dist/widgets.json`, built here from `widgetIndex`) pick the same steps and related
 * cards through `cardLinks` (`src/widgets/related.ts`). On its own: `node_modules/.bin/tsx scripts/verify/card-links.ts`.
 */
import { pathToFileURL } from 'node:url'
import { boards } from '../../src/widgets'
import { boardCards, cardLinks, catalogCards, steps, type CardRef, type Step } from '../../src/widgets/related'
import { onBoard } from '../site/seo-html'
import { widgetIndex } from '../widgets/meta'
import { checker, type Assert } from '../lib/check'

const row = (slug: string, board: string, tags: string) => ({ slug, board, tags: tags.split(' ') })
const said = (s: Step<CardRef>[]) => s.map(x => `${x.rel}:${x.card.slug}`).join(' ')

export function cardLinkChecks(assert: Assert) {
  // the rule, on a toy board: wrap at the ends, one step on two cards, none on one; related skips the steps
  const fake = [row('a', 'x', 't u'), row('b', 'x', 'v'), row('c', 'x', 't'), row('d', 'x', 'u'), row('e', 'y', 't u'), row('f', 'y', 'w')]
  const toy = cardLinks(fake[0], fake.filter(c => c.board === 'x'), fake)
  const rel = toy.related.map(c => c.slug).join('')
  assert('related: previous and next wrap on the board; related takes two from the board, then a card elsewhere with a shared tag', said(toy.steps) === 'prev:d next:b' && rel === 'ce', `${said(toy.steps)} ${rel}`)
  const two = said(steps('e', fake.slice(4))), one = said(steps('a', fake.slice(0, 1)))
  assert('related: a two-card board shows the other card once (next), a one-card board no steps', two === 'next:f' && one === '', `"${two}" "${one}"`)

  // every card: the card page's inputs and the static block's give the same picks
  const index = widgetIndex(), all = catalogCards(), items = new Map(boards.map(b => [b.id, b.items.filter((p, i) => b.items.findIndex(q => q.id === p.id) === i)]))
  const pick = (l: { steps: Step<CardRef>[]; related: CardRef[] }) => `${said(l.steps)} | ${l.related.map(c => c.slug).join(' ')}`
  const differ: string[] = []
  for (const w of index) {
    const self = all.find(c => c.slug === w.slug)
    const app = self ? pick(cardLinks(self, boardCards(w.board, items.get(w.board) ?? []), all)) : 'not in the catalog'
    const page = pick(cardLinks(w, onBoard(w.board, index), index))
    if (app !== page) differ.push(`${w.slug}: app ${app}; static ${page}`)
  }
  assert(`related: the card page and the static block pick the same previous, next and related cards for all ${index.length} cards`, index.length > 100 && !differ.length, differ.slice(0, 3).join('; '))
  const solo = [...items].filter(([, cs]) => cs.length < 2).map(([id]) => id)
  const selfStep = index.filter(w => cardLinks(w, onBoard(w.board, index), index).steps.some(s => s.card.slug === w.slug)).map(w => w.slug)
  assert('related: no card page links to itself as previous or next', !selfStep.length, selfStep.join(', ') || `boards with one card: ${solo.join(', ') || 'none'}`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardLinkChecks(assert)
  done('card link checks passed')
}
