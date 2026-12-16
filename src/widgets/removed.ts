/**
 * Retired cards (#364, #378, #221): slug → [uid, board]. Their old `/widget/<slug|uid>/`, `/<uid>` and `?card=` links open the
 * board they lived on: vercel.json redirects the paths, and the app looks here for a card address the server let through
 * (`?card=`), so the list loads only then (#785, `openRetired` in src/App.tsx). The uids stay in `ids.json`, never reused.
 */
export const removedCards: Readonly<Record<string, readonly [uid: string, board: string]>> = {
  'cinema-last-call': ['y6q3xhhe', 'cinema'], 'cinema-closer': ['ezrp10da', 'cinema'], 'mirror-ladder': ['nhneq04s', 'mirror'],
  'surface-eink': ['pbq54zfr', 'surfaces'], 'surface-plotter': ['jfm4e97e', 'surfaces'], 'thermal-puppy': ['05cze99w', 'audio'],
  // the MATERIALS board (#378): its cards open WORKSHOP
  'mat-loom': ['0t47ey59', 'workshop'], 'mat-knob': ['9942tpm6', 'workshop'], 'mat-grille': ['k6h584d5', 'workshop'], 'mat-marble': ['cbmez41j', 'workshop'],
  'mat-terrazzo': ['5wg1q77w', 'workshop'], 'mat-lens': ['pe6dn0fm', 'workshop'], 'mat-pool': ['bm0q7rq9', 'workshop'], 'mat-window': ['8705twys', 'workshop'],
  'mat-patch': ['6bka443r', 'workshop'], 'mat-rust': ['gt231wn2', 'workshop'], 'mat-candle': ['pymm8vf0', 'workshop'],
  'mat-knit': ['k8par51e', 'workshop'], 'mat-denim': ['5ccpsd8c', 'workshop'], 'mat-paper': ['ev8dqt4a', 'workshop'], 'mat-wood': ['zv5k2rra', 'workshop'],
  'mat-leather': ['9q3kgrk7', 'workshop'], 'mat-sand': ['ey87ejrb', 'workshop'], 'mat-mercury': ['qn7td5fx', 'workshop'], 'mat-thread': ['rh733bmf', 'workshop'],
  'mat-mud': ['r9kvhax6', 'workshop'], 'mat-lichtenberg': ['rxtyh8y2', 'workshop'], 'mat-erosion': ['2xeq5xxe', 'workshop'],
  // the #221 picks
  'ir-plasma': ['c67z8djy', 'ir'], 'gpu-moire': ['hxrn7e57', 'gpu'], 'heal-persist': ['aq49ah2w', 'heal'],
  'light-matte': ['a1tbjq54', 'light'], 'light-glass': ['n444xcy1', 'light'], 'sq-blob': ['ns450j4j', 'squares'], 'sq-sort': ['sfsr5e3y', 'squares'],
  'sq-beads': ['c5pv0ygb', 'squares'], 'sq-morph': ['4kgr5vej', 'squares'], 'fr-lyapunov': ['4fqq6940', 'fractals'],
}
/** The board a retired card's slug or uid lived on, else undefined. */
export const removedCardBoard = (key: string): string | undefined => {
  const k = key.toLowerCase()
  return (Object.hasOwn(removedCards, k) ? removedCards[k] : Object.values(removedCards).find(([uid]) => uid === k))?.[1]
}
