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
let dimmedCache: { key: string; value: string | null } | undefined
/** Whether this browser drops `scrollbar-gutter: stable` when `overflow: hidden` is set; detected once. */
let dropsGutter: boolean | undefined

const pageWidth = () => document.body.getBoundingClientRect().width
const channels = (css: string) => /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?\)/.exec(css)?.slice(1).map((v, i) => (v === undefined ? (i === 3 ? 1 : 0) : Number(v)))

/** The scrim (`--scrim`) over the page's colour, opaque; cached per theme/contrast so warm sheet opens do zero DOM probes (#683). */
function dimmed(root: HTMLElement): string | null {
  const key = `${root.dataset.scheme ?? ''}|${root.dataset.accent ?? ''}|${root.dataset.contrast ?? ''}`
  if (dimmedCache?.key === key) return dimmedCache.value
  // fast path: read --scrim directly when it is already an rgb()/rgba() literal, avoiding DOM insertion + forced style recalc
  const raw = getComputedStyle(root).getPropertyValue('--scrim').trim()
  let s = channels(raw)
  if (!s) {
    const probe = document.createElement('i')
    probe.style.color = 'var(--scrim)'
    document.body.append(probe)
    s = channels(getComputedStyle(probe).color)
    probe.remove()
  }
  const b = channels(getComputedStyle(document.body).backgroundColor)
  const value = s && b ? `rgb(${[0, 1, 2].map(i => Math.round(s[i] * s[3] + b[i] * (1 - s[3]))).join(', ')})` : null
  dimmedCache = { key, value }
  return value
}

/** No scrim shows under reduced motion where the sheet's scrim rides a scroll timeline (src/site/mobile/sheet.css). */
const scrimShows = () => !(document.documentElement.dataset.motion === 'reduce' && CSS.supports('animation-timeline: scroll()'))

export function lockScroll({ scrim = false }: { scrim?: boolean } = {}): () => void {
  const root = document.documentElement
  // overlay scrollbars (phones, macOS default) take zero room: skip body.getBoundingClientRect() and scrim tinting completely
  const gutter = innerWidth - root.clientWidth
  let tint: string | null = null
  if (scrim && gutter > 0 && scrimShows()) tint = dimmed(root)
  if (holds++ === 0) {
    if (gutter > 0 && dropsGutter !== false) {
      const was = pageWidth()
      root.setAttribute('data-scroll-lock', '')
      // a browser that drops the gutter under `overflow: hidden` widens the page: give that room back on the root
      const grew = pageWidth() - was
      dropsGutter = grew > 0
      if (grew > 0) root.style.paddingInlineEnd = `${grew}px`
    } else {
      root.setAttribute('data-scroll-lock', '')
    }
  }
  // the room beside the page (none with overlay scrollbars, as on phones) takes the scrim's colour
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
