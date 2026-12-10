/**
 * What the palette and the dot shell can do: one command API shared by both (built in `CommandLayer`
 * from the App's tab / board state), plus the palette's item list.
 */
import { SKINS as SKIN_INFO, SKIN_NAMES } from '../../engine/display/names'
import { boardIds, boardLabel, boardManifest, boardMeta, loadBoard, type BoardDef } from '../../widgets/manifest'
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
import { setPro } from '../../site/pro'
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
  group: 'Action' | 'Board' | 'Card' | 'View'
  text: string
  keywords?: string
  /** Pre-lowercased text and keywords so fuzzy search skips 700+ toLowerCase() calls per keystroke. */
  textLow?: string
  keyLow?: string
  hint?: string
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

/** O(1) card-id → board-id lookup from the static catalog (no board chunks loaded). */
let cardBoardMap: Map<string, string> | undefined
export function cardBoardOf(cardId: string): string | undefined {
  if (!cardBoardMap) {
    cardBoardMap = new Map()
    for (const [slug, , board] of catalog) if (!cardBoardMap.has(slug)) cardBoardMap.set(slug, board)
  }
  return cardBoardMap.get(cardId)
}
/** Every board, loading the chunks not loaded yet (kept for callers that truly need every preset). */
export const allBoards = (): Promise<BoardDef[]> => Promise.all(boardIds.map(loadBoard))
/** The board a card lives on (sync catalog lookup, no board chunks loaded). */
export const boardOfCard = async (cardId: string) => { const id = cardBoardOf(cardId); return id ? boardMeta(id) : undefined }

/** Per-board card count and searchable card names from the static catalog, computed once. */
let boardCatalogCache: Map<string, { count: number; names: string }> | undefined
function boardCatalog() {
  if (!boardCatalogCache) {
    const counts = new Map<string, number>(), names = new Map<string, string[]>()
    for (const [slug, , board] of catalog) {
      counts.set(board, (counts.get(board) ?? 0) + 1)
      const n = cardNames[slug]?.[0]
      if (n) { let arr = names.get(board); if (!arr) names.set(board, (arr = [])); arr.push(n) }
    }
    boardCatalogCache = new Map()
    for (const [id, count] of counts) boardCatalogCache.set(id, { count, names: (names.get(id) ?? []).join(' ') })
  }
  return boardCatalogCache
}

const withLow = (item: PaletteItem): PaletteItem => {
  item.textLow = item.text.toLowerCase()
  if (item.keywords) item.keyLow = item.keywords.toLowerCase()
  return item
}

// boards and places first on every pointer (#41, C5): people open the palette to go somewhere
const GROUP_ORDER: Record<PaletteItem['group'], number> = { Board: 0, View: 1, Action: 2, Card: 3 }

/** Cached base palette items (boards, views, static actions, cards) keyed by active flags + pro mode. */
let baseCache: { key: string; raw: PaletteItem[]; sorted: PaletteItem[] } | undefined

function flagsKey(pro: boolean): string {
  return `${pro ? 1 : 0}|${flag('xray') ? 1 : 0}|${flag('make') ? 1 : 0}|${flag('ambient') ? 1 : 0}|${flag('split') ? 1 : 0}|${analyticsState() !== 'unavailable' ? 1 : 0}`
}

