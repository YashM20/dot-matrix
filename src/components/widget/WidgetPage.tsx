/**
 * The single-widget page (docs/SHARE-PLAN.md §4): `/widget/<slug>/`, `/widget/<uid>/`, `/<uid>` and the old
 * `?card=` all land here (src/site/routes.ts). Lazy: the catalog, the metadata and the export helpers load with
 * it, never in the first load; the page loads only its own board, and the export code on the first export (#214). On a desktop the page is an app that fits the screen (#183): a top bar (back to the
 * board, previous / next), the card on a stage that scales to fit, and a side panel with the name, the blurb, the
 * grouped actions (export, share and remix, MORE), the like button and the facts; the panel scrolls on its own.
 * Phones stack it. X-RAY shows only while its flag is on. A missing widget is noindex.
 */
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode, type Ref, type RefObject } from 'react'
import { DotName } from '../DotName'
import { dot480 } from '../../engine/theme/tokens'
import { boardIds, boardLabel, cachedBoard, loadBoard, resolveCardId, type BoardDef } from '../../widgets/manifest'
import { catalog } from '../../widgets/catalog'
import { categoryById } from '../../widgets/categories'
import { deriveWidgetMeta, parseSampledFacts, type SampledFacts, type WidgetMeta } from '../../widgets/meta'
import { cardFact } from '../../widgets/facts'
import { creditsOf, type WidgetPreset } from '../../widgets/types'
import { canonicalWidgetUrl, resolveWidget, widgetPath, type ResolvedWidget, type WidgetRoute } from '../../site/routes'
import { setNoIndex, setPageMeta } from '../../site/meta'
import { widgetPageMeta, widgetTitle } from '../../site/widget-meta'
import { replaceUrl } from '../../site/safe-url'
import { entryOrigin } from '../../site/history'
import { useFlag } from '../../site/useFlag'
import { useXR } from '../xray/store'
import type { Source } from '../../data/source'
import { pick, useLiveData } from '../../data/useLiveData'
import { DotWidget } from '../DotWidget'
import { ConceptCredit } from '../ConceptCredit'
import { conceptCredit, hasConcept } from '../../widgets/blurbs'
import { onSettled, settle } from '../../site/settle'
import { LoadFailed } from '../LoadBoundary'
import { Pill, PillBar, PillButton } from './PillBar'
import { BackIcon, NextIcon, PrevIcon } from '../icons'
import { WidgetLike } from '../likes/slot'
import { readLikes } from '../likes/early'
import { railPainted, railShowing } from './railHold'
import { TypeField } from './TypeField'
import { CardTagMark } from '../CardTag'
import { useCardTag } from '../useCardTag'
import { useHeldKeys } from './heldKeys'
import { noteHeldKey } from '../../hooks/useControlInput'
import { CardActions } from './WidgetActions'
import { CardLinks } from './CardLinks'
import { tryLine } from '../../widgets/try'
import './WidgetPage.css'

export interface WidgetPageProps {
  route: WidgetRoute
  /** Open another widget (previous / next): pushes `/widget/<slug>/`. */
  onOpen: (slug: string) => void
  /** Back to a board, scrolled to `slug`. */
  onBoard: (board: string, slug?: string) => void
  /** Back through history to the place that opened this card in the app (ALL with its filters and scroll, or a board; #693). */
  onBack?: () => void
  /** Home (ALL), for the breadcrumb's first step; without it that link loads `/`. */
  onHome?: () => void
  /** A category's page (#724: the breadcrumb's category). */
  onCategory?: (id: string) => void
}

/** `follows`: `meta` is sampled again after the first paint, once the facts table shows (`table`: a time-of-day card's
 * build facts) or at once (`now`: an in-app open, drawn first with no sampled facts). */
