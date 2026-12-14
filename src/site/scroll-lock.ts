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
let holds = 0, scrimHolds = 0
/** Cached once a classic scrollbar is seen: false when `scrollbar-gutter: stable` holds under `overflow: hidden`. */
let dropsGutter: boolean | null = null
let cachedTintKey = '', cachedTint: string | null = null

const pageWidth = () => document.body.getBoundingClientRect().width
const channels = (css: string) => /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(css)?.slice(1).map((v, i) => (v === undefined ? (i === 3 ? 1 : 0) : Number(v)))

/** The scrim (`--scrim`) over the page's colour, opaque; null when it can't be read. Cached per theme (#683): scheme,
 * contrast and accent, plus a custom hue's own CSS (its accent stays `custom` while `--bg` changes). */
function dimmed(root: HTMLElement): string | null {
  const custom = root.dataset.accent === 'custom' ? document.getElementById('theme-custom')?.textContent ?? '' : ''
  const key = `${root.dataset.scheme ?? ''}|${root.dataset.contrast ?? ''}|${root.dataset.accent ?? ''}|${custom}`
  if (key === cachedTintKey) return cachedTint
  let s = channels(getComputedStyle(root).getPropertyValue('--scrim'))
  if (!s) {
    const probe = document.createElement('i')
    probe.style.color = 'var(--scrim)'
    document.body.append(probe)
    s = channels(getComputedStyle(probe).color)
    probe.remove()
  }
  const b = channels(getComputedStyle(document.body).backgroundColor)
  cachedTintKey = key
  if (!s || !b) return (cachedTint = null)
  const a = s[3]
  return (cachedTint = `rgb(${[0, 1, 2].map(i => Math.round(s[i] * a + b[i] * (1 - a))).join(', ')})`)
}

/** No scrim shows under reduced motion where the sheet's scrim rides a scroll timeline (src/site/mobile/sheet.css). */
const scrimShows = () => !(document.documentElement.dataset.motion === 'reduce' && CSS.supports('animation-timeline: scroll()'))

export function lockScroll({ scrim = false }: { scrim?: boolean } = {}): () => void {
  const root = document.documentElement
  let gutter = 0
  if (holds++ === 0) {
    const was = pageWidth()
    gutter = innerWidth - was
    root.setAttribute('data-scroll-lock', '')
    // Only check for a dropped gutter when a classic scrollbar is present and this browser hasn't already proven
    // `scrollbar-gutter: stable` holds under `overflow: hidden` (#576, #683).
    if (gutter > 0 && dropsGutter !== false) {
      const grew = pageWidth() - was
      dropsGutter = grew > 0
      if (grew > 0) root.style.paddingInlineEnd = `${grew}px`
    }
  } else if (scrim) {
    gutter = innerWidth - pageWidth()
  }
  // the room beside the page (none with overlay scrollbars, as on phones) takes the scrim's colour
  const tint = scrim && gutter > 0 && scrimShows() ? dimmed(root) : null
  if (tint) { scrimHolds++; root.style.backgroundColor = tint }
  let held = true
  return () => {
    if (!held) return
    held = false
    if (tint && --scrimHolds === 0) root.style.backgroundColor = ''
    if (--holds > 0) return
    root.removeAttribute('data-scroll-lock')
    root.style.paddingInlineEnd = ''
  }
}
