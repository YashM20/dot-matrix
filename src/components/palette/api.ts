/**
 * What the palette and the dot shell can do: one command API shared by both (built in `CommandLayer`
 * from the App's tab / board state), plus the palette's item list.
 */
import { SKINS as SKIN_INFO, SKIN_NAMES } from '../../engine/display/names'
import { boardLabel, boardManifest, boardMeta } from '../../widgets/manifest'
import { categories, categoryOf } from '../../widgets/categories'
import { catalog } from '../../widgets/catalog'
import { cardNames } from '../../widgets/names'
import { MODE_LINES, PLACES, isMode, placeOpen } from '../../site/views'
import type { RendererOverride } from '../xray/store'
import type { LinkCopy } from '../copyLink'
import type { MotionSetting } from '../../site/motion'
import { ACCENTS } from '../../site/theme/names'
import { setContrast } from '../../site/theme/theme'
import { dropUrlParams, nextAccent, switchTheme } from '../../site/theme/moment'
import { setPondMemory } from '../../site/pondMemory'
import { CARD_SIZE_LABELS, CARD_SIZE_LINES, CARD_SIZES, setCardSize } from '../../site/cards'
import { POSTS, postPath } from '../../blog/posts'
import { flag, setFlag } from '../../site/flags'
import { assign } from '../../site/safe-url'
import { openAmbient } from '../../site/ambient-open'
import { analyticsState, setAnalytics } from '../../site/analytics/consent'
import { toast } from '../xray/store'
import { isPro, setPro } from '../../site/pro'
import { wantTag } from '../../site/browse'
import { cardTag, taggedSlugs, TAG_TEXT } from '../../widgets/fresh'

/** The display skins, from the engine's list (so the palette, shell and header can't drift apart). */
export const SKINS = SKIN_NAMES

export interface CommandApi {
  /** The place: EXPLORE, ABOUT or a MAKE mode. */
  tab: string
  board: string
  /** A view or MAKE mode by any name, old tab names too (`src/site/views.ts`). */
  openTab(tab: string): void
  openBoard(id: string): void
  /** A category's page (#724). */
  openCategory(id: string): void
  /** Open the board holding `cardId`, scroll to the card and flash it. */
  focusCard(cardId: string, opts?: { xray?: boolean }): void | Promise<void>
  remix(cardId: string, data?: Record<string, number>): void | Promise<void>
  /** Open the card in MAKE · COMPOSE as a layer stack (`importPreset`). */
  studio(cardId: string): void | Promise<void>
  /** Copies the link to `cardId`'s page, or to this view (`copyLink`: the site's one path, #353); resolves to how it
   * went and the link. `toast: false` for a caller that reports it itself (the shell). */
  copyLink(cardId?: string, opts?: { toast?: boolean }): Promise<LinkCopy>
  toggleXray(force?: boolean): void
  freeze(): void
  resume(): void
  scrub(t: number): void
  setRenderer(r: RendererOverride): void
  setWorker(on: boolean): void
  setReducedMotion(s: MotionSetting): void
  setSkin(name: string): void
  toggleFps(force?: boolean): void
  openShell(): void
  /** The `?` help sheet: every key and link, and the Pro switch (#35). */
  openHelp(): void
  /** Open the wallpaper maker (#133) on `cardId`, else on the first card on the page. */
  wallpaper(cardId?: string): void
  boss(): void
}

export interface PaletteItem {
  id: string
  group: 'Action' | 'Category' | 'Board' | 'Card' | 'View'
  /** The one name the row shows: what visitors see (a board's `boardLabel`, a card's name), never an internal title. */
  text: string
  /** Matched like `text` but never shown: a board's internal title, so a search for it ranks as it did (#682). */
  alias?: string
  keywords?: string
  /** A key that runs it, shown as a keycap (`⇧X`, `T`). */
  hint?: string
  /** Quiet text at the row's right: a count, or the board a card sits on (#682). */
  meta?: string
  /** A board row's id: the palette shows the board's one-line blurb under its name. */
  board?: string
  /** A line under the name that needs no lazy chunk (a category's, #724). */
  blurb?: string
  /** Rank bonus over an equal fuzzy score (boards before the cards on them). */
  boost?: number
  /** An engine diagnostic: the palette lists it only in Pro mode (the shell always can run it). */
  pro?: boolean
  run(api: CommandApi): void
}

