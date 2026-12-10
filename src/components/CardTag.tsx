/**
 * A card's NEW or UPDATED tag (#498, src/widgets/fresh.ts): a small dot and the word in the site's label style, one step
 * brighter than the quiet row it sits in. No accent: the board's one accent stays the cards' own. Styles: CardTag.css.
 * `quiet` hides it from screen readers where the label next to it already says it (the card row's actions).
 */
import { TAG_TEXT, type CardTag } from '../widgets/fresh'
import './CardTag.css'

export const CardTagMark = ({ tag, quiet = true }: { tag: CardTag; quiet?: boolean }) =>
  <span className="card-tag" data-tag={tag} aria-hidden={quiet || undefined}>{TAG_TEXT[tag]}</span>
