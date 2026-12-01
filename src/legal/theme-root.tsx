/**
 * The THEME popover's controls on the legal pages (#34), loaded by `./bar-theme.ts` on first use: a React root in the
 * popover's body with the same panel as the blog's bar (src/site/bar/ThemePanel.tsx).
 */
import '../lib/trusted' // the Trusted Types policies (#149), as every page entry
import { createRoot } from 'react-dom/client'
import { ThemePanel } from '../site/bar/ThemePanel'

export function mount(pop: HTMLElement): void {
  const body = pop.querySelector('.bar-theme-body')
  if (body) createRoot(body).render(<ThemePanel />)
}