// what each place used to be called, and what people may type for it
const PLACE_WORDS: Record<(typeof PLACES)[number], string> = {
  EXPLORE: 'boards gallery home browse all cards every card grid filter tags search catalog list', TUNE: 'make workspace playground preset style', COMPOSE: 'make studio layers timeline',
  CODE: 'make dots repl dwitter ir program', DRAW: 'make paint', ABOUT: 'log changelog essay shortcuts help keys',
}

/** The board a card lives on (first one, board order), from the static catalog: no board chunk loads. */
export const cardBoardOf = (cardId: string): string | undefined => catalog.find(r => r[0] === cardId)?.[2]
export const boardOfCard = async (cardId: string) => { const id = cardBoardOf(cardId); return id ? boardMeta(id) : undefined }

const GROUP_ORDER: Record<PaletteItem['group'], number> = { Category: 0, Board: 1, View: 2, Action: 3, Card: 4 }
/** The heading over each group of rows (#682). */
export const PALETTE_GROUP_HEAD: Record<PaletteItem['group'] | 'More', string> = { Category: 'Categories', Board: 'Boards', View: 'Pages', Action: 'Actions', Card: 'Cards', More: 'More matches' }

/** Static board, view and card items depend only on `pro`, `make`, and catalog/fresh metadata; cache them across opens (#683). */
let staticBoards: PaletteItem[] | null = null
const getStaticBoards = (): PaletteItem[] => {
  if (staticBoards) return staticBoards
  const onBoard = new Map<string, string[]>()
  for (const [slug, , board] of catalog) { let n = onBoard.get(board); if (!n) onBoard.set(board, n = []); n.push(cardNames[slug]?.[0] ?? slug) }
  // the categories first (#724), under their own heading, each with its line; a step less boost than a board, so a
  // board named by the query still leads (DASHBOARD before DASHBOARDS for "dash")
  const cats: PaletteItem[] = categories.map(c => ({ id: `k:${c.id}`, group: 'Category' as const, text: c.label, blurb: c.blurb, keywords: `${c.id} category`,
    meta: `${c.boards.length} boards`, boost: 30, run: a => a.openCategory(c.id) }))
  staticBoards = [...cats, ...boardManifest.map(m => {
    const names = onBoard.get(m.id)
    // one name, the one visitors see; the internal title stays searchable but is never shown (#682); its category is a keyword
    return { id: `b:${m.id}`, group: 'Board' as const, text: boardLabel(m.id), board: m.id, alias: m.title, keywords: `${m.id} ${categoryOf(m.id).label.toLowerCase()} ${names?.join(' ') ?? ''}`, meta: names ? `${names.length} card${names.length === 1 ? '' : 's'}` : undefined, boost: 40, run: a => a.openBoard(m.id) }
  })]
  return staticBoards
}

/** Cards built per idle slice during warm-up: keeps each slice well under 5 ms at 1× (no >50 ms long task at 4×, #683). */
const CARD_SLICE = 50
interface CardBuild { index: number; seen: Set<string>; out: PaletteItem[] }
const cardBuilds: Partial<Record<'0' | '1', CardBuild>> = {}
const staticCards: Partial<Record<'0' | '1', PaletteItem[]>> = {}

/** Advance building `staticCards[k]` by up to `limit` catalog entries; returns true once complete. */
function stepStaticCards(pro: boolean, limit: number): boolean {
  const k = pro ? '1' : '0'
  if (staticCards[k]) return true
  const b = (cardBuilds[k] ??= { index: 0, seen: new Set(), out: [] })
  const end = Math.min(catalog.length, b.index + limit)
  for (; b.index < end; b.index++) {
    const [slug, , board] = catalog[b.index]
    if (b.seen.has(slug)) continue
    b.seen.add(slug)
    const [name, tags] = cardNames[slug] ?? [slug, '']
    // a recent card says so after its name ("Crest · NEW", #498)
    const tag = cardTag(slug), word = tag && TAG_TEXT[tag]
    b.out.push({ id: `c:${slug}`, group: 'Card', text: [name, word, pro && slug].filter(Boolean).join(' · '), keywords: `${slug} ${board} ${tags}${tag ? ` ${tag}` : ''}`, meta: boardLabel(board), run: a => a.focusCard(slug) })
  }
  if (b.index >= catalog.length) {
    staticCards[k] = b.out
    delete cardBuilds[k]
    return true
  }
  return false
}

