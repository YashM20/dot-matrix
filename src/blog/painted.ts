/** The class of the top a built post carries in its HTML (scripts/site/post-top-html.ts, #779): `./main.tsx` lets it paint before React takes its place. */
export const POST_TOP = 'post-top'

/** Resolves once the frame now due has painted: two animation frames, or `ms` in a tab that draws no frames. */
export const framePainted = (ms = 300): Promise<void> => new Promise<void>(done => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()))
  setTimeout(done, ms)
})
