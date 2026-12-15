import { warmComponent } from '../../hooks/warmComponent'

/**
 * The header THEME popover's content, its own chunk (ThemeButton.tsx): warmed on pointerenter, focus and pointerdown,
 * and cached directly so an open renders synchronously without React 19's 300 ms Suspense fallback throttle (#683).
 * The command layer fills it once it has mounted (#753): ThemePicker is one of the layer's own imports, so that costs
 * no fetch. Before then a quick first click met an empty slot, as the import resolves in a later task, and the popover
 * showed a frame or two after the click's own frame.
 */
export const themePopover = warmComponent(() => import('./ThemePicker').then(m => m.ThemePopover))
