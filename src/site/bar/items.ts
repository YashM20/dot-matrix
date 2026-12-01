/**
 * The site bar's places (#40): one list for the bar on the blog and the lab (React, `./SiteBar.tsx`) and the static
 * copy in privacy.html and terms.html (written by `scripts/site/site-bar.ts`). Plain data, no React, so the script
 * can read it. The order follows the app's top bar (src/site/app/bars.tsx): the views, then the lab and the blog.
 */

/** Where the bar is: its nav item (or legal link) is marked `aria-current`. */
export type BarHere = 'blog' | 'post' | 'lab' | 'privacy' | 'terms'

/** A nav item. `flag`: only while that release flag is on; the static legal pages show the default, so they leave it out. */
export interface BarItem { label: string; href: string; flag?: 'make' | 'lab'; here?: BarHere[] }

export const BAR_ITEMS: readonly BarItem[] = [
  { label: 'EXPLORE', href: '/' },
  { label: 'MAKE', href: '/?make', flag: 'make' },
  { label: 'ABOUT', href: '/about/' },
  { label: 'LAB', href: '/lab/', flag: 'lab', here: ['lab'] },
  { label: 'BLOG', href: '/blog/', here: ['blog', 'post'] },
]

/** The legal pages' own pair, in the bar's place slot. */
export const LEGAL_ITEMS: readonly { label: string; href: string; here: BarHere }[] = [
  { label: 'PRIVACY', href: '/privacy', here: 'privacy' },
  { label: 'TERMS', href: '/terms', here: 'terms' },
]

/** `aria-current` for an item: the page itself, or `true` for the section a post sits in (BLOG on a post). */
export const currentFor = (item: { here?: BarHere[] | BarHere }, here: BarHere): 'page' | 'true' | undefined => {
  const on = Array.isArray(item.here) ? item.here.includes(here) : item.here === here
  return !on ? undefined : here === 'post' ? 'true' : 'page'
}

/** The id of the bar's THEME popover (#34, ./ThemeShell.tsx). */
export const THEME_ID = 'bar-theme'
