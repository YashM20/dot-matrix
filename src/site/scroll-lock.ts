/**
 * The page's one scroll lock (#576): a sheet, the phone editor and the HIVE game stop the page under them from
 * scrolling through here, never with their own `overflow: hidden`. It sets `data-scroll-lock` on `<html>`, and
 * src/site/scroll.css turns that into `overflow: hidden` while the root keeps its scrollbar's room
 * (`scrollbar-gutter: stable`), so nothing on the page moves sideways when a layer opens or closes. Counted: the page
 * unlocks when the last layer that locked it lets go, and each release works once.
 */
let holds = 0

export function lockScroll(): () => void {
  const root = document.documentElement
  if (holds++ === 0) root.setAttribute('data-scroll-lock', '')
  let held = true
  return () => {
    if (!held) return
    held = false
    if (--holds === 0) root.removeAttribute('data-scroll-lock')
  }
}