const getStaticCards = (pro: boolean): PaletteItem[] => {
  const k = pro ? '1' : '0'
  if (!staticCards[k]) stepStaticCards(pro, catalog.length)
  return staticCards[k]!
}

let freshCount: number | null = null
const getFreshCount = () => (freshCount ??= taggedSlugs().filter(s => cardTag(s) === 'new').length)

function viewItems(): PaletteItem[] {
  const items: PaletteItem[] = []
  for (const p of PLACES.filter(placeOpen)) items.push({ id: `v:${p}`, group: 'View', text: isMode(p) ? `Go to MAKE · ${p}: ${MODE_LINES[p]}` : `Go to ${p}`, run: a => a.openTab(p), keywords: `${p.toLowerCase()} ${PLACE_WORDS[p]}`, boost: 30 })
  // the blog is its own page (blog.html, src/blog): the index, then each post
  items.push({ id: 'v:blog', group: 'View', text: 'Blog', meta: `${POSTS.length} posts`, run: () => assign(postPath()), keywords: 'blog posts essay guides tutorials articles read learn how it works', boost: 30 })
  // the essay goes by one label wherever a link points at it (#41, X2): HOW IT WORKS, first for "essay"
  for (const p of POSTS) items.push(p.kind === 'essay'
    ? { id: `v:blog-${p.slug}`, group: 'View', text: 'HOW IT WORKS', run: () => assign(postPath(p.slug)), keywords: `essay how it works ${p.title} blog post ${p.dek}`, boost: 45 }
    : p.guide
      ? { id: `v:blog-${p.slug}`, group: 'View', text: `Guide: ${p.title}`, run: () => assign(postPath(p.slug)), keywords: `guide how to help learn blog post ${p.title} ${p.dek}`, boost: 30 }
      : { id: `v:blog-${p.slug}`, group: 'View', text: `Blog: ${p.title}`, run: () => assign(postPath(p.slug)), keywords: `blog post tutorial guide ${p.dek}`, boost: 25 })
  // the guides as a list (#77): the same place ABOUT's GUIDES link opens
  items.push({ id: 'v:guides', group: 'View', text: 'Guides', meta: `${POSTS.filter(p => p.guide).length} guides`, run: () => assign(`${postPath()}#guides`), keywords: 'guides guide how to help learn tutorials blog', boost: 30 })
  // NEW cards (#498): ALL filtered to them, while a recent release added any
  const fresh = getFreshCount()
  if (fresh) items.push({ id: 'v:new', group: 'View', text: 'New cards', meta: `${fresh} cards`, run: a => { wantTag('new'); a.openTab('EXPLORE') }, keywords: 'new cards latest recent fresh release added whats new all filter', boost: 30 })
  return items
}

