import '../site/clean-address' // first: `//path` → `/path` (#148)
import '../lib/trusted' // the Trusted Types policies (#149), before any worker starts
import '../site/stale-deploy' // a chunk gone with an old deploy reloads the page once
import { startTransition, StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Blog } from './Blog'
import { loadBody } from './load'
import { ESSAY_SLUG, isEssayAlias, postFromPath, postPath } from './posts'
import { RootBoundary } from '../site/RootBoundary'
import { replaceUrl } from '../site/safe-url'
import { initAnalytics } from '../site/analytics'

/**
 * Draws the blog in place of the built top (`./main.tsx`), once the post's body is in. `hero` is the built top's. In a
 * transition, so React draws a long article in slices and not in one task (#803). A body that fails to load is asked
 * for again by the page, which shows its error state if it fails twice.
 */
export async function start(hero?: string) {
  // the essay's old addresses (`/essay`, `/essay/`, `/essay.html`) show its post under its canonical URL; Vercel
  // redirects them before this runs, a dev or preview server serves this page for them (vite.config.ts)
  if (isEssayAlias(location.pathname)) replaceUrl(postPath(ESSAY_SLUG) + location.search + location.hash, null)
  const post = postFromPath(location.pathname), body = post && await loadBody(post.slug).catch(() => undefined)
  startTransition(() => createRoot(document.getElementById('blog')!).render(<StrictMode><RootBoundary page="blog"><Blog hero={hero} body={body} /></RootBoundary></StrictMode>))
  initAnalytics()
}
