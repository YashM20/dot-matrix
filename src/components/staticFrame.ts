/** True when the canvas should hold its last drawn static frame while `prepare()` re-warms under reduced motion (#781). */
export function keepStaticCanvas<T>(prev: { src: unknown; dots: T[] }, src: unknown, ready: boolean, live: boolean): boolean {
  return !ready && !live && prev.src === src && prev.dots.length > 0
}

/** Keep the last ready static frame while `prepare()` re-warms under reduced motion (#781). */
export function staticFrameView<T>(prev: { src: unknown; dots: T[] }, src: unknown, dots: T[], ready: boolean, live: boolean): T[] {
  return keepStaticCanvas(prev, src, ready, live) ? prev.dots : dots
}