function actionItems(hoveredCard?: string): PaletteItem[] {
  const items: PaletteItem[] = []
  const act = (id: string, text: string, run: PaletteItem['run'], hint?: string, keywords?: string) => items.push({ id: `a:${id}`, group: 'Action', text, run, hint, keywords, boost: 20 })
  if (flag('xray')) act('xray', 'Toggle X-ray on every card', a => a.toggleXray(), '⇧X', 'xray inspect debug grid field layers')
  act('time', 'Time machine: freeze and scrub the board', a => a.freeze(), 'T', 'pause clock scrub time')
  act('resume', 'Time machine: resume the clock', a => a.resume(), 'SPACE', 'play unpause')
  if (hoveredCard && flag('make')) act('remix-hover', `Open ${hoveredCard} in MAKE · CODE (remix)`, a => a.remix(hoveredCard), '', 'remix dots ir program')
  if (hoveredCard && flag('make')) act('studio-hover', `Open ${hoveredCard} in MAKE · COMPOSE`, a => a.studio(hoveredCard), '', 'remix studio edit layers')
  act('link', 'Copy deep link to this view', a => void a.copyLink(), '', 'share url clipboard')
  if (hoveredCard) act('link-card', `Copy deep link to ${hoveredCard}`, a => void a.copyLink(hoveredCard), '', 'share url clipboard card')
  act('wallpaper', hoveredCard ? `Make a wallpaper of ${hoveredCard}` : 'Make a wallpaper', a => a.wallpaper(hoveredCard), '', 'wallpaper background lock screen phone desktop 4k png video download export')
  // ambient mode (#667): one card full screen, today's or the one under the pointer
  if (flag('ambient')) act('ambient', 'Ambient: today\'s card, full screen', () => openAmbient(), '', 'ambient full screen daily today card screensaver leave on kiosk')
  if (hoveredCard && flag('ambient')) act('ambient-hover', `Ambient: ${hoveredCard}, full screen`, () => openAmbient(hoveredCard), '', 'ambient full screen screensaver leave on kiosk')
  act('shell', 'Open the dot shell', a => a.openShell(), '`', 'terminal console cli')
  act('help', 'Help: every key and link, and the Pro switch', a => a.openHelp(), '?', 'help keys shortcuts keyboard url links pro')
  act('pro-on', 'Pro: on (engine rows and card ids in search)', () => { setPro(true); toast('pro on') }, '', 'pro mode power developer renderer worker fps ids')
  act('pro-off', 'Pro: off', () => { setPro(false); toast('pro off') }, '', 'pro mode power developer')
  for (const m of ['on', 'off', 'system'] as const) act(`rm-${m}`, `Reduced motion: ${m}`, a => a.setReducedMotion(m), '', 'motion animation accessibility a11y')
  // engine diagnostics (#41, C2 and C4): the palette lists them in Pro only (src/site/pro.ts); the dot shell runs them for everyone
  const diag = items.length
  act('fps', 'Toggle the fps meter', a => a.toggleFps(), '', 'performance frames')
  for (const r of ['auto', 'svg', 'canvas', 'webgl'] as const) act(`r-${r}`, `Renderer: ${r}`, a => a.setRenderer(r), '', 'renderer svg canvas webgl')
  act('worker-off', 'Renderer: main-thread sampling (no worker, reloads)', a => a.setWorker(false), '', 'worker thread')
  act('worker-on', 'Renderer: worker sampling (reloads)', a => a.setWorker(true), '', 'worker thread')
  // the `split` release flag (#434): saved in this browser, drawn from the next frame on
  if (flag('split')) act('split-off', 'Renderer: one fill per group (split off)', () => { setFlag('split', false); toast('split fill off') }, '', 'split fill squares chunks renderer')
  else act('split-on', 'Renderer: split big SQUARES fills (#434)', () => { setFlag('split', true); toast('split fill on') }, '', 'split fill squares chunks renderer')
  for (const item of items.slice(diag)) item.pro = true
  for (const s of SKINS) act(`skin-${s}`, `Display skin — ${SKIN_INFO[s].title}`, a => a.setSkin(s), '', `display skin theme ${s}`)
  // the site theme (scheme × accent, src/site/theme): the THEME popover's choices as commands, with its wipe
  // (from the middle of the screen, where the palette was)
  const SCHEME_WORDS = { system: 'auto os follow', light: 'paper day white', dark: 'night black' } as const
  for (const s of ['system', 'light', 'dark'] as const) act(`theme-${s}`, `Theme: ${s}${s === 'system' ? ' (follow the OS light / dark)' : ''}`, () => switchTheme({ scheme: s }), '', `theme scheme mode colour color ${SCHEME_WORDS[s]}`)
  for (const c of ACCENTS) act(`accent-${c}`, `Accent: ${c}`, () => switchTheme({ accent: c }), '', `accent theme colour color hue ${c}`)
  act('contrast-more', 'Contrast: more (stronger text and lines)', () => { dropUrlParams(['contrast']); setContrast('more') }, '', 'contrast more high accessibility legible readable')
  act('contrast-system', 'Contrast: follow the system', () => { dropUrlParams(['contrast']); setContrast('system') }, '', 'contrast normal default system os accessibility')
  // the ageing pond's memory (X1 #5): opt-in, a ~60-byte record of visits in this browser; off deletes it
  act('pond-memory-on', 'Pond memory: on (your koi age with your visits)', () => setPondMemory(true), '', 'pond koi age ageing visits storage remember memory')
  act('pond-memory-off', 'Pond memory: off (deletes the record)', () => setPondMemory(false), '', 'pond koi age ageing visits storage forget memory privacy')
  // analytics (#151): opt-in, anonymous; off deletes what PostHog stored here
  if (analyticsState() !== 'unavailable') {
    act('analytics-on', 'Analytics: on (anonymous page views, through PostHog)', () => toast(setAnalytics(true)), '', 'analytics posthog tracking consent privacy stats')
    act('analytics-off', 'Analytics: off (nothing is sent)', () => toast(setAnalytics(false)), '', 'analytics posthog tracking consent privacy opt out')
  }
  act('accent-next', 'Accent: next', () => nextAccent(), '', 'accent theme colour color hue next cycle')
  // CARD SIZE (src/site/cards.ts): the popover's and TOOLS' LARGE / MEDIUM / COMPACT
  for (const s of CARD_SIZES) act(`cards-${CARD_SIZE_LABELS[s].toLowerCase()}`, `Card size: ${CARD_SIZE_LABELS[s].toLowerCase()} (${CARD_SIZE_LINES[s]})`, () => setCardSize(s), '', `card size cards columns row grid bigger smaller zoom density ${CARD_SIZE_LABELS[s].toLowerCase()}`)
  return items
}

