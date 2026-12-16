/**
 * When a static copy of a page's first words (or a post's hero) is really on screen. Painted is not shown yet (#777):
 * the main thread hands a painted frame to the compositor, and Chrome counts its text and images only when the frame is
 * on screen, about 15 ms later. It drops an element that left the page in between, and the page's own copy of the same
 * words then sets LCP behind every script. So a page that takes over from its copy waits for the browser's own word:
 * Element Timing on the copy's largest part (`elementtiming="<name>"`, written by the build). Plain module, no React.
 */

/**
 * Resolves once the marked element under `root` has been on screen. Chrome reports it when the frame that painted it is
 * shown, and only when it is inside the screen. A mark below the fold, no mark, or a browser without Element Timing
 * waits for the next painted frame: a task queued from its rAF callback runs after that paint. It has no limit of its
 * own: the caller races it with one.
 */
export function copyShown(root: string): Promise<void> {
  const el = document.querySelector(`${root} [elementtiming]`)
  const timed = typeof PerformanceObserver === 'function' && PerformanceObserver.supportedEntryTypes?.includes('element')
  if (!timed || !el || el.getBoundingClientRect().top >= innerHeight) return new Promise(done => requestAnimationFrame(() => setTimeout(done)))
  const name = el.getAttribute('elementtiming')
  return new Promise(done => {
    const seen = new PerformanceObserver(list => {
      if (!list.getEntries().some(e => (e as PerformanceEntry & { identifier?: string }).identifier === name)) return
      seen.disconnect()
      done()
    })
    // buffered: the copy may have been on screen before this page's chunk ran
    seen.observe({ type: 'element', buffered: true })
  })
}
