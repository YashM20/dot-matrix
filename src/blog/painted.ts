import { copyShown } from '../site/shown'

/** The class of the top a built post carries in its HTML (scripts/site/post-top-html.ts, #779): `./main.tsx` lets it paint before it fetches the page that takes its place. */
export const POST_TOP = 'post-top'

/**
 * Resolves once the built top is on screen, its largest part with it: the essay's lede in its own face, another post's
 * hero. React taking its place before that leaves it uncounted, and React's copy then sets LCP behind every script
 * (the essay read 1.7 s in place of 0.9 s, #779). Resolves at once on a page without one, and after `ms` at most.
 */
export function builtTopPainted(ms = 300): Promise<void> {
  const hero = document.querySelector<HTMLImageElement>(`.${POST_TOP} .post-hero`)
  if (!hero) return Promise.resolve()
  const decoded = hero.decode().catch(() => {}) // a hero that can't decode doesn't hold the page
  const lede = document.querySelector(`.${POST_TOP} .lede`), type = lede && getComputedStyle(lede)
  const face = type && document.fonts ? document.fonts.load(`${type.fontWeight} ${type.fontSize} ${type.fontFamily}`).catch(() => {}) : undefined
  return Promise.race([Promise.all([decoded, face]).then(() => framePainted()).then(() => copyShown(`.${POST_TOP}`)), new Promise<void>(done => setTimeout(done, ms))])
}

/** The hero's source in a built top, for the page to draw the same one and fetch nothing; undefined without a built top. */
export const builtHero = (): string | undefined => document.querySelector(`.${POST_TOP} .post-hero`)?.getAttribute('src') ?? undefined

/** Starts fetching the chunks of the post's body, which the built top names (scripts/site/post-top-html.ts), beside the page's own (#803). */
export function preloadBody() {
  for (const file of document.querySelector<HTMLElement>(`.${POST_TOP}`)?.dataset.chunks?.split(' ') ?? []) {
    document.head.append(Object.assign(document.createElement('link'), { rel: 'modulepreload', crossOrigin: '', href: `/assets/${file}` }))
  }
}

/** Calls `open` once when the reader opens the THEME popover of a built top, which works with no script but starts empty. */
export const onBuiltTheme = (open: () => void) => document.querySelector(`.${POST_TOP} .bar-theme`)?.addEventListener('beforetoggle', open, { once: true })

/** Resolves once the frame now due has painted: two animation frames, or `ms` in a tab that draws no frames. */
const framePainted = (ms = 300): Promise<void> => new Promise<void>(done => {
  requestAnimationFrame(() => requestAnimationFrame(() => done()))
  setTimeout(done, ms)
})
