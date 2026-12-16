import '../site/clean-address' // first: `//path` → `/path` (#148)
import '../lib/trusted' // the Trusted Types policies (#149), before any worker starts
import '../site/stale-deploy' // a chunk gone with an old deploy reloads the page once
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '../essay/essay.css'
import './blog.css'
import { Blog } from './Blog'
import { framePainted, POST_TOP } from './painted'
import { ESSAY_SLUG, isEssayAlias, postPath } from './posts'
import { RootBoundary } from '../site/RootBoundary'
import { replaceUrl } from '../site/safe-url'
import { initAnalytics } from '../site/analytics'

// the essay's old addresses (`/essay`, `/essay/`, `/essay.html`) show its post under its canonical URL; Vercel
// redirects them before this runs, a dev or preview server serves this page for them (vite.config.ts)
if (isEssayAlias(location.pathname)) replaceUrl(postPath(ESSAY_SLUG) + location.search + location.hash, null)

function mount() {
  createRoot(document.getElementById('blog')!).render(<StrictMode><RootBoundary page="blog"><Blog /></RootBoundary></StrictMode>)
  initAnalytics()
}
// a built post has its top in the HTML (#779): let the browser paint it, hero and all, before React spends the main
// thread drawing the page over it
if (document.querySelector(`.${POST_TOP}`)) void framePainted().then(mount)
else mount()
