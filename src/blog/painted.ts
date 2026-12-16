/** The class of the top a built post carries in its HTML (scripts/site/post-top-html.ts, #779): `./main.tsx` lets it paint before React takes its place. */
export const POST_TOP = 'post-top'

/**
 * Resolves once the built top has painted, its hero with it: the image decodes first, since React taking its place
 * before that would leave it never shown. Resolves at once on a page without one, and after `ms` at most.
 */
export function builtTopPainted(ms = 300): Promise<void> {
  const hero = document.querySelector<HTMLImageElement>(`.${POST_TOP} .post-hero`)
  if (!hero) return Promise.resolve()
  const decoded = hero.decode().catch(() => {}) // a hero that can't decode doesn't hold the page
  return Promise.race([decoded.then(() => framePainted()), new Promise<void>(done => setTimeout(done, ms))])
}

/** Resolves once the frame now due has painted: two animation frames, or `ms` in a tab that draws no frames. */
export const framePainted = (ms = 300): Promise<void> => new Promise<void>(done => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()))
  setTimeout(done, ms)
})