type Loaded = { w: ResolvedWidget; preset: WidgetPreset; items: WidgetPreset[]; meta: WidgetMeta; sources?: readonly Source[]; follows?: 'table' | 'now' }
/** Board sources a widget page subscribes to as well (X1): the pond's day (`?day=`, the opt-in age), the light hub and the world feeds. */
const PAGE_SOURCES = new Set(['pond-day', 'light', 'iss', 'quakes'])
/**
 * No facts yet (`dots: -1`): an in-app open draws the card first and samples it in a task after that paint, so the
 * sample never sits in front of the card. Until then the page shows no dot count, layers or renderer.
 */
const UNSAMPLED: SampledFacts = { dots: -1, layerCount: 0, layers: [], ir: false, renderer: 'svg', keywords: [] }
const sampled = (m: WidgetMeta) => m.dots >= 0
/**
 * The card's sampled facts from a prebuilt page (postbuild's `data-facts`), when the page is this card's: the build
 * already drew and sampled it, so a cold load skips that second draw on the main thread (#651). `follows`: they follow
 * the time of day (`data-facts-follow`), so the page samples the card again later.
 */
function builtFacts(slug: string): { facts: SampledFacts; follows: boolean } | undefined {
  const hint = document.querySelector<HTMLMetaElement>('meta[name="dot480:widget"]')
  const facts = hint?.dataset.slug === slug ? parseSampledFacts(hint.dataset.facts) : undefined
  return facts && { facts, follows: hint!.dataset.factsFollow !== undefined }
}
type State = { status: 'loading' } | { status: 'missing' } | { status: 'failed' } | ({ status: 'ok' } & Loaded)

function buildState(w: ResolvedWidget, b: BoardDef): State {
  const items = b.items.filter((p, i) => b.items.findIndex(q => q.id === p.id) === i), preset = items.find(p => p.id === w.slug)
  if (!preset) return { status: 'missing' }
  const built = builtFacts(w.slug) ?? cardFact(w.slug)
  const meta = deriveWidgetMeta(preset, { uid: w.uid, board: w.board }, dot480, built?.facts ?? UNSAMPLED)
  const sources = b.sources?.filter(s => PAGE_SOURCES.has(s.id))
  return { status: 'ok', w, preset, items, meta, sources: sources?.length ? sources : undefined, follows: !built ? 'now' : built.follows ? 'table' : undefined }
}

export function WidgetPage({ route, onOpen, onBoard, onBack, onHome, onCategory }: WidgetPageProps) {
  const { key, scope } = route
  const w = useMemo(() => resolveWidget({ key, scope }, catalog, resolveCardId), [key, scope])
  // the card's board already loaded (an open from a board or ALL, PREV / NEXT): the page draws on its first render, with
  // no loading frame in between
  const sync = useMemo<{ slug: string; state: State } | undefined>(() => {
    if (!w) return undefined
    const b = cachedBoard(w.board)
    return b ? { slug: w.slug, state: buildState(w, b) } : undefined
  }, [w])
  const [result, setResult] = useState<{ slug: string; state: State }>()
  // the likes read goes out while the board loads, so the rail knows on its first paint whether to hold the like row (#758)
  useEffect(() => { void readLikes() }, [])
  useEffect(() => {
    if (!w) { setPageMeta(); return }
    const finish = (s: State) => {
      if (s.status !== 'ok') return
      // the address bar shows the canonical slug URL (uid, old slug and ?card= forms are normalised in place)
      const want = canonicalWidgetUrl(w, location.search) + location.hash
      if (want !== location.pathname + location.search + location.hash) replaceUrl(want)
      setPageMeta(widgetPageMeta(s.meta))
    }
    if (sync?.slug === w.slug) { finish(sync.state); return }
    let live = true
    loadBoard(w.board).then(b => {
      if (!live) return
      const s = buildState(w, b)
      setResult({ slug: w.slug, state: s })
      finish(s)
    }, () => { if (live) setResult({ slug: w.slug, state: { status: 'failed' } }) }) // the chunk didn't load (after the loader's retries)
    return () => { live = false }
  }, [w, sync])
  // the built page's static rail paints its words before this page draws over it (./railHold.ts, #764)
  const [held, setHeld] = useState(railShowing)
  useEffect(() => {
    if (!held) return
    let live = true
    void railPainted().then(() => { if (live) setHeld(false) })
    return () => { live = false }
  }, [held])
  const state: State = !w ? { status: 'missing' } : held ? { status: 'loading' } : sync?.slug === w.slug ? sync.state : result?.slug === w.slug ? result.state : { status: 'loading' }
  const missing = state.status === 'missing'
  useEffect(() => { if (!missing) return; setNoIndex(true); return () => setNoIndex(false) }, [missing])
  // the page is up (missing and failed included): the idle-time chunks App held for a cold card page load now (#617)
  useEffect(() => { if (state.status !== 'loading') settle() }, [state.status])
  // the built page's static rail (scripts/site/rail-html.ts, #617) goes in the commit that draws this page's own text
  useLayoutEffect(() => { if (state.status !== 'loading') document.querySelector('.dot-rail')?.remove() }, [state.status])

  if (state.status === 'loading') return <section className="wp" aria-busy="true"><div className="wp-loading" /></section>
  if (state.status === 'missing' || state.status === 'failed') return <section className="wp wp--missing">
    <PillBar label="Navigation" className="wp-top"><Pill><PillButton label="BOARDS" icon={<BackIcon />} title="Back to the boards" href="/" onClick={() => onBoard(boardIds[0])} /></Pill></PillBar>
    {state.status === 'failed'
      ? <div className="wp-missing"><LoadFailed what="This card" /></div>
      : <div className="wp-missing"><h1>No widget “{route.key}”</h1><p>It may have been renamed or removed. Every card is on one of the boards.</p></div>}
  </section>
  return <Loaded key={state.w.slug} {...state} onOpen={onOpen} onBoard={onBoard} onBack={onBack} onHome={onHome} onCategory={onCategory} />
}

