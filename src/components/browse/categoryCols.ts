/**
 * A category page's column count for its CSS (#794): `--browse-cols` on the page's section, which sizes the slots the
 * browser skips (./Browse.css). Every board's grid on the page has the same width and the same columns, so the first
 * grid speaks for all of them.
 *
 * Nothing here reads layout on its own. The ref sets a first guess, as ALL's first render does (`firstCols`), and a
 * ResizeObserver puts the grid's own track count in its place: its callback runs after the browser's layout and before
 * the paint, so the read costs no layout of its own and the first frame already has the right sizes. It writes the
 * element's style directly, so the page never renders again for it. ALL reads its columns in a layout effect instead,
 * because its paging needs them in React; a category page lists every card and doesn't.
 */

/** The columns to size the skipped slots at before the grid is laid out (Browse.tsx's `firstCols`; repeated there, so
 * ALL's chunk and a category's share no extra chunk). A media query, not `innerWidth`: this runs in the page's commit,
 * where `innerWidth` forced the whole page's layout (37 ms traced at 4x on /dashboards/, #794). */
const firstCols = () => (matchMedia('(max-width: 519.98px)').matches ? (document.documentElement.dataset.cards === 's' ? 2 : 1) : 3)
/** The grid's column count, as laid out: its resolved tracks. */
const colsOf = (el: Element) => getComputedStyle(el).gridTemplateColumns.split(' ').filter(Boolean).length || 1

/** The ref for a category page's section: `--browse-cols` from its first `.browse-grid`, kept up to date (the grid's
 * width, and its first slot's, since CARD SIZE changes the columns without changing the grid's width). */
export function categoryCols(section: HTMLElement | null): (() => void) | void {
  if (!section) return
  const set = (n: number) => section.style.setProperty('--browse-cols', String(n))
  set(firstCols())
  const grid = section.querySelector('.browse-grid')
  if (!grid || typeof ResizeObserver === 'undefined') return
  const ro = new ResizeObserver(() => set(colsOf(grid)))
  ro.observe(grid)
  if (grid.firstElementChild) ro.observe(grid.firstElementChild)
  return () => ro.disconnect()
}
