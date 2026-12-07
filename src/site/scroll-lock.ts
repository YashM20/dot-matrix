/**
 * The page's one scroll lock (#576): a sheet, the phone editor and the HIVE game stop the page under them from
 * scrolling through here, never with their own `overflow: hidden`. It sets `data-scroll-lock` on `<html>`, and
 * src/site/scroll.css turns that into `overflow: hidden` while the root keeps its scrollbar's room
 * (`scrollbar-gutter: stable`), so nothing on the page moves sideways when a layer opens or closes. Where a browser
 * drops that gutter under `overflow: hidden`, the lock pads the root by the width the page gained. `--lock-gutter`
 * on the root is that room while locked, so a full-screen layer can cover it (src/site/mobile/sheet.css). Counted: the page
 * unlocks when the last layer that locked it lets go, and each release works once.
 */
let holds = 0

const pageWidth = () => document.body.getBoundingClientRect().width

export function lockScroll(): () => void {
  const root = document.documentElement
  if (holds++ === 0) {
    const was = pageWidth()
    root.setAttribute('data-scroll-lock', '')
    // a browser that drops the gutter under `overflow: hidden` widens the page: give that room back on the root
    const grew = pageWidth() - was
    if (grew > 0) root.style.paddingInlineEnd = `${grew}px`
    // the room beside the page: a full-screen layer (a sheet's scrim) runs on over it to the window's edge
    root.style.setProperty('--lock-gutter', `${Math.max(0, innerWidth - pageWidth())}px`)
  }
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--holds > 0) return
    root.removeAttribute('data-scroll-lock')
    root.style.paddingInlineEnd = ''
    root.style.removeProperty('--lock-gutter')
  }
}
