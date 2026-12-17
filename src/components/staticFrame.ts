/** True when the canvas should hold its last drawn static frame while `prepare()` re-warms under reduced motion (#781). */
export function keepStaticCanvas<T>(prev: { src: unknown; dots: T[] }, src: unknown, ready: boolean, live: boolean): boolean {
  return !ready && !live && prev.src === src && prev.dots.length > 0
}

/** Keep the last ready static frame while `prepare()` re-warms under reduced motion (#781). */
export function staticFrameView<T>(prev: { src: unknown; dots: T[] }, src: unknown, dots: T[], ready: boolean, live: boolean): T[] {
  return keepStaticCanvas(prev, src, ready, live) ? prev.dots : dots
}

/**
 * True when a card should skip its board entrance (#781): an animated card that is off screen (past `useOnScreen`'s
 * margin) when its entrance would start isn't live, so the entrance would redraw the whole card on the main thread at
 * 30 fps where nobody sees it. It shows its settled frame instead, and comes into view live.
 */
export function skipsEntrance(transient: string | null, motion: boolean, onScreen: boolean): boolean {
  return transient === 'enter' && motion && !onScreen
}