function Loaded({ w, preset, items, meta: built, sources, follows, onOpen, onBoard, onBack, onHome, onCategory }: Loaded & Omit<WidgetPageProps, 'route'>) {
  const live = useLiveData(sources)
  const factsRef = useRef<HTMLDListElement>(null), meta = useFollowedFacts(follows, factsRef, preset, w) ?? built
  // a card that sets words (`typing`): the field's text, as card data
  const [typed, setTyped] = useState<Record<string, number>>()
  // a game card's held keys (`keys`), as card data
  const held = useHeldKeys(preset.keys)
  // a held key going down is the visitor's press: a reduced-motion still it re-samples may start the card's game. A
  // layout effect, so it lands before the card's own effect reads it (#534)
  useLayoutEffect(() => { if (held && Object.values(held).some(v => v > 0)) noteHeldKey() }, [held])
  const stage = useRef<HTMLElement>(null)
  const xrayOn = useFlag('xray')
  const xray = useXR(s => s.global || s.on.size > 0)
  const i = items.findIndex(p => p.id === preset.id), prev = items[(i - 1 + items.length) % items.length], next = items[(i + 1) % items.length]
  const name = widgetTitle(preset.name), tag = useCardTag(preset.id)
  const pitch = (preset.grid.pitch ?? dot480.gridPx) * 2
  // the data the card shows now (live values, typed words, held keys), so the stage, exports and REMIX match
  const cardData = sources || typed || held ? { ...(sources ? pick(live, preset.defaults) : {}), ...typed, ...held } : undefined

  // ← → walk the board (not while typing, scrubbing the frozen clock, or inside the card's own controls); one
  // listener for the page's life, reading the current neighbours
  const onKey = useEffectEvent((e: KeyboardEvent) => {
    if (items.length < 2 || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return
    const el = e.target as HTMLElement | null
    if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.closest('.dot-card, [role="toolbar"], .pal-backdrop, .tm-bar'))) return
    if (document.querySelector('.pal-backdrop, .pal-shell')) return
    e.preventDefault()
    onOpen((e.key === 'ArrowLeft' ? prev : next).id)
  })
  useEffect(() => {
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  // the concept credit lives on each card's page (the board view shows none): the card's own `concept`, else its board's
  // default. The blurbs chunk comes with this page's (a static import, so the page's preload hints fetch it beside the
  // board): the credit is a phone's largest text in the first screen, and it used to wait one more round trip (#617)
  // opened in the app from ALL, a category (#724) or a board (#693): the back pill names that place and goes back to its
  // history entry, so ALL keeps its filters and scroll and a category its scroll. Else it goes to the card's board
  const from = entryOrigin()?.from, fromAll = from === 'all', cat = from ? categoryById(from) : undefined, back = from && boardIds.includes(from) ? from : w.board
  const canPop = !!onBack && (fromAll || !!cat || back === from)
  const backLabel = fromAll ? 'ALL' : cat ? cat.label : boardLabel(back), backHref = fromAll ? '/' : cat ? `/${cat.id}/` : `/${back}/`
  const backTitle = fromAll ? 'Back to all cards' : cat ? `Back to ${cat.label}` : `Back to the ${boardLabel(back)} board`
  const concept = hasConcept(w.board, preset) ? conceptCredit : undefined
  return <section className="wp" aria-labelledby="wp-title">
    <PillBar label="Navigation" className="wp-top">
      <Pill><PillButton label={backLabel} icon={<BackIcon />} title={backTitle} href={backHref} onClick={() => (canPop ? onBack!() : onBoard(back, w.slug))} /></Pill>
      {/* a one-card board has no other card to step to (#540): its page links the next board instead (CardLinks) */}
      {items.length > 1 && <Pill className="wp-step">
        <PillButton label="PREV" icon={<PrevIcon />} iconOnly kbd="←" title={`Previous card: ${widgetTitle(prev.name)}`} href={widgetPath(prev.id)} onClick={() => onOpen(prev.id)} />
        <span className="wp-count" aria-label={`card ${i + 1} of ${items.length}`}>{i + 1}/{items.length}</span>
        <PillButton label="NEXT" icon={<NextIcon />} iconOnly kbd="→" title={`Next card: ${widgetTitle(next.name)}`} href={widgetPath(next.id)} onClick={() => onOpen(next.id)} />
      </Pill>}
    </PillBar>
    <div className="wp-main">
      {/* the stage is a size container: the card takes the most it can of it at its own aspect (#183) */}
      <div className="wp-stagebox"><figure className="wp-stage" ref={stage} style={{ '--wp-max': `${preset.grid.cols * pitch + 32}px`, '--wp-ar': preset.grid.cols / preset.grid.rows } as CSSProperties}>
        <DotWidget type={preset.id} preset={preset} density={pitch} data={cardData} />
        {/* the figure legend (docs/LAYOUT-THEME-PLAN.md §1c #14) */}
        <figcaption className="fig-cap"><b>FIG {String(i + 1).padStart(2, '0')}</b>{w.slug} · {meta.grid.cols} × {meta.grid.rows} dots · {meta.grid.pitch} px · <span className="wp-renderer">{sampled(meta) ? meta.renderer.toUpperCase() : '…'}</span></figcaption>
      </figure></div>
      <aside className="wp-rail" aria-label="About this card">
        {/* the card's number, then NEW or UPDATED when a recent release added or reworked it (#498) */}
        <p className="wp-eyebrow">{boardLabel(w.board)} · {String(i + 1).padStart(2, '0')}{tag && <CardTagMark tag={tag} quiet={false} />}</p>
        <h1 id="wp-title"><span className="sr-only">{name}</span><DotName text={name} pitch={4} /></h1>
        <p className="wp-blurb">{meta.blurb}</p>
        {preset.typing && <TypeField typing={preset.typing} onText={setTyped} />}
        <WidgetLike uid={w.uid} name={name} />
        {creditsOf(preset).map(c => <p key={c.source} className="wp-credit">by {c.by.join(', ')} · <a className="wp-link" href={c.source} target="_blank" rel="noopener noreferrer">{c.title}</a>{c.note && <> · {c.note}</>}</p>)}
        {concept && <ConceptCredit credit={concept} />}
        <CardActions w={w} preset={preset} name={name} cardData={cardData} stageRef={stage} xrayOn={xrayOn} xray={xray} onBoard={onBoard} />
        <CardFacts w={w} meta={meta} phone={preset.narrow?.grid} onBoard={onBoard} factsRef={factsRef} />
        <CardLinks slug={w.slug} board={w.board} name={preset.name} items={items} onOpen={onOpen} onBoard={onBoard} onHome={onHome} onCategory={onCategory} />
        <CardMade key={w.slug} slug={w.slug} />
      </aside>
    </div>
  </section>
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

/**
 * Facts that follow the time of day (#651): the page shows the build's, sampled at a pinned time, and samples the card
 * again at the visitor's time once the facts table comes on screen, after a frame, when the main thread is idle. So the
 * second draw never sits in front of a paint or a tap, and a phone that never scrolls down to the table never pays for
 * it. The rows keep their shape, so nothing moves; "Dots lit" may change by a few dots. An in-app open (`now`) has no
 * built facts: it samples the same way after its first frame, wherever the table is. Undefined until then (and for
 * every other card).
 */
function useFollowedFacts(follows: Loaded['follows'], table: RefObject<HTMLElement | null>, preset: WidgetPreset, w: ResolvedWidget): WidgetMeta | undefined {
  const [fresh, setFresh] = useState<WidgetMeta>()
  useEffect(() => {
    if (!follows) return
    let frame = 0, stop: (() => void) | undefined, done = false
    const el = table.current, io = follows === 'table' && el && typeof IntersectionObserver === 'function'
      ? new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) run() }) : undefined
    function run() {
      if (done) return
      done = true
      io?.disconnect()
      frame = requestAnimationFrame(() => { stop = whenIdle(() => setFresh(deriveWidgetMeta(preset, { uid: w.uid, board: w.board }, dot480))) })
    }
    if (io && el) io.observe(el)
    else run()
    return () => { done = true; io?.disconnect(); cancelAnimationFrame(frame); stop?.() }
  }, [follows, table, preset, w])
  return fresh
}

