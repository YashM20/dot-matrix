import './site/clean-address' // first: `//path` → `/path` before anything reads the address (#148)
import './lib/trusted' // the Trusted Types policies (#149), before any worker starts
import './site/stale-deploy' // a chunk gone with an old deploy reloads the page once
import './site/motion' // <html data-motion> before the first paint: the CSS reduced-motion rules key off it (#351)
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { DisplaySkinProvider } from './components/skins/DisplaySkinProvider'
import { RootBoundary } from './site/RootBoundary'
import { initAnalytics } from './site/analytics'
import { bootApp } from './site/boot'

// Yield once after module evaluation so React root setup (`createRoot` listener binding and initial schedule) and the
// route's chunk prefetch run in their own task instead of stacking onto module evaluation (#794).
function mount() {
  if (bootApp()) return
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <RootBoundary page="app"><DisplaySkinProvider><App /></DisplaySkinProvider></RootBoundary>
    </StrictMode>,
  )
  initAnalytics()
}
if (typeof MessageChannel !== 'undefined') {
  const ch = new MessageChannel()
  ch.port1.onmessage = () => { ch.port1.close(); ch.port2.close(); mount() }
  ch.port2.postMessage(0)
} else {
  setTimeout(mount, 0)
}
