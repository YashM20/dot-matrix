/**
 * The essay's title and lede, on their own so the blog's first chunk can draw the top of the essay before the essay's
 * own chunk lands (`./EssayHead.tsx`, #644): on a phone the lede is the page's largest text. `./text.ts` re-exports
 * them, so the page, the static HTML and the reading time still read one source. Pure data with no imports.
 */
export const ESSAY_TITLE = 'Ditherpunk for UI'

export const ESSAY_LEDE = {
  text: 'Notes from building a dot-matrix renderer for interfaces. It started as a hobby and kept growing. A field goes in and is sampled onto a grid. Each sample is rounded to one of a few dot sizes, and the result comes out grey with one red. Every figure on this page is the real engine running in your browser, so poke at them. Nothing here is for sale.',
}