/** Run `fn` when the main thread is idle, at most 2 s on (a short timer where requestIdleCallback is missing: Safari). */
function whenIdle(fn: () => void): () => void {
  if (typeof requestIdleCallback === 'function') { const id = requestIdleCallback(fn, { timeout: 2000 }); return () => cancelIdleCallback(id) }
  const id = window.setTimeout(fn, 50); return () => clearTimeout(id)
}

/** What the card does (plain labels, not controls, #185), then the facts table, led by the Try line (#540). */
function CardFacts({ w, meta, phone, onBoard, factsRef }: { w: ResolvedWidget; meta: WidgetMeta; phone?: { cols: number; rows: number }; onBoard: (board: string, slug?: string) => void; factsRef?: Ref<HTMLDListElement> }) {
  // a camera card's hint is CAMERA too: each chip once
  const chips = [...new Set([meta.hint, meta.animated && 'ANIMATED', meta.live && 'LIVE DATA', meta.media === 'camera' && 'CAMERA', meta.media === 'mic' && 'MICROPHONE', meta.clock && 'CLOCK'].filter((c): c is string => !!c))]
  const tryIt = tryLine(w.slug)
  const facts: [string, ReactNode][] = [
    ...(tryIt ? [['Try', tryIt] as [string, string]] : []),
    ['Board', <a key="b" className="wp-link" href={`/${w.board}/`} onClick={e => { if (e.button === 0 && !e.metaKey && !e.ctrlKey) { e.preventDefault(); onBoard(w.board, w.slug) } }}>{boardLabel(w.board)}</a>],
    ['Kind', meta.group],
    // a card with a phone form (#467) names that grid too
    ['Grid', `${meta.grid.cols} × ${meta.grid.rows} dots${phone ? `, ${phone.cols} × ${phone.rows} on a phone` : ''} · ${meta.grid.pitch} px pitch`],
    ['Dots lit', sampled(meta) ? meta.dots.toLocaleString('en') : '…'],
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
