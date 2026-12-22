/**
 * The card page's side panel (./WidgetPage.tsx): the card's number, its name in dot type, the blurb, a typing card's
 * field, the like row, the credits, the toolbar, the facts table, the sideways links and the "How it's made" line.
 *
 * On a phone's cold load and on an open from a board, ALL or a category, the page mounts this after its card (#794):
 * the first commit draws the top bar and the card, and the panel follows in a transition, which React renders in
 * slices that yield to the browser. The page's first render was one task of 33 to 50 ms on CI's runners (about 190 ms
 * at 4x CPU) with all of it in. On a cold load the built page's static copy of its words (scripts/site/rail-html.ts)
 * stays on screen until the panel lands; after an in-app open the panel fades in (`late`). A desktop's cold load and a
 * step between two cards draw the panel with the card (WidgetPage.tsx, `railStart`).
 * The panel removes the copy in the commit that draws it, and only then is the page settled (`settle`, #617): the
 * idle-time chunks wait for the card and its text.
 */
import { useEffect, useLayoutEffect, useState, type ReactNode, type Ref, type RefObject } from 'react'
import { DotName } from '../DotName'
import { boardLabel } from '../../widgets/manifest'
import { cardChips, type WidgetMeta } from '../../widgets/meta'
import { creditsOf, type WidgetPreset } from '../../widgets/types'
import type { ResolvedWidget } from '../../site/routes'
import { ConceptCredit } from '../ConceptCredit'
import { conceptCredit, hasConcept } from '../../widgets/blurbs'
import { onSettled, settle } from '../../site/settle'
import { WidgetLike } from '../likes/slot'
import { TypeField } from './TypeField'
import { CardTagMark } from '../CardTag'
import { useCardTag } from '../useCardTag'
import { CardActions } from './WidgetActions'
import { CardLinks } from './CardLinks'
import { tryLine } from '../../widgets/try'
import { grouped } from '../../lib/grouped'

/** True once the card's facts were sampled (`dots: -1` until then, see WidgetPage.tsx). */
const sampled = (m: WidgetMeta) => m.dots >= 0

export interface CardRailProps {
  w: ResolvedWidget
  preset: WidgetPreset
  /** The board's cards, deduplicated, for the steps and the related links. */
  items: readonly WidgetPreset[]
  /** The card's place on its board (0-based). */
  index: number
  name: string
  meta: WidgetMeta
  /** The data the card shows now (live values, typed words, held keys), so exports and REMIX match the stage. */
  cardData?: Record<string, number>
  onTyped: (v: Record<string, number> | undefined) => void
  stage: RefObject<HTMLElement | null>
  factsRef: Ref<HTMLDListElement>
  xrayOn: boolean
  xray: boolean
  /** Drawn a few frames after its card on an in-app open: it fades in rather than popping in. */
  late?: boolean
  onOpen: (slug: string) => void
  onBoard: (board: string, slug?: string) => void
  onHome?: () => void
  onCategory?: (id: string) => void
}

