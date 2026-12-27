/**
 * A card's OPEN from its own actions (a board's card row, ../../components/CardRow.tsx, through the card's
 * `act('open')` and `cardAction`) opens the card's page from here, in first-load code (#794).
 *
 * It used to go through the command layer, which loads once the page has gone idle. An OPEN pressed before then waited
 * in the action queue until that layer's chunk had loaded and rendered: on a busy board (the pond at 4x CPU on a
 * desktop) that was 1.5 to 2.7 s, and a board card's long live frame often landed in the wait. Opens from ALL and a
 * category call App directly and never waited.
 *
 * The open itself is the one the layer ran: the card page's chunk first, so the view transition's new snapshot can show
 * the landed card, then a history entry and App's popstate handler, which flies the card to its page.
 */
import { onCardOpen } from '../../components/xray/store'
import { loadWidgetPage } from '../../components/widget/chunk'
import { track } from '../analytics'
import { BROWSE_PARAMS } from '../browse'
import { push } from '../history'
import { widgetPath } from '../routes'

/**
 * Handles every OPEN until the returned function is called. `from()`: the place on screen the close button names (ALL,
 * a category or the board), or undefined outside EXPLORE; read when the page's chunk is in.
 */
export function watchCardOpens(from: () => string | undefined): () => void {
  return onCardOpen(id => {
    track('card_action', { action: 'open', card: id })
    if (location.pathname === widgetPath(id)) return
    const go = () => {
      if (location.pathname === widgetPath(id)) return // a second tap while the chunk loaded: one history entry
      const q = new URLSearchParams(location.search); q.delete('card')
      for (const k of BROWSE_PARAMS) q.delete(k) // ALL's filters stay on ALL
      const f = from()
      push(widgetPath(id) + (q.size ? `?${q}` : ''), f ? { from: f, hops: 1 } : undefined)
      dispatchEvent(new PopStateEvent('popstate'))
    }
    void loadWidgetPage().then(go, go)
  })
}
