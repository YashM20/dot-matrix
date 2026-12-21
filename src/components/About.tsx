/**
 * ABOUT (UX U3, docs/UX-PLAN.md §4.1): what this is, the essay, shortcuts and URL params, and the visitor
 * changelog (the old LOG tab). A lazy chunk, like every view but EXPLORE. Its heading is a board title: ABOUT in the
 * engine's dot type, MATRIX as the mono label beside it (#34).
 */
import { useState } from 'react'
import { Changelog } from './Changelog'
import { useFlag } from '../site/useFlag'
import { conceptCredit } from '../widgets/blurbs'
import { ConceptCredit } from './ConceptCredit'
import { BoardTitle } from './DotName'
import { useAboutAnchors } from './aboutAnchors'
import { NextIcon } from './icons'
import { openAmbient } from '../site/ambient-open'
import { KeyTables } from './KeyTables'
import { AboutBoards } from './AboutBoards'
import { ABOUT_JUMP, ABOUT_TITLE, aboutLede } from './aboutText'
import { useHeadHold } from './headHold'
import './About.css'

/** `onGo` opens the changelog's in-app links in place (App's view state). On a cold phone load the page's static head
 * paints its words first (#780). */
export function About(props: { onGo?: (href: string) => void }) {
  return useHeadHold() ? <div className="view-loading" aria-busy="true" /> : <AboutPage {...props} />
}

function AboutPage({ onGo }: { onGo?: (href: string) => void }) {
  const make = useFlag('make'), lab = useFlag('lab'), ambient = useFlag('ambient')
  useAboutAnchors()
  // touch screens fold the key tables away (#41, X3): ABOUT opens on what this is, the essay and the changelog
  const [coarse] = useState(() => matchMedia('(pointer: coarse)').matches)
  const keys = <div className="about-cols" id="shortcuts"><KeyTables make={make} /></div>
  return <>
    <section className="about-intro" aria-labelledby="about-title">
      <BoardTitle title={ABOUT_TITLE} id="about-title" />
      <nav className="about-jump" aria-label="On this page">{ABOUT_JUMP.map(([id, label]) => <a key={id} href={`#${id}`}>{label}</a>)}</nav>
      <p className="about-lede">{aboutLede(make)}</p>
      <p className="about-links"><a href="/blog/dot-matrix-essay/">HOW IT WORKS<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a><a href="/blog/#guides">GUIDES<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>{lab && <a href="/lab/">Lab: interactive pieces<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>}<a href="/blog/">Blog: all posts<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>{ambient && <a href="/?ambient" onClick={e => { e.preventDefault(); openAmbient() }}>Today's card, full screen<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>}<a href="https://github.com/YashM20/dot-matrix">Source<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      <AboutBoards onGo={onGo} />
      <div className="about-credits" id="credits">
        <h3>CREDITS</h3>
        {/* its words come with this page: from a later chunk they pushed the key tables down (CLS 0.024, #804) */}
        <ConceptCredit credit={conceptCredit} full />
        <p className="concept-credit">Cards built on someone else's work name it on their own page. The full list is in <a href="https://github.com/YashM20/dot-matrix/blob/main/docs/CREDITS.md" target="_blank" rel="noopener">CREDITS.md</a>.</p>
      </div>
      {coarse ? <details className="more about-fold" open={location.hash === '#shortcuts' || undefined}><summary><span>For keyboards and links</span></summary>{keys}</details> : keys}
    </section>
    <Changelog onGo={onGo} />
  </>
}
