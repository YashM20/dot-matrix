/** Keep the last ready static frame while `prepare()` re-warms under reduced motion (#781). */
export function staticFrameView<T>(prev: { src: unknown; dots: T[] }, src: unknown, dots: T[], ready: boolean, live: boolean): T[] {
  return !ready && !live && prev.src === src && prev.dots.length ? prev.dots : dots
}