/** Palette items: actions, views, boards and cards, all from static data (the manifest, the catalog and the card names),
 * so opening the palette loads no board chunk. A card row shows its raw id beside its name only in Pro (`pro`, #35,
 * docs/UX-PLAN.md §5.5); the id is always searchable. */
export function paletteItems(hoveredCard?: string, pro = false): PaletteItem[] {
  return [...actionItems(hoveredCard), ...viewItems(), ...getStaticBoards(), ...getStaticCards(pro)]
}

let cachedKey = ''
let cachedViews: PaletteItem[] = []
let cachedBaseSorted: PaletteItem[] = []
const stateKey = (pro: boolean) => `${pro ? 1 : 0}|${flag('xray') ? 1 : 0}|${flag('make') ? 1 : 0}|${flag('ambient') ? 1 : 0}|${flag('split') ? 1 : 0}|${analyticsState()}`

/**
 * Palette items filtered for `pro` and pre-sorted in display order (Category → Board → View → Action → Card).
 * Cached by state key so repeated and idle-warmed opens skip rebuilding ~390 items and sorting them (#683).
 */
export function sortedPaletteItems(hoveredCard?: string, pro = false): PaletteItem[] {
  const key = stateKey(pro)
  if (key !== cachedKey) {
    cachedKey = key
    cachedViews = viewItems()
    const actions = actionItems(undefined).filter(item => pro || !item.pro)
    cachedBaseSorted = [...getStaticBoards(), ...cachedViews, ...actions, ...getStaticCards(pro)]
    // invariant check via GROUP_ORDER is guaranteed by construction: Category(0) and Board(1) from getStaticBoards, View(2), Action(3), Card(4)
  }
  if (!hoveredCard) return cachedBaseSorted
  const actions = actionItems(hoveredCard).filter(item => pro || !item.pro)
  return [...getStaticBoards(), ...cachedViews, ...actions, ...getStaticCards(pro)]
}
type YieldTask = () => Promise<void>
const yieldTask: YieldTask = () => {
  const s = (globalThis as { scheduler?: { yield?: () => Promise<void> } }).scheduler
  if (typeof s?.yield === 'function') return s.yield()
  return new Promise<void>(r => { setTimeout(r, 0) })
}

let warming: Promise<void> | null = null
/** Pre-builds the default sorted palette index in small yielded slices during idle warm-up so home load stays free of long tasks (#683). */
export function warmPaletteItems(yieldFn: YieldTask = yieldTask): Promise<void> {
  const pro = isPro()
  if (stateKey(pro) === cachedKey) return Promise.resolve()
  if (warming) return warming
  const run = (async () => {
    await yieldFn()
    if (stateKey(pro) === cachedKey) return
    getStaticBoards()
    await yieldFn()
    while (!stepStaticCards(pro, CARD_SLICE)) {
      await yieldFn()
      if (stateKey(pro) === cachedKey) return
    }
    await yieldFn()
    sortedPaletteItems(undefined, pro)
  })()
  // clear the promise `warming` holds (the `finally` one), so a warm after a Pro switch builds again
  const held: Promise<void> = run.finally(() => { if (warming === held) warming = null })
  warming = held
  return held
}
/** Clears the palette item caches (for checks that verify cold sliced warm-up). */
export function resetPaletteCache() {
  staticBoards = null; delete staticCards['0']; delete staticCards['1']; delete cardBuilds['0']; delete cardBuilds['1']
  cachedKey = ''; cachedViews = []; cachedBaseSorted = []; warming = null
}
export const PALETTE_GROUP_ORDER = GROUP_ORDER
