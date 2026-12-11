/**
 * The page's one scroll lock (#576): a sheet, the phone editor and the HIVE game stop the page under them from
 * scrolling through here, never with their own `overflow: hidden`. It sets `data-scroll-lock` on `<html>`, and
 * src/site/scroll.css turns that into `overflow: hidden` while the root keeps its scrollbar's room
 * (`scrollbar-gutter: stable`), so nothing on the page moves sideways when a layer opens or closes. Where a browser
 * drops that gutter under `overflow: hidden`, the lock pads the root by the width the page gained.
 * The kept room shows the root's background colour, painted over any layer, so a layer's scrim can't reach it:
 * `scrim` (a sheet) gives the root the scrim laid over the page's colour while it holds the lock, so no undimmed strip
 * shows at the window's right edge. Counted: the page unlocks when the last layer that locked it lets go, and each
 * release works once.
 */
let holds = 0

const pageWidth = () => document.body.getBoundingClientRect().width
const channels = (css: string) => /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(css)?.slice(1).map((v, i) => (v === undefined ? (i === 3 ? 1 : 0) : Number(v)))

/** The scrim (`--scrim`) over the page's colour, opaque; null when it can't be read. */
function dimmed(): string | null {
  const probe = document.createElement('i')
  probe.style.color = 'var(--scrim)'
  document.body.append(probe)
  const s = channels(getComputedStyle(probe).color), b = channels(getComputedStyle(document.body).backgroundColor)
  probe.remove()
  if (!s || !b) return null
  const a = s[3]
  return `rgb(${[0, 1, 2].map(i => Math.round(s[i] * a + b[i] * (1 - a))).join(', ')})`
}

/** No scrim shows under reduced motion where the sheet's scrim rides a scroll timeline (src/site/mobile/sheet.css). */
const scrimShows = () => !(document.documentElement.dataset.motion === 'reduce' && CSS.supports('animation-timeline: scroll()'))

export function lockScroll({ scrim = false }: { scrim?: boolean } = {}): () => void {
  const root = document.documentElement
  if (holds++ === 0) {
    const was = pageWidth()
    root.setAttribute('data-scroll-lock', '')
    // a browser that drops the gutter under `overflow: hidden` widens the page: give that room back on the root
    const grew = pageWidth() - was
    if (grew > 0) root.style.paddingInlineEnd = `${grew}px`
  }
  // the room beside the page (none with overlay scrollbars, as on phones) takes the scrim's colour
  const tint = scrim && innerWidth - pageWidth() > 0 && scrimShows() ? dimmed() : null
  if (tint) root.style.backgroundColor = tint
  let held = true
  return () => {
    if (!held) return
    held = false
    if (tint) root.style.backgroundColor = ''
    if (--holds > 0) return
    root.removeAttribute('data-scroll-lock')
    root.style.paddingInlineEnd = ''
  }
}