export function CardRail({ w, preset, items, index, name, meta, cardData, onTyped, stage, factsRef, xrayOn, xray, late, onOpen, onBoard, onHome, onCategory }: CardRailProps) {
  const tag = useCardTag(preset.id)
  // the built page's static copy (scripts/site/rail-html.ts, #617) goes in the commit that draws this panel's words
  useLayoutEffect(() => { document.querySelector('.dot-rail')?.remove() }, [])
  // the page is up: the idle-time chunks App held for a cold card page load now (#617)
  useEffect(() => { settle() }, [])
  // the concept credit lives on each card's page (the board view shows none): the card's own `concept`, else its board's
  // default. The blurbs chunk comes with this page's (a static import, so the page's preload hints fetch it beside the
  // board): the credit is a phone's largest text in the first screen, and it used to wait one more round trip (#617)
  const concept = hasConcept(w.board, preset) ? conceptCredit : undefined
  return <aside className={late ? 'wp-rail wp-rail--late' : 'wp-rail'} aria-label="About this card">
    {/* the card's number, then NEW or UPDATED when a recent release added or reworked it (#498) */}
    <p className="wp-eyebrow">{boardLabel(w.board)} · {String(index + 1).padStart(2, '0')}{tag && <CardTagMark tag={tag} quiet={false} />}</p>
    <h1 id="wp-title"><span className="sr-only">{name}</span><DotName text={name} pitch={4} box="rail" /></h1>
    <p className="wp-blurb">{meta.blurb}</p>
    {preset.typing && <TypeField typing={preset.typing} onText={onTyped} />}
    <WidgetLike uid={w.uid} name={name} />
    {creditsOf(preset).map(c => <p key={c.source} className="wp-credit">by {c.by.join(', ')} · <a className="wp-link" href={c.source} target="_blank" rel="noopener noreferrer">{c.title}</a>{c.note && <> · {c.note}</>}</p>)}
    {concept && <ConceptCredit credit={concept} />}
    <CardActions w={w} preset={preset} name={name} cardData={cardData} stageRef={stage} xrayOn={xrayOn} xray={xray} onBoard={onBoard} />
    <CardFacts w={w} meta={meta} phone={preset.narrow?.grid} onBoard={onBoard} factsRef={factsRef} />
    <CardLinks slug={w.slug} board={w.board} name={preset.name} items={items} onOpen={onOpen} onBoard={onBoard} onHome={onHome} onCategory={onCategory} />
    <CardMade key={w.slug} slug={w.slug} />
  </aside>
}

/**
 * The card's "How it’s made" line (#540, src/widgets/made.ts), last in the rail so its arrival moves nothing. Its words
 * load after the page has drawn its card and text (`onSettled`, #617): a static import put them in this page's chunk
 * and cost the card page's largest paint on a phone. The static block (scripts/site/seo-html.ts) carries the line from
 * the start.
 */
function CardMade({ slug }: { slug: string }) {
  const [made, setMade] = useState<[string, string]>()
  useEffect(() => {
    let live = true
    const stop = onSettled(() => void import('../../widgets/made').then(m => { const line = m.madeLine(slug); if (live && line) setMade([m.MADE, line]) }, () => {}))
    return () => { live = false; stop() }
  }, [slug])
  return made ? <dl className="wp-facts wp-made"><div><dt>{made[0]}</dt><dd>{made[1]}</dd></div></dl> : null
}

/** What the card does (plain labels, not controls, #185), then the facts table, led by the Try line (#540). */
function CardFacts({ w, meta, phone, onBoard, factsRef }: { w: ResolvedWidget; meta: WidgetMeta; phone?: { cols: number; rows: number }; onBoard: (board: string, slug?: string) => void; factsRef?: Ref<HTMLDListElement> }) {
  const chips = cardChips(meta)
  const tryIt = tryLine(w.slug)
  const facts: [string, ReactNode][] = [
    ...(tryIt ? [['Try', tryIt] as [string, string]] : []),
    ['Board', <a key="b" className="wp-link" href={`/${w.board}/`} onClick={e => { if (e.button === 0 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); onBoard(w.board, w.slug) } }}>{boardLabel(w.board)}</a>],
    ['Kind', meta.group],
    // a card with a phone form (#467) names that grid too
    ['Grid', `${meta.grid.cols} × ${meta.grid.rows} dots${phone ? `, ${phone.cols} × ${phone.rows} on a phone` : ''} · ${meta.grid.pitch} px pitch`],
    ['Dots lit', sampled(meta) ? grouped(meta.dots) : '…'],
    ['Renderer', sampled(meta) ? meta.renderer.toUpperCase() : '…'],
    ['Layers', sampled(meta) ? `${meta.layerCount} · ${meta.layers.join(', ')}` : '…'],
    ...(meta.controls.length ? [['Controls', meta.controls.join(', ')] as [string, string]] : []),
    ['Tags', meta.tags.join(' · ')],
    ['Id', <span key="i" className="wp-ids"><code>{w.slug}</code> <code title="Permanent short id">{w.uid}</code></span>],
  ]
  return <>
    {chips.length > 0 && <ul className="wp-chips" aria-label="What it does">{chips.map(c => <li key={c}>{c}</li>)}</ul>}
    <dl className="wp-facts" ref={factsRef}>{facts.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
  </>
}