function buildBase(pro: boolean): { raw: PaletteItem[]; sorted: PaletteItem[] } {
  const key = flagsKey(pro)
  if (baseCache?.key === key) return baseCache
  const items: PaletteItem[] = []
  const act = (id: string, text: string, run: PaletteItem['run'], hint?: string, keywords?: string) => items.push(withLow({ id: `a:${id}`, group: 'Action', text, run, hint, keywords, boost: 20 }))
  if (flag('xray')) act('xray', 'Toggle X-ray on every card', a => a.toggleXray(), '⇧X', 'xray inspect debug grid field layers')
  act('time', 'Time machine: freeze and scrub the board', a => a.freeze(), 'T', 'pause clock scrub time')
  act('resume', 'Time machine: resume the clock', a => a.resume(), 'SPACE', 'play unpause')
  act('link', 'Copy deep link to this view', a => void a.copyLink(), '', 'share url clipboard')
  act('wallpaper', 'Make a wallpaper', a => a.wallpaper(), '', 'wallpaper background lock screen phone desktop 4k png video download export')
  // ambient mode (#667): one card full screen, today's
  if (flag('ambient')) act('ambient', 'Ambient: today\'s card, full screen', () => openAmbient(), '', 'ambient full screen daily today card screensaver leave on kiosk')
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
  for (let i = diag; i < items.length; i++) items[i].pro = true
  for (const s of SKINS) act(`skin-${s}`, `Display skin — ${SKIN_INFO[s].title}`, a => a.setSkin(s), '', `display skin theme ${s}`)
  // the site theme (scheme × accent, src/site/theme): the THEME popover's choices as commands, with its wipe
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
  for (const p of PLACES.filter(placeOpen)) items.push(withLow({ id: `v:${p}`, group: 'View', text: isMode(p) ? `Go to MAKE · ${p}: ${MODE_LINES[p]}` : `Go to ${p}`, run: a => a.openTab(p), keywords: `${p.toLowerCase()} ${PLACE_WORDS[p]}`, boost: 30 }))
  // the blog is its own page (blog.html, src/blog): the index, then each post
  items.push(withLow({ id: 'v:blog', group: 'View', text: 'Blog', hint: `${POSTS.length} posts`, run: () => assign(postPath()), keywords: 'blog posts essay guides tutorials articles read learn how it works', boost: 30 }))
  // the essay goes by one label wherever a link points at it (#41, X2): HOW IT WORKS, first for "essay"
  for (const p of POSTS) items.push(withLow(p.kind === 'essay'
    ? { id: `v:blog-${p.slug}`, group: 'View', text: 'HOW IT WORKS', run: () => assign(postPath(p.slug)), keywords: `essay how it works ${p.title} blog post ${p.dek}`, boost: 45 }
    : p.guide
      ? { id: `v:blog-${p.slug}`, group: 'View', text: `Guide: ${p.title}`, run: () => assign(postPath(p.slug)), keywords: `guide how to help learn blog post ${p.title} ${p.dek}`, boost: 30 }
      : { id: `v:blog-${p.slug}`, group: 'View', text: `Blog: ${p.title}`, run: () => assign(postPath(p.slug)), keywords: `blog post tutorial guide ${p.dek}`, boost: 25 }))
  // the guides as a list (#77): the same place ABOUT's GUIDES link opens
  items.push(withLow({ id: 'v:guides', group: 'View', text: 'Guides', hint: `${POSTS.filter(p => p.guide).length} guides`, run: () => assign(`${postPath()}#guides`), keywords: 'guides guide how to help learn tutorials blog', boost: 30 }))
  // NEW cards (#498): ALL filtered to them, while a recent release added any
  const fresh = taggedSlugs().filter(s => cardTag(s) === 'new').length
  if (fresh) items.push(withLow({ id: 'v:new', group: 'View', text: 'New cards', hint: `${fresh} cards`, run: a => { wantTag('new'); a.openTab('EXPLORE') }, keywords: 'new cards latest recent fresh release added whats new all filter', boost: 30 }))
  const byBoard = boardCatalog()
  for (const m of boardManifest) {
    const b = byBoard.get(m.id)
    items.push(withLow({ id: `b:${m.id}`, group: 'Board', text: `${boardLabel(m.id)} · ${m.title}`, keywords: `${m.id} ${b?.names ?? ''}`, hint: b ? `${b.count} cards` : undefined, boost: 40, run: a => a.openBoard(m.id) }))
  }
  const seen = new Set<string>()
  for (const [slug, , board] of catalog) {
    if (seen.has(slug)) continue
    seen.add(slug)
    const [name, tags] = cardNames[slug] ?? [slug, '']
    // a recent card says so after its name ("Crest · NEW", #498)
    const tag = cardTag(slug), word = tag && TAG_TEXT[tag]
    items.push(withLow({ id: `c:${slug}`, group: 'Card', text: [name, word, pro && slug].filter(Boolean).join(' · '), keywords: `${slug} ${board} ${tags}${tag ? ` ${tag}` : ''}`, hint: board.toUpperCase(), run: a => a.focusCard(slug) }))
  }
  const sorted = items.filter(item => pro || !item.pro).map((item, i) => ({ item, i })).sort((a, b) => GROUP_ORDER[a.item.group] - GROUP_ORDER[b.item.group] || a.i - b.i).map(x => x.item)
  baseCache = { key, raw: items, sorted }
  return baseCache
}

function hoverActions(hoveredCard: string): PaletteItem[] {
  const out: PaletteItem[] = []
  const act = (id: string, text: string, run: PaletteItem['run'], keywords: string) => out.push(withLow({ id: `a:${id}`, group: 'Action', text, run, hint: '', keywords, boost: 20 }))
  if (flag('make')) act('remix-hover', `Open ${hoveredCard} in MAKE · CODE (remix)`, a => a.remix(hoveredCard), 'remix dots ir program')
  if (flag('make')) act('studio-hover', `Open ${hoveredCard} in MAKE · COMPOSE`, a => a.studio(hoveredCard), 'remix studio edit layers')
  act('link-card', `Copy deep link to ${hoveredCard}`, a => void a.copyLink(hoveredCard), 'share url clipboard card')
  if (flag('ambient')) act('ambient-hover', `Ambient: ${hoveredCard}, full screen`, () => openAmbient(hoveredCard), 'ambient full screen screensaver leave on kiosk')
  return out
}

/** Pre-build the palette's cached index on idle so the first open does zero index construction (#683). */
export function warmPaletteIndex(pro = false): void { buildBase(pro) }

/** Palette items sorted by group (Board, View, Action, Card), filtered by `pro`, cached with O(1) hover overlay. */
export function sortedPaletteItems(hoveredCard?: string, pro = false): readonly PaletteItem[] {
  const { sorted } = buildBase(pro)
  if (!hoveredCard) return sorted
  const extra = hoverActions(hoveredCard)
  const firstAction = sorted.findIndex(i => i.group === 'Action')
  const wallIdx = sorted.findIndex(i => i.id === 'a:wallpaper')
  const out = sorted.slice()
  if (wallIdx >= 0) out[wallIdx] = withLow({ ...out[wallIdx], text: `Make a wallpaper of ${hoveredCard}`, run: a => a.wallpaper(hoveredCard) })
  out.splice(firstAction >= 0 ? firstAction : out.length, 0, ...extra)
  return out
}

/** Palette items: actions, views, boards and every card from the static catalog (no board chunks needed). A card row
 * shows its raw id beside its name only in Pro (`pro`, #35, docs/UX-PLAN.md §5.5); the id is always searchable. */
export function paletteItems(hoveredCard?: string, _boards: BoardDef[] = [], pro = false): PaletteItem[] {
  const { raw } = buildBase(pro)
  if (!hoveredCard) return raw
  const extra = hoverActions(hoveredCard), out = raw.slice()
  const wallIdx = out.findIndex(i => i.id === 'a:wallpaper')
  if (wallIdx >= 0) out[wallIdx] = withLow({ ...out[wallIdx], text: `Make a wallpaper of ${hoveredCard}`, run: a => a.wallpaper(hoveredCard) })
  out.splice(0, 0, ...extra)
  return out
}
