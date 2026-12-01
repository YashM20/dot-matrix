/**
 * The site bar's THEME control (#34): a muted icon button and the popover it opens, in the bar's `end` slot. It is
 * the markup only, one copy for both kinds of page: the React bar renders it (`./BarTheme.tsx`), and
 * `scripts/site/site-bar.ts` renders it to static HTML for privacy.html and terms.html.
 * The popover is native (`popover="auto"`: light dismiss, Escape, focus back to the button, the top layer, all with
 * no script), the same panel as the section contents (`.bar-contents` in `./site-bar.css`): under the bar on wide
 * screens, a bottom sheet on phones. Its body starts empty; the app's own theme controls (`./ThemePanel.tsx`, a
 * lazy chunk) fill it on the first open or hover.
 */
import type { ReactNode } from 'react'
import { CloseIcon, ThemeIcon } from '../../components/icons'
import { THEME_ID } from './items'

/** `warm`: called when the pointer or focus reaches the button, so the panel can start loading before the click. */
export function ThemeShell({ children, warm }: { children?: ReactNode; warm?: () => void }) {
  return (
    <>
      <button type="button" className="site-bar-theme" popoverTarget={THEME_ID} aria-controls={THEME_ID} aria-label="Theme" onPointerEnter={warm} onFocus={warm}>
        <ThemeIcon />
      </button>
      <div id={THEME_ID} className="bar-contents bar-theme" popover="auto" role="dialog" aria-label="Theme">
        <div className="bar-contents-head">
          <span>THEME</span>
          <button type="button" className="bar-contents-close" popoverTarget={THEME_ID} popoverTargetAction="hide" aria-label="Close theme"><CloseIcon /></button>
        </div>
        <div className="bar-theme-body">{children}</div>
      </div>
    </>
  )
}
