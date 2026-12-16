/**
 * The credit for Henry Li's ESP-Mosaico concept screens, where the project started (`conceptCredit` in
 * src/widgets/blurbs.ts). A card's widget page shows the line when the card rebuilds his sheets (`hasConcept`: the card's
 * own `concept`, else its board's default), and ABOUT shows `full`. Board views show none: each card can credit
 * something else. The data stays in the blurbs chunk, which ABOUT and the card page import statically, and the caller passes it in.
 */
type Credit = typeof import('../widgets/blurbs').conceptCredit

const Out = ({ href, label, children }: { href: string; label?: string; children: string }) =>
  <a href={href} target="_blank" rel="noopener" aria-label={label}>{children}</a>

/** Who, where and both posts, as a sentence fragment that follows the caller's lead-in. */
function Sources({ credit }: { credit: Credit }) {
  return <>
    <Out href={credit.profile}>{credit.by}</Out> ({credit.handle}), posted on X on 20 Aug 2026:{' '}
    <Out href={credit.posts[0]} label={`${credit.by} on X, first post`}>first post</Out>,{' '}
    <Out href={credit.posts[1]} label={`${credit.by} on X, second post`}>second post</Out>.
  </>
}

/** `full` on ABOUT, else the one-card line of a widget page. */
export function ConceptCredit({ credit, full = false }: { credit: Credit; full?: boolean }) {
  return full
    ? <p className="concept-credit">This project started from the ESP-Mosaico concept screens for a 480 × 480 OLED device
        by <Sources credit={credit} /> The first seven boards rebuild his sheets, and the 480 in Dot/480 is his screen.</p>
    : <p className="concept-credit">This card rebuilds the ESP-Mosaico concept screens by <Sources credit={credit} /></p>
}
