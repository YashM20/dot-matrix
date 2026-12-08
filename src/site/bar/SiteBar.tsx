/**
 * The site bar (#40): one bar for the pages outside the app (the blog and its posts, the lab), on the app top bar's
 * tokens, sticky (`./site-bar.css`), in the same place as the app's (one layout for both, `./bar-layout.css`). The brand goes home; the place slot holds the section indicator on a post;
 * the nav marks where you are with `aria-current`. privacy.html and terms.html carry a static copy of the same markup
 * (`scripts/site/site-bar.ts` writes it from `./items.ts` and `pnpm check` keeps it in step).
 * `end`: a slot after the nav for the bar's controls: the THEME button (`./BarTheme.tsx`, #34) on every page that has one.
 * On a phone its popovers (the contents, THEME) are bottom sheets, and history entries while open: Back closes them (#38).
 */
import { useEffect, useRef, type ReactNode } from 'react'
import { flag } from '../flags'
import { popoverEntry } from '../history'
import { BAR_ITEMS, currentFor, type BarHere } from './items'
import { SectionMenu } from './SectionMenu'
import { useSections } from './sections'
// the styles (./site-bar.css) come through src/essay/essay.css, so each page keeps one stylesheet

/** Where the bar's popovers are bottom sheets (./site-bar.css). */
const SHEET = '(max-width: 640px)'

export function SiteBar({ here, end }: { here: BarHere; end?: ReactNode }) {
  const sections = useSections()
  const links = BAR_ITEMS.filter(i => !i.flag || flag(i.flag)).map(i => <a key={i.href} href={i.href} aria-current={currentFor(i, here)}>{i.label}</a>)
  const menu = here === 'post' && sections.length > 0
  const bar = useRef<HTMLElement>(null)
  useEffect(() => {
    const offs = [...bar.current?.querySelectorAll<HTMLElement>('.bar-contents') ?? []].map(el => popoverEntry(el, SHEET))
    return () => { for (const off of offs) off() }
  }, [menu])
  return (
    <header ref={bar} className={menu ? 'site-bar site-bar--post' : 'site-bar'}>
      {/* the start, the nav and the end: the shared header layout's three columns (./bar-layout.css, #577) */}
      <div className="bar-start">
        <a className="brand" href="/" aria-label="MATRIX home"><i className="mark" aria-hidden="true" />MATRIX</a>
        {menu && <SectionMenu sections={sections} site={links} />}
      </div>
      <nav className="site-bar-nav" aria-label="Site">{links}</nav>
      <div className="bar-end">{end}</div>
    </header>
  )
}
