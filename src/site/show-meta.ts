/**
 * The page's `<title>` and meta as a visitor moves between places (#785). A built page carries its own in its HTML, so a
 * cold load changes nothing and the words (./place-meta.ts, ./meta.ts) stay out of first load; the first move loads them.
 * `path` is the place's canonical path (`/`, `/about/`, `/play/`, `/light/`), and the page's canonical link says which
 * one the head is for now. The last call wins. A card's page writes its own (src/components/widget/WidgetPage.tsx).
 */
let asked = 0

/** The head of the page at `path`, unless it is the one shown. */
export function showMeta(path: string) {
  const n = ++asked, at = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]')?.href
  if (at && new URL(at).pathname === path) return
  void import('./place-meta').then(m => { if (n === asked) m.setMetaAt(path) }, () => { /* offline: the old title stays */ })
}

/** A card's page opened: a head still loading must not land over the card's own. */
export const dropMeta = () => { asked++ }
