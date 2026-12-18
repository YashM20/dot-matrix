/**
 * A prerendered page (#707). Chrome loads the blog and ABOUT when the pointer rests on a link to them
 * (public/speculation-rules.json), and shows the page only if the visitor clicks. Until then the page may draw, but
 * nothing may count a visit, fetch for the visitor or write storage: the idle work waits (`./settle.ts`), and the
 * theme and DISPLAY stores read storage again when the page is shown, since the visitor may have changed them in this
 * tab after the prerender started (the boot script, `./theme/boot.ts`, does the same for the attributes).
 * First-load code, kept tiny; Node checks import it (scripts/verify/settle.ts).
 */
type Doc = Document & { prerendering?: boolean }
const doc = (): Doc | undefined => (typeof document === 'undefined' ? undefined : document as Doc)

/** True while the page is a prerender nobody has opened yet. */
export const prerendering = (): boolean => !!doc()?.prerendering

/**
 * Runs `f` once the page is shown: now on a page that isn't a prerender, else on `prerenderingchange` (when the
 * visitor opens it). A prerender that is dropped never runs it. Returns the cleanup.
 */
export function whenShown(f: () => void): () => void {
  const d = doc()
  if (!d?.prerendering) { f(); return () => {} }
  const go = () => f()
  d.addEventListener('prerenderingchange', go, { once: true })
  return () => d.removeEventListener('prerenderingchange', go)
}

/** Runs `f` when a prerendered page is shown; never on a page that wasn't a prerender (the stores' second read). */
export function onActivate(f: () => void): void {
  const d = doc()
  if (d?.prerendering) d.addEventListener('prerenderingchange', () => f(), { once: true })
}
