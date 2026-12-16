/**
 * A card's NEW, UPDATED or TRENDING tag (#498, src/widgets/fresh.ts; #690, src/site/trending.ts): a small dot and the word in the site's label style, one step
 * brighter than the quiet row it sits in. No accent: the board's one accent stays the cards' own. Styles: CardTag.css.
 * `quiet` hides it from screen readers where the label next to it already says it (the card row's actions).
 */
import { TAG_TEXT, type ShownTag } from '../widgets/fresh'
// styles: ./CardTag.css, imported by src/App.tsx so it stays in the page's one stylesheet while this code is lazy (#785)

export const CardTagMark = ({ tag, quiet = true }: { tag: ShownTag; quiet?: boolean }) =>
  <span className="card-tag" data-tag={tag} aria-hidden={quiet || undefined}>{TAG_TEXT[tag]}</span>
