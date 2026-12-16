/**
 * The meta of every page but a card's, by its path: ALL, ABOUT, a board (./meta.ts) and a category (#724, its words in
 * src/widgets/categoryText.ts). Lazy (#785): a built page has its meta in its HTML, so the app loads this only once a
 * visitor moves (`showMeta`, ./show-meta.ts). postbuild.ts reads `categoryMeta` for the built pages.
 */
import { categoryById, type CategoryId } from '../widgets/categories'
import { categoryText } from '../widgets/categoryText'
import { ABOUT_PATH, boardFromPath, categoryFromPath } from './paths'
import { ABOUT_META, pageMeta, searchTitle, setPageMeta, SITE_NAME, type PageMeta } from './meta'

/** Meta for a category page (#724): its own title and description, and the image of its first board. */
export function categoryMeta(id: string): PageMeta {
  const c = categoryById(id)
  if (!c) return pageMeta()
  const text = categoryText[c.id as CategoryId]
  return {
    title: searchTitle(text.title, SITE_NAME), description: text.description, path: `/${c.id}/`,
    image: `/og/${c.boards[0]}.png`, imageAlt: `A card from the ${c.label} category of MATRIX, drawn in dots.`,
  }
}

/** Apply the meta of the page at `path` to the live document. */
export function setMetaAt(path: string) {
  const category = categoryFromPath(path)
  setPageMeta(path === ABOUT_PATH ? ABOUT_META : category ? categoryMeta(category) : boardFromPath(path))
}
