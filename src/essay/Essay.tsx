import { Fragment, lazy, type ReactNode } from 'react'
import { DotTitle } from './ui/DotTitle'
import { Figure } from './ui/Lazy'
import { flag } from '../site/flags'
import { usePublishSections, type BarSection } from '../site/bar/sections'
import { boardIds } from '../widgets/manifest'
import { inline, type Inline } from '../blog/markdown'
import { ESSAY_LEDE, ESSAY_SECTIONS, essayOutro, type EssayBlock, type FigId } from './text'

// one chunk per figure, fetched when the figure scrolls near the viewport (module-level: stable identities)
const fig = {
  resolution: lazy(() => import('./figures/FigResolution')),
  pipeline: lazy(() => import('./figures/FigPipeline')),
  quantize: lazy(() => import('./figures/FigQuantize')),
  lattice: lazy(() => import('./figures/FigLattice')),
  accent: lazy(() => import('./figures/FigAccent')),
  departures: lazy(() => import('./figures/FigDepartures')),
  masks: lazy(() => import('./figures/FigMasks')),
  instrument: lazy(() => import('./figures/FigInstrument')),
  light: lazy(() => import('./figures/FigLight')),
  sim: lazy(() => import('./figures/FigSim')),
  flicker: lazy(() => import('./figures/FigFlicker')),
  mirror: lazy(() => import('./figures/FigMirror')),
  ir: lazy(() => import('./figures/FigIR')),
  surfaces: lazy(() => import('./figures/FigSurfaces')),
  agents: lazy(() => import('./figures/FigAgents')),
} satisfies Record<FigId, unknown>

/** The essay's inline markdown (`./text.ts`) as React: code, bold, italics, links (an outside link opens a new tab). */
function Md({ text }: { text: string }) {
  const spans = (c: Inline[]): ReactNode => c.map((x, i) => {
    switch (x.t) {
      case 'text': case 'math': return <Fragment key={i}>{x.s}</Fragment>
      case 'code': return <code key={i}>{x.s}</code>
      case 'b': return <b key={i}>{spans(x.c)}</b>
      case 'i': return <em key={i}>{spans(x.c)}</em>
      case 'a': return /^https?:/.test(x.href) ? <a key={i} href={x.href} target="_blank" rel="noreferrer">{spans(x.c)}</a> : <a key={i} href={x.href}>{spans(x.c)}</a>
    }
  })
  return <>{spans(inline(text))}</>
}
const Sec = ({ id, num, title, children }: { id: string; num: string; title: string; children: ReactNode }) => (
  <section className="sec" id={id} aria-labelledby={`${id}-h`}>
    <DotTitle text={title} num={num} id={`${id}-h`} />
    {children}
  </section>
)

function Block({ b }: { b: EssayBlock }) {
  if ('steps' in b) return <ol className="steps">{b.steps.map((x, i) => <li key={i}><Md text={x.text} /></li>)}</ol>
  if ('credits' in b) return <ul className="credits">{b.credits.map((x, i) => <li key={i}><Md text={x.text} /></li>)}</ul>
  if ('moment' in b) return <p className="moment"><b>Signature moment {b.moment}</b> <b>{b.title}</b> <Md text={b.text} /></p>
  if ('fig' in b) return <Figure id={b.fig} body={fig[b.fig]} minHeight={b.minHeight} wide={b.wide} caption={<Md text={b.text} />} />
  return <p><Md text={b.text} /></p>
}

/** The same list for the site bar's section menu (#40). */
const SECTIONS: readonly BarSection[] = ESSAY_SECTIONS.map(s => ({ id: s.id, title: s.toc }))

/**
 * The essay, as a blog post: `src/blog/Blog.tsx` renders it inside the shared post shell (the site nav, `<main>`,
 * the post line and hero it passes in as `nav`, the "More posts" list and the footer), the same shell as the markdown posts.
 * Its words live in `./text.ts`, which the static HTML block reads too (`scripts/site/seo-html.ts`).
 */
export function Essay({ nav }: { nav: ReactNode }) {
  usePublishSections(SECTIONS)
  return (
    <>
      <header className="hero">
        {nav}
        <DotTitle text="Ditherpunk for UI" level={1} max={10} smooth />
        <p className="lede">{ESSAY_LEDE.text}</p>
        <nav className="toc" aria-label="Sections">
          <ol>{ESSAY_SECTIONS.map(({ id, toc }, i) => <li key={id}><a href={`#${id}`}><span>{String(i + 1).padStart(2, '0')}</span>{toc}</a></li>)}</ol>
        </nav>
      </header>
      {ESSAY_SECTIONS.map(s => (
        <Sec key={s.id} id={s.id} num={s.num} title={s.title}>
          {s.blocks.map((b, i) => <Block key={i} b={b} />)}
          {s.id === 'credits' && <p className="outro"><Md text={essayOutro(boardIds.length, flag('make'))} /></p>}
        </Sec>
      ))}
    </>
  )
}
