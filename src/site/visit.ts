/**
 * What this tab has seen on the site, for DESK's printer (#464): the boards opened and the last card page, in the
 * order they were opened. In memory only: nothing is stored or sent, and a reload starts it again. The app notes
 * each view (`noteView`); the printer reads it when it starts a receipt.
 */
export const seen = { boards: [] as string[], card: '' }

/** Note a view: a board (EXPLORE on one board) or a card page (`card`, its route key: a slug or a uid). */
export function noteView(board: string | undefined, card: string | undefined) {
  if (card) { seen.card = card.slice(0, 64); return }
  if (!board || seen.boards[seen.boards.length - 1] === board) return
  seen.boards = [...seen.boards.filter(b => b !== board), board].slice(-64)
}
