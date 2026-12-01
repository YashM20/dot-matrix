/**
 * The legal pages' only module (#34): it wakes the site bar's THEME popover. privacy.html and terms.html are static
 * (their bar is a copy written by scripts/site/site-bar.ts), and the popover opens with no script at all. This loads
 * the app's theme controls into it (`./theme-root.tsx`, with React, as a separate chunk) only on the first hover,
 * focus or open, so a visit that never touches THEME runs nothing but the boot script and this.
 */
// found by class, with no import, so the page's first load is this one small file
const pop = document.querySelector<HTMLElement>('.site-bar .bar-theme'), btn = document.querySelector('.site-bar .site-bar-theme')
let started = false
const start = () => {
  if (started || !pop) return
  started = true
  import('./theme-root').then(m => m.mount(pop), () => { started = false })
}
pop?.addEventListener('beforetoggle', e => { if ((e as ToggleEvent).newState === 'open') start() })
btn?.addEventListener('pointerenter', start)
btn?.addEventListener('focus', start)
