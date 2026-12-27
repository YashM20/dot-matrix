/**
 * A card's OPEN never waits for the command layer (#794). A board card row's OPEN runs the card's `act('open')`, which
 * calls `cardAction` (src/components/xray/store.ts). The command layer handled it, but that layer loads only once the
 * page has gone idle, and until then `cardAction` queues what it gets. Traced at 4x CPU on a desktop (perf-ab
 * card-open-d, pond-maple and pond-waterfall from /pond/), a tap before the layer was in waited 1.5 to 2.7 s for its
 * chunk and its first render, and a board card's 400 ms live frame landed in the wait: the slow half of the bimodal opens.
 * Now App handles OPEN itself, in first-load code (src/site/app/cardOpen.ts), and the queue never holds one.
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/card-open.ts`.
 */
import { readFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { checker, type Assert } from '../lib/check'
import { cardAction, onCardAction, onCardOpen, type CardAction, type CardActionArgs } from '../../src/components/xray/store'

const read = (f: string) => readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').replace(/\r\n/g, '\n')
const args = (id: string) => ({ key: id, preset: { id }, data: {} }) as unknown as CardActionArgs

export function cardOpenChecks(assert: Assert) {
  // 1. the store: OPEN goes to its own handler at once, the other actions still queue for the layer
  const opened: string[] = [], got: CardAction[] = []
  const offOpen = onCardOpen(id => opened.push(id))
  cardAction('open', args('pond-maple'))
  assert('card-open: an OPEN before the command layer listens reaches the opener in the same call (#794)', opened.join() === 'pond-maple', `opened: [${opened}]`)
  cardAction('link', args('pond-koi'))
  const offAct = onCardAction(a => got.push(a))
  assert('card-open: the layer gets the queued LINK when it mounts, and no OPEN', got.join() === 'link', `layer got: [${got}]`)
  cardAction('open', args('level-03'))
  assert('card-open: with the layer listening, OPEN still goes to the opener only', opened.join() === 'pond-maple,level-03' && got.join() === 'link', `opened: [${opened}], layer got: [${got}]`)
  offOpen()
  cardAction('open', args('pond-waterfall'))
  assert('card-open: with no opener (no App), OPEN falls back to the layer', got.join() === 'link,open', `layer got: [${got}]`)
  offAct()

  // 2. the code: App registers the opener on mount, the lazy layer no longer opens cards, the opener flies the card
  const app = read('src/App.tsx'), layer = read('src/components/palette/CommandLayer.tsx'), opener = read('src/site/app/cardOpen.ts')
  assert('card-open: App registers watchCardOpens in a mount effect', /useEffect\(\(\) => watchCardOpens\(/.test(app))
  assert('card-open: the command layer has no OPEN branch (it would wait for the layer to load)', !/action === 'open'/.test(layer))
  assert('card-open: the opener loads the card page first, then pushes an entry and runs App\'s popstate swap (the card flies)',
    /loadWidgetPage\(\)\.then\(go, go\)/.test(opener) && /push\(widgetPath\(id\)/.test(opener) && /dispatchEvent\(new PopStateEvent\('popstate'\)\)/.test(opener))
  assert('card-open: a second tap while the page\'s chunk loads adds no second history entry', /const go = \(\) => \{\n\s*if \(location\.pathname === widgetPath\(id\)\) return/.test(opener))
  assert('card-open: the opener imports nothing lazy (first-load code, no engine barrel)', !/import\(/.test(opener) && !/from '\.\.\/\.\.\/engine'/.test(opener))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { assert, done } = checker()
  cardOpenChecks(assert)
  done('card open checks passed')
}
