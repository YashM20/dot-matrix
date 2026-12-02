/**
 * ABOUT (UX U3, docs/UX-PLAN.md §4.1): what this is, the essay, shortcuts and URL params, and the visitor
 * changelog (the old LOG tab). A lazy chunk, like every view but EXPLORE. Its heading is a board title: ABOUT in the
 * engine's dot type, MATRIX as the mono label beside it (#34).
 */
import { useState } from 'react'
import { SHELL_KEYS, SHORTCUTS, URL_PARAMS, type Shortcut } from '../site/shortcuts'
import { Changelog } from './Changelog'
import { useFlag } from '../site/useFlag'
import { useBlurbs } from './useBlurbs'
import { ConceptCredit } from './ConceptCredit'
import { BoardTitle } from './DotName'
import { useAboutAnchors } from './aboutAnchors'
import { NextIcon } from './icons'
import { KeyWords } from './KeyWords'

/** `spoken`: the keys are keyboard keys, so readers hear them as words (KeyWords); URL rows are read as written. */
const Keys = ({ title, rows, spoken = false }: { title: string; rows: readonly Shortcut[]; spoken?: boolean }) => <div className="about-keys">
  <h3>{title}</h3>
  <dl>{rows.map(r => <div key={r.keys}><dt><kbd>{spoken ? <KeyWords keys={r.keys} /> : r.keys}</kbd></dt><dd>{r.does}</dd></div>)}</dl>
</div>

/** `onGo` opens the changelog's in-app links in place (App's view state). */
export function About({ onGo }: { onGo?: (href: string) => void }) {
  const make = useFlag('make'), lab = useFlag('lab'), credit = useBlurbs()?.conceptCredit
  useAboutAnchors()
  // touch screens fold the key tables away (#41, X3): ABOUT opens on what this is, the essay and the changelog
  const [coarse] = useState(() => matchMedia('(pointer: coarse)').matches)
  const keys = <div className="about-cols" id="shortcuts">
    <Keys title="KEYBOARD" rows={SHORTCUTS} spoken />
    <Keys title="URL" rows={make ? URL_PARAMS : URL_PARAMS.filter(r => !r.keys.startsWith('?make'))} />
    <Keys title="DOT SHELL (TYPE HELP)" rows={SHELL_KEYS} spoken />
  </div>
  return <>
    <section className="about-intro" aria-labelledby="about-title">
      <BoardTitle title="ABOUT: MATRIX" id="about-title" />
      <nav className="about-jump" aria-label="On this page"><a href="#credits">CREDITS</a><a href="#shortcuts">SHORTCUTS</a><a href="#changelog">CHANGELOG</a><a href="#coming-up">COMING UP</a></nav>
      <p className="about-lede">MATRIX runs on Dot/480, an interface engine where everything you see is dots. Every card is a field, a function that
        says how bright each point is; a sampler reads it onto a quantized grid of dots, and a renderer (SVG, Canvas or
        WebGL) draws them, live. {make ? 'EXPLORE has the boards; MAKE lets you tune a preset, compose a card from layers, write a field program or paint dots by hand.' : 'EXPLORE has the boards.'}</p>
      <p className="about-links"><a href="/blog/dot-matrix-essay/">HOW IT WORKS<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a><a href="/blog/#guides">GUIDES<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>{lab && <a href="/lab/">Lab: interactive pieces<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a>}<a href="/blog/">Blog: all posts<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a><a href="https://github.com/YashM20/dot-matrix">Source<span className="glyph-mark" aria-hidden="true"><NextIcon /></span></a><a href="/privacy">Privacy</a><a href="/terms">Terms</a></p>
      <div className="about-credits" id="credits">
        <h3>CREDITS</h3>
        {credit && <ConceptCredit credit={credit} full />}
        <p className="concept-credit">Cards built on someone else's work name it on their own page. The full list is in <a href="https://github.com/YashM20/dot-matrix/blob/main/docs/CREDITS.md" target="_blank" rel="noopener">CREDITS.md</a>.</p>
      </div>
      {coarse ? <details className="more about-fold" open={location.hash === '#shortcuts' || undefined}><summary><span>For keyboards and links</span></summary>{keys}</details> : keys}
    </section>
    <Changelog onGo={onGo} />
  </>
}
