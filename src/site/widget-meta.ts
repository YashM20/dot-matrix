/**
 * Single-widget page metadata (docs/SHARE-PLAN.md §3): split out of `./meta.ts` so `card-kind.ts` and
 * `widgetPageMeta` ship only with the lazy widget page and build scripts, never in the first-load bundle.
 */
import { boardLabel } from '../widgets/manifest'
import { cardHead } from './card-kind'
import { deShout, searchTitle, SITE_NAME, titleCase, type PageMeta } from './meta'
import { widgetPath } from './routes'

/** What a widget page's meta needs (a subset of `WidgetMeta`, src/widgets/meta.ts). */
export interface WidgetPageInfo { slug: string; uid: string; name: string; blurb: string; board: string; scope?: string; tags?: readonly string[] }
/** A card's name without its board numbering (`01 Home` → `Home`). */
export const widgetTitle = (name: string): string => name.replace(/^\d{2}\s+/, '').trim() || name

/**
 * Meta for a widget page: canonical `/widget/<slug>/`, OG image `/og/widget/<uid>.png` (keyed by uid, so a rename keeps
 * cached previews). The title is the card's name, with a kind noun when the name is one vague word (`Home Clock`,
 * ./card-kind.ts), `in Dots`, then the board, since a card name can repeat across boards (`Weather` on MICRO UI and
 * LIVE), in title case like every search title. The description leads with the blurb and keeps the board line short,
 * so search snippets show the blurb.
 */
export function widgetPageMeta(w: WidgetPageInfo): PageMeta {
  const name = widgetTitle(w.name), label = titleCase(boardLabel(w.board))
  return {
    title: searchTitle(`${cardHead(name, w.tags)} in Dots`, label, SITE_NAME),
    description: w.blurb ? `${deShout(w.blurb)} A live dot-matrix card from the ${label} board of Matrix.` : `A dot-matrix card from the ${label} board of Matrix: a field sampled onto a quantized dot grid and rendered live.`,
    path: widgetPath(w.slug, w.scope),
    image: `/og/widget/${w.uid}.png`,
    imageAlt: `${titleCase(name)}, a dot-matrix card from the ${label} board of Matrix.`,
  }
}
