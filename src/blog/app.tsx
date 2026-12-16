import '../site/clean-address' // first: `//path` → `/path` (#148)
import '../lib/trusted' // the Trusted Types policies (#149), before any worker starts
import '../site/stale-deploy' // a chunk gone with an old deploy reloads the page once
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Blog, type Built } from './Blog'
import { ESSAY_SLUG, isEssayAlias, postPath } from './posts'
import { RootBoundary } from '../site/RootBoundary'
import { replaceUrl } from '../site/safe-url'
import { initAnalytics } from '../site/analytics'

/** Draws the blog in place of the built top, once `./main.tsx` has it and the post's body. */
export function start(built: Built) {
  // the essay's old addresses (`/essay`, `/essay/`, `/essay.html`) show its post under its canonical URL; Vercel
  // redirects them before this runs, a dev or preview server serves this page for them (vite.config.ts)
  if (isEssayAlias(location.pathname)) replaceUrl(postPath(ESSAY_SLUG) + location.search + location.hash, null)
  createRoot(document.getElementById('blog')!).render(<StrictMode><RootBoundary page="blog"><Blog built={built} /></RootBoundary></StrictMode>)
  initAnalytics()
}
