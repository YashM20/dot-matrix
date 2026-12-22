/**
 * The card page as App renders it (#752): its chunk (./WidgetPage.tsx) loads lazily, without `React.lazy`, as ALL's
 * does (../browse/BrowseView.tsx, #650). A lazy view suspends on its first render even when its chunk is already in,
 * and React then holds the reveal until 300 ms after the fallback showed, so a card page prefetched on intent
 * (src/site/prefetch.ts) still took a third of a second to show. Here a page whose chunk has landed renders in the
 * tap's own commit, and until then a placeholder holds its place. A chunk that fails reloads a stale tab once
 * (src/site/stale-deploy.ts) and throws to the view's `LoadBoundary`, as the lazy view did.
 */
import { createElement, useEffect, useState } from 'react'
import type { WidgetPageProps } from './WidgetPage'
import { loadWidgetPage, widgetPageLoaded } from './chunk'
import { reloadForStaleChunk } from '../../site/stale-deploy'
import { primeWorker } from '../../workers/client'

export function WidgetPageView(props: WidgetPageProps) {
  // reads module state (`widgetPageLoaded`), which a resolving import flips
  'use no memo'
  const [, landed] = useState(0)
  const [failed, setFailed] = useState<{ error: unknown } | null>(null)
  const Page = widgetPageLoaded()
  // `workerfirst` (#794): the sample worker loads and samples the card while this thread loads the page (src/workers/prime.ts)
  const key = props.route.key
  useEffect(() => { primeWorker(key) }, [key])
  useEffect(() => {
    if (Page) return
    let live = true
    loadWidgetPage().then(() => { if (live) landed(n => n + 1) }, (error: unknown) => { if (!live) return; reloadForStaleChunk(); setFailed({ error }) })
    return () => { live = false }
  }, [Page])
  if (failed) throw failed.error
  return Page ? createElement(Page, props) : <section className="view-loading" aria-busy="true" />
}
