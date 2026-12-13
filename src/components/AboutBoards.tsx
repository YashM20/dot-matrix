/**
 * ABOUT's board links (#540 part 2, #724): the seven categories by name, each a real link that opens its page in place,
 * then the home page with every board. The about page's static block lists the same categories (`aboutBody`,
 * scripts/site/seo-html.ts).
 */
import { categories } from '../widgets/categories'
import { intent, prefetchCategory } from '../site/prefetch'
import { inPlace } from '../site/inPlace'
import { NextIcon } from './icons'

/** `onGo` opens a category in place (App's view state), as the changelog's links do. */
export function AboutBoards({ onGo }: { onGo?: (href: string) => void }) {
  const go = (href: string) => onGo && inPlace(() => { window.scrollTo(0, 0); onGo(href) })
  return <div className="about-credits" id="boards">
    <h3>BROWSE BY CATEGORY</h3>
    <p className="about-links">
      {categories.map(c => <a key={c.id} href={`/${c.id}/`} title={c.blurb} onClick={go(`/${c.id}/`)} {...intent(prefetchCategory)}>{c.label}</a>)}
      <a href="/" onClick={go('/')}>ALL BOARDS<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>
    </p>
  </div>
}
