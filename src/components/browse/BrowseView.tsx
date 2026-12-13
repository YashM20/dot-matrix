/**
 * ALL's view as App renders it (#650): its chunk (./Browse.tsx) loads lazily, without `React.lazy`. A lazy view suspends
 * on its first render even when its chunk is already in, and React then holds the reveal until 300 ms after the
 * fallback showed. On `/` that timer kept the page's largest paint (ALL's blurb) waiting with nothing to do, while the
 * idle-time chunks (hero, command layer, shell) went out ahead of it. Here the chunk starts with the page on `/`
 * (`startBrowse`, ./chunk.ts; postbuild preloads the file), ALL renders the moment it lands, and until then a
 * placeholder a screen tall holds its place, so the hero and the footer under it don't jump. A chunk that fails throws
 * to the view's `LoadBoundary`, as the lazy view did.
 */
import { createElement, useEffect, useState } from 'react'
import type { BrowseProps } from './Browse'
import { browseLoaded, loadBrowse } from './chunk'

export function BrowseView(props: BrowseProps) {
  // reads module state (`browseLoaded`), which a resolving import flips
  'use no memo'
  const [, landed] = useState(0)
  const [failed, setFailed] = useState<{ error: unknown } | null>(null)
  const View = browseLoaded()
  useEffect(() => {
    if (View) return
    let live = true
    loadBrowse().then(() => { if (live) landed(n => n + 1) }, (error: unknown) => { if (live) setFailed({ error }) })
    return () => { live = false }
  }, [View])
  if (failed) throw failed.error
  return View ? createElement(View, props) : <section className="view-loading browse-loading" aria-busy="true" />
}
