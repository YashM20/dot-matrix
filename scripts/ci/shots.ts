/**
 * Screenshots of given routes for CI (.github/workflows/probes.yml): serves `dist/` with `vite preview`, opens each
 * route in headless Chrome (scripts/lib/cdp.ts) and saves a full-page PNG (capped at 4000 px).
 *
 *   npx tsx scripts/ci/shots.ts --list "/browse/@1280,/@390@light,/widget/timer/@1280@light_cobalt" [--out <dir>]
 *
 * Each item is `route@width[@theme][@option...]`; the route's leading slash is optional (`browse/@1280`, `@390` for home). Widths up to 600 are a phone (844 px tall, touch), wider ones a desktop
 * (900 px tall). Theme is `dark`, `light` or a full `<scheme>_<accent>` name (src/site/theme/names.ts); default
 * `dark_signal`. Options, from a fixed list (no script comes from the input): `2x` (device scale 2), `xray` (the
 * xray flag on), `make` (the make flag on: MAKE and its blog guide, #77), `lab` (the lab flag on); every other flag keeps the visitor's
 * value (scripts/ci/shot-flags.ts, #524), `more` (click the widget page's MORE), `card-more` (click the first card row's MORE; the shot is the
 * viewport, the row in its middle), `other-tab` (another tab saves the editor's document, so the two-tab note shows),
 * `display` (the header's DISPLAY ▾ menu), `theme` (the header's THEME popover), `bar-theme` (the site bar's THEME popover on
 * the blog, a post or a legal page, #34), `tools` (the phone TOOLS sheet,
 * scrolled to its skin list), `boards` (the BOARDS sheet, scrolled to its last category, LAB), `boards-top` (the same sheet at its
 * top) and `palette` (the ⌘K palette, opened as the header's search button does); `card-more`, `display`, `theme`,
 * `tools`, `boards`, `boards-top` and `palette` capture the viewport only, e.g. `/@1280@dark@display`, `/@390@light@tools`. `focus` puts the
 * keyboard focus ring on the page's first toolbar button, else the first card row action (the viewport, the control in
 * its middle); `press` holds a mouse press on the page's first toolbar button (the viewport, the button in its middle, in a
 * Chrome with a mouse; add `motion` to see it sink, #341), and `press-multi` on the second button of a group (its
 * neighbours on both sides); `load-failed` answers every board chunk 404, so the boards show their error state (LoadBoundary.tsx)
 * after the page's one stale-deploy reload, e.g. `/levels/@390@light@load-failed`. `mic-blocked` makes the browser refuse the
 * microphone and taps the SCOPE mic card, so its blocked state shows (`/scope/@1280@light@mic-blocked`, #240). `wallpaper` opens the
 * first card row's MORE, then "Make wallpaper", and captures the viewport once the maker's preview is drawn (#133).
 * `xray-dot` turns the xray flag on, X-rays the page with ⇧X and hovers the first card until the tooltip names a lit dot,
 * then captures the viewport (#74), e.g. `/widget/sq-lines/@1280@dark@xray-dot`.
 * `help` opens the `?` help sheet from the dock's help button (the viewport) and `pro` turns Pro mode on before the page
 * loads (`localStorage['dot480:pro']`, src/site/pro.ts; off otherwise), e.g. `/@390@light@help@pro` (#35).
 * `trending` keeps a TRENDING list (`TREND_SEED`) as a visit would (`localStorage['dot480:trending']`, src/site/trending.ts;
 * cleared otherwise), so the CI build, which has no likes API, shows the tag, e.g. `/@1280@dark@trending` (#690).
 * `likes` answers the likes widgets read (12 likes a card), so a card page shows its like button, and `likes-early` does the
 * same, then takes the like row out, as the rail stands before the button arrives, e.g. `/widget/timer/@390@dark@likes-early` (#758).
 * `q=<word>` (letters and digits) types the word into the open palette, e.g. `/@1280@dark@palette@q=new` (#498), or
 * with no palette into the card page's word field, e.g. `/widget/kt-crowd/@390@dark@q=GOAL` (#460).
 * `log` follows ABOUT's CHANGELOG jump link and captures the viewport at the LOG's newest release, e.g. `/about/@390@dark@log`.
 * `end` scrolls to the page's end and captures the viewport, past the 4000 px cap, e.g. `/ui-kit/@390@dark@end` (#804).
 * Three options name a card control by its data key (letters and digits): `hover=<key>` puts the mouse on it,
 * `focus=<key>` reaches it from the keyboard (Shift+Tab, then Tab), so its dot hover or focus ring shows, and `tap=<key>`
 * clicks it once (held 120 ms; a tap on a phone), moves the mouse off and waits 1.5 s, e.g. a game under way (#495); `hold=<key>`
 * does the same with a 0.9 s press, e.g. PINBALL's plunger pulled all the way (#463). All of them capture
 * the viewport with the control's card in the middle, e.g. `/widget/inst-cutoff/@1280@light@focus=cutoff`. After one of them,
 * `key=<key>` (End, Home, PageUp, PageDown, ArrowLeft or ArrowRight) presses that key on the focused control, then moves the
 * focus off so no ring shows, e.g. a slider at its end (`/widget/frames-crossing/@1280@dark@focus=dusk@key=End`), and
 * `wait=<seconds>` (1 to 15) waits that much longer before the shot, e.g. a called train halfway (`@tap=call@wait=6`). Reduced motion is
 * emulated so nothing is caught mid-animation; `motion` turns it off (a press or hover comes in at once). Files:
 * `<route>-<width>-<theme>[-<option>...].png` in `--out` (default `.snapshots/ci-shots/`). Exit 1 when a page never
 * got ready (or an option's state never showed), 2 on a bad item.
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join, resolve } from 'node:path'
import { boardChunks } from '../lib/board-chunks'
import { launch, serveDist, sleep, type Page } from '../lib/cdp'
import { menuShown } from '../lib/menu'
import { SHOT_SEED, shotFlags } from './shot-flags'
import { ACCENTS, SCHEMES } from '../../src/site/theme/names'

const argv = process.argv.slice(2)
const opt = (f: string) => { const i = argv.indexOf(f); return i >= 0 ? argv[i + 1] : undefined }
const out = resolve(opt('--out') ?? join('.snapshots', 'ci-shots'))
const items = (opt('--list') ?? '').split(',').map(s => s.trim()).filter(Boolean)

const OPTIONS = ['2x', 'xray', 'make', 'lab', 'more', 'card-more', 'other-tab', 'display', 'theme', 'bar-theme', 'tools', 'boards', 'boards-top', 'palette', 'focus', 'press', 'press-multi', 'motion', 'load-failed', 'mic-blocked', 'wallpaper', 'xray-dot', 'help', 'pro', 'log', 'end', 'trending', 'likes', 'likes-early'] as const
/** `trending`: the cards it tags, ALL's opening cards and the timer (none of them NEW or UPDATED). */
const TREND_SEED = ['music', 'level-03', 'afterlight', 'timer']
/** `likes`: the widgets read's answer, 12 likes for every card. */
const LIKES_BODY = Buffer.from(JSON.stringify({ w: Object.fromEntries(Object.values(JSON.parse(readFileSync('src/widgets/ids.json', 'utf8')) as Record<string, string>).map(uid => [uid, 12])) })).toString('base64')
const LIKES_URL = '*/api/likes/widgets*'
const liking = (opts: readonly Option[]) => opts.includes('likes') || opts.includes('likes-early')
type Option = typeof OPTIONS[number]
/** Options that capture the viewport as it is (a resize to the full page would scroll or close what they opened). */
const VIEWPORT: readonly Option[] = ['card-more', 'display', 'theme', 'bar-theme', 'tools', 'boards', 'boards-top', 'palette', 'focus', 'press', 'press-multi', 'wallpaper', 'xray-dot', 'help', 'log', 'end']

/** UI states opened by a script click: what must be there first, the control to press, then what shows it is open. */
const STATES: Partial<Record<Option, { wait?: string; press: string; open: string; then?: string }>> = {
  display: { press: '.skin-switch .skin-menu-btn', open: `!!document.querySelector('.skin-menu [role=menuitemradio]')` },
  theme: { press: '.theme-switch .theme-menu-btn', open: `!!document.querySelector('.theme-pop .theme-seg [role=radio]')` },
  'bar-theme': { press: '.site-bar .site-bar-theme', open: `!!document.querySelector('#bar-theme .theme-seg [role=radio]')` },
  tools: { press: '.tabbar button[aria-haspopup="dialog"]', open: `!!document.querySelector('.tools-sheet .skin-list [role=radio]')`, then: `document.querySelector('.tools-sheet .skin-list')?.scrollIntoView({ block: 'center' })` },
  boards: { press: '.board-all', open: `!!document.querySelector('.board-sheet #bs-experiments')`, then: `document.querySelector('.board-sheet #bs-experiments')?.scrollIntoView({ block: 'start' })` },
  'boards-top': { press: '.board-all', open: `!!document.querySelector('.board-sheet #bs-experiments')` },
  // the search button asks the command layer, which mounts once the page is idle (its dock is the sign)
  palette: { wait: `!!document.querySelector('.pal-dock:not(.dock-ghost)')`, press: '.topbar-search', open: `!!document.querySelector('.pal-item')` },
  // the dock's help button (hidden on phones, where TOOLS › HELP opens the same sheet; a script click still reaches it)
  help: { wait: `!!document.querySelector('.pal-dock .dock-help')`, press: '.pal-dock .dock-help', open: `!!document.querySelector('dialog.help-sheet[open] .about-keys')` },
  // ABOUT's jump link to the LOG: the newest release at the top of the viewport
  log: { press: '.about-jump a[href="#changelog"]', open: `(() => { const t = document.getElementById('changelog')?.getBoundingClientRect().top; return t !== undefined && t > -2 && t < 300 })()` },
  // the page's end: scrolled there (again as cards mount and it grows), with every card on screen mounted (a click on the footer does nothing)
  end: { press: '.bottom', open: `(() => { scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' }); return scrollY + innerHeight >= document.documentElement.scrollHeight - 2 && ![...document.querySelectorAll('.browse-ghost')].some(g => g.getBoundingClientRect().bottom > 0) })()` },
  // after card-more (which `wallpaper` implies): the menu's "Make wallpaper", then the maker with its preview drawn (#133)
  wallpaper: { press: '.dot-card-menu [data-act="wallpaper"]', open: `!!document.querySelector('dialog.wall-scrim .wall-preview canvas[data-ready="1"]')`, then: `document.activeElement?.blur?.()` },
}
/** A card control to hover, focus or tap, by its data key. */
type Target = { how: 'hover' | 'focus' | 'tap' | 'hold'; key: string }
/** The keys `key=<key>` may press, with their key codes. */
const KEYS: Record<string, number> = { End: 35, Home: 36, PageUp: 33, PageDown: 34, ArrowLeft: 37, ArrowRight: 39 }
type Item = { route: string; width: number; scheme: string; accent: string; opts: Option[]; target?: Target; query?: string; key?: string; wait?: number; file: string }
const parse = (s: string): Item | string => {
  // the leading slash is optional: Git Bash on Windows rewrites a leading `/` into a Windows path
  const [r, w, theme = 'dark', ...all] = s.split('@'), route = r.startsWith('/') ? r : `/${r}`
  const query = all.map(o => /^q=([A-Za-z0-9]{1,24})$/.exec(o)?.[1]).find(Boolean), rest = all.filter(o => !/^(q|key|wait)=/.test(o))
  if (all.some(o => o.startsWith('q=')) && !query) return `bad q=<word> in "${s}" (letters and digits)`
  const keys = all.filter(o => o.startsWith('key=')).map(o => o.slice(4)), waits = all.filter(o => o.startsWith('wait=')).map(o => Number(o.slice(5)))
  if (keys.length > 1 || keys.some(k => !(k in KEYS))) return `bad key=<key> in "${s}" (${Object.keys(KEYS).join(', ')})`
  if (waits.length > 1 || waits.some(w => !Number.isInteger(w) || w < 1 || w > 15)) return `bad wait=<seconds> in "${s}" (1 to 15)`
  const key = keys[0], wait = waits[0]
  if (!/^\/[\w\-./?=&%]*$/.test(route) || route.includes('..')) return `bad route in "${s}"`
  const width = Number(w)
  if (!Number.isInteger(width) || width < 240 || width > 3840) return `bad width in "${s}" (240 to 3840)`
  const [scheme, accent = 'signal'] = theme.split('_')
  if (!(SCHEMES as readonly string[]).includes(scheme) || !(ACCENTS as readonly string[]).includes(accent)) return `bad theme in "${s}" (dark, light or <scheme>_<accent>)`
  const targets = rest.map(o => /^(hover|focus|tap|hold)=([A-Za-z0-9]{1,24})$/.exec(o)).filter(m => m !== null).map(m => ({ how: m[1] as Target['how'], key: m[2] }))
  const opts = rest.filter((o): o is Option => (OPTIONS as readonly string[]).includes(o))
  if (key && !targets.length) return `key=<key> in "${s}" needs a hover=, focus=, tap= or hold= target`
  if (opts.length + targets.length !== rest.length || targets.length > 1) return `bad option in "${s}" (${OPTIONS.join(', ')}, hover=<key>, focus=<key>, tap=<key> or hold=<key>)`
  const slug = route.replace(/[^\w]+/g, '-').replace(/^-|-$/g, '') || 'home', target = targets[0]
  const tail = `${opts.map(o => `-${o}`).join('')}${target ? `-${target.how}-${target.key}` : ''}${key ? `-key-${key}` : ''}${wait ? `-wait-${wait}` : ''}${query ? `-q-${query}` : ''}`
  return { route, width, scheme, accent, opts, target, query, key, wait, file: `${slug}-${width}-${scheme}_${accent}${tail}.png` }
}
const parsed = items.map(parse)
const bad = parsed.filter((p): p is string => typeof p === 'string')
if (bad.length || !items.length) { console.error(bad.length ? bad.join('\n') : 'no --list given'); process.exit(2) }

/** Puts the page in an option's state (a real click or tap on MORE, so no keyboard focus ring shows); false if it never showed. */
async function act(page: Page, opts: Option[], phone: boolean): Promise<boolean> {
  for (const [opt, btn, menu] of [['more', '.wp-more-btn', '.wp-more'], ['card-more', '.dot-card-row-more', '.dot-card-menu']] as const) {
    if (!opts.includes(opt) && !(opt === 'card-more' && opts.includes('wallpaper'))) continue
    if (opt === 'card-more' && !(await page.waitFor(`!!document.querySelector('${btn}')`, 15000))) return false
    const c = await page.js<{ x: number; y: number } | null>(`(() => { const b = document.querySelector('${btn}'); if (!b) return null; b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`).catch(() => null)
    if (!c) return false
    if (phone) await page.tap(c.x, c.y)
    else { await page.mouse('mouseMoved', c.x, c.y, 0); await page.mouse('mousePressed', c.x, c.y); await page.mouse('mouseReleased', c.x, c.y) }
    if (!(await page.waitFor(`!!document.querySelector('${menu} [role^="menuitem"]') && ${menuShown(menu)}`, 10000))) return false
  }
  for (const o of opts) {
    const st = STATES[o]
    if (!st) continue
    if (st.wait && !(await page.waitFor(st.wait, 15000))) return false
    await page.js(`document.querySelector(${JSON.stringify(st.press)})?.click()`).catch(() => {})
    if (!(await page.waitFor(st.open, 8000))) return false
    if (st.then) await page.js(st.then).catch(() => {})
    await sleep(500)
  }
  if (opts.includes('focus')) {
    const sel = '.pill-btn, .dot-card-row a, .dot-card-row > button'
    if (!(await page.waitFor(`!!document.querySelector('${sel}')`, 15000))) return false
    await page.js(`(() => { const b = document.querySelector('${sel}'); b.scrollIntoView({ block: 'center' }); b.focus({ focusVisible: true }); return 1 })()`)
    if (!(await page.waitFor(`document.activeElement?.matches(':focus-visible')`, 3000))) return false
  }
  const held = PRESSES.find(([o]) => opts.includes(o))?.[1]
  if (held) {
    if (!(await page.waitFor(`!!document.querySelector('${held}')`, 15000))) return false
    const c = await page.js<{ x: number; y: number }>(`(() => { const b = document.querySelector('${held}'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    await page.mouse('mouseMoved', c.x, c.y, 0); await page.mouse('mousePressed', c.x, c.y)
  }
  if (opts.includes('load-failed') && !(await page.waitFor(`!!document.querySelector('.load-failed')`, 20000))) return false
  if (liking(opts)) {
    if (!(await page.waitFor(`!!document.querySelector('.lk-btn')`, 15000))) return false
    if (opts.includes('likes-early')) { await page.js(`(document.head.append(Object.assign(document.createElement('style'), { textContent: '.lk{display:none!important}' })), 1)`); await sleep(300) }
  }
  if (opts.includes('mic-blocked')) {
    // the browser says no, then a tap on the mic card; the pointer and the focus leave the card so neither its hover nor its
    // focus ring shows. A headless page may never get to start audio, so `resume()` settles at once instead of waiting
    const sel = '[data-dot-focus="mic"]'
    if (!(await page.waitFor(`!!document.querySelector('${sel}')`, 15000))) return false
    await page.js(`(AudioContext.prototype.resume = () => Promise.resolve(), navigator.mediaDevices && (navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException('Permission denied', 'NotAllowedError'))), 1)`)
    const c = await page.js<{ x: number; y: number }>(`(() => { const b = document.querySelector('${sel}'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
    if (phone) await page.tap(c.x, c.y)
    else { await page.mouse('mouseMoved', c.x, c.y, 0); await page.mouse('mousePressed', c.x, c.y); await page.mouse('mouseReleased', c.x, c.y); await page.mouse('mouseMoved', 4, 4, 0) }
    if (!(await page.waitFor(`document.querySelector('${sel}')?.getAttribute('aria-checked') === 'true'`, 3000))) await page.js(`(document.querySelector('${sel}')?.click(), 1)`)
    await page.js(`(document.activeElement?.blur?.(), 1)`)
    // the switch stays on while the card shows blocked; the refusal lands within a frame or two
    if (!(await page.waitFor(`document.querySelector('${sel}')?.getAttribute('aria-checked') === 'true'`, 5000))) return false
    await sleep(2000)
  }
  if (opts.includes('other-tab')) {
    if (!(await page.waitFor(`!!document.querySelector('.ed-other')`, 15000))) return false
    await page.js(`window.dispatchEvent(new StorageEvent('storage', { key: 'dot480.editor.v1', newValue: '{"kind":"other tab"}' })), 1`)
    if (!(await page.waitFor(`document.querySelectorAll('.ed-other button').length === 2`, 5000))) return false
  }
  if (opts.includes('xray-dot')) {
    // ⇧X x-rays every card; then walk points on the first card until the tooltip names a layer (a lit dot)
    const sel = '[data-xr-key] .dot-card-body .skin-surface > :first-child'
    if (!(await page.waitFor(`!!document.querySelector('${sel}')`, 15000))) return false
    await page.key('X', 'KeyX', 88, 8)
    if (!(await page.waitFor(`!!document.querySelector('.xr-overlay')`, 5000))) return false
    let lit = false
    for (const [fx, fy] of [[.5, .4], [.45, .35], [.55, .45], [.4, .3], [.6, .5], [.5, .25], [.35, .5], [.5, .6]]) {
      const c = await page.js<{ x: number; y: number }>(`(() => { const b = document.querySelector('${sel}'); b.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width * ${fx}, y: r.top + r.height * ${fy} } })()`)
      await page.mouse('mouseMoved', c.x, c.y, 0)
      if ((lit = await page.waitFor(`/layer [0-9]/.test(document.querySelector('.xr-tip')?.textContent ?? '')`, 1500))) break
    }
    if (!lit) return false
  }
  await sleep(400)
  return true
}

/** The button each press option holds down. */
const PRESSES = [['press', '.pill-btn'], ['press-multi', '.pill > .pill-btn + .pill-btn']] as const
const pressing = (opts: Option[]) => opts.includes('press') || opts.includes('press-multi')

/** Hovers, keyboard-focuses or taps a card control (its overlay element, `data-dot-focus`); false if it never got there. */
async function reach(page: Page, t: Target, phone: boolean): Promise<boolean> {
  const sel = JSON.stringify(`[data-dot-focus="${t.key}"]`)
  if (!(await page.waitFor(`!!document.querySelector(${sel})`, 15000))) return false
  const c = await page.js<{ x: number; y: number }>(`(() => { const b = document.querySelector(${sel}); b.closest('canvas, svg, .dot-a11y-group')?.parentElement?.scrollIntoView({ block: 'center' }); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 } })()`)
  await sleep(600)
  if (t.how === 'hover') { await page.mouse('mouseMoved', c.x, c.y, 0); await sleep(800); return true }
  if (t.how === 'tap' || t.how === 'hold') {
    if (phone && t.how === 'tap') await page.tap(c.x, c.y)
    // held like a real click: a press and release inside one frame merge, and a still card never sees the button go down
    else { await page.mouse('mouseMoved', c.x, c.y, 0); await page.mouse('mousePressed', c.x, c.y); await sleep(t.how === 'hold' ? 900 : 120); await page.mouse('mouseReleased', c.x, c.y); await page.mouse('mouseMoved', 4, 4, 0) }
    await page.js(`(document.activeElement?.blur?.(), 1)`)
    await sleep(1500)
    return true
  }
  // from the keyboard: land on it without a ring, step back, then Tab onto it
  await page.js(`document.querySelector(${sel}).focus({ preventScroll: true, focusVisible: false }), 1`)
  await page.key('Tab', 'Tab', 9, 8)
  await page.key('Tab', 'Tab', 9)
  await sleep(800)
  return page.js<boolean>(`(() => { const a = document.activeElement; return !!a && a.getAttribute('data-dot-focus') === ${JSON.stringify(t.key)} && a.matches(':focus-visible') })()`)
}

mkdirSync(out, { recursive: true })
const server = await serveDist(4318)
const openPage = async (m: boolean): Promise<Page> => {
  const p = await launch(1280, 900, { mouse: m, flags: SHOT_SEED })
  // `load-failed`: while Fetch is on, every paused request (a board chunk) is answered 404, as after a new deploy; `likes`:
  // the likes widgets read is answered with its counts
  p.on('Fetch.requestPaused', e => {
    const likes = /\/api\/likes\/widgets/.test(e.request?.url ?? '')
    void p.cdp('Fetch.fulfillRequest', likes ? { requestId: e.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'application/json' }], body: LIKES_BODY }
      : { requestId: e.requestId, responseCode: 404, body: Buffer.from('gone').toString('base64') }).catch(() => {})
  })
  return p
}
const todo = [...(parsed as Item[])].sort((a, b) => Number(pressing(a.opts)) - Number(pressing(b.opts)))
const workers = Math.max(1, Math.min(todo.length, Number(process.env.SHOTS_CONCURRENCY) || (availableParallelism() >= 4 || process.env.GITHUB_ACTIONS ? 3 : 1)))
let next = 0, failed = 0
try {
  // open the first Chrome before launching sibling workers so cold runners load the binary into OS page cache once
  const firstMouse = pressing(todo[0].opts)
  const firstPage = await openPage(firstMouse)
  await Promise.all(Array.from({ length: workers }, async (_, wi) => {
    let page: Page | undefined = wi === 0 ? firstPage : undefined, mouse = wi === 0 ? firstMouse : false
    try {
      while (next < todo.length) {
        const it = todo[next++]
        const phone = it.width <= 600, H = phone ? 844 : 900, t = Date.now(), dpr = it.opts.includes('2x') ? 2 : 1
        const needMouse = pressing(it.opts)
        if (!page || needMouse !== mouse) { await page?.close(); page = await openPage(needMouse); mouse = needMouse }
        await page.cdp('Emulation.setDeviceMetricsOverride', { width: it.width, height: H, deviceScaleFactor: dpr, mobile: phone })
        await page.cdp('Emulation.setTouchEmulationEnabled', phone ? { enabled: true, maxTouchPoints: 5 } : { enabled: false })
        await page.cdp('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: it.opts.includes('motion') ? 'no-preference' : 'reduce' }, { name: 'prefers-color-scheme', value: it.scheme }] })
        // the stored theme, set on the site's origin before the page loads
        await page.cdp('Page.navigate', { url: `${server.url}favicon.svg` }); await sleep(150)
        await page.js(`localStorage.setItem('dot480:theme', ${JSON.stringify(JSON.stringify({ scheme: it.scheme, accent: it.accent }))})`).catch(() => {})
        await page.setFlags(shotFlags(it.opts)).catch(() => {})
        await page.js(it.opts.includes('pro') ? `localStorage.setItem('dot480:pro', 'on')` : `localStorage.removeItem('dot480:pro')`).catch(() => {})
        await page.js(it.opts.includes('trending') ? `localStorage.setItem('dot480:trending', JSON.stringify({ at: Date.now(), t: ${JSON.stringify(TREND_SEED)} }))` : `localStorage.removeItem('dot480:trending')`).catch(() => {})
        await page.js('window.__shotOld = 1').catch(() => {})
        const paused = [...(it.opts.includes('load-failed') ? boardChunks().map(f => `*/assets/${f}*`) : []), ...(liking(it.opts) ? [LIKES_URL] : [])]
        if (paused.length) await page.cdp('Fetch.enable', { patterns: paused.map(urlPattern => ({ urlPattern })) })
        await page.cdp('Page.navigate', { url: new URL(it.route.slice(1), server.url).href })
        const ok = await page.waitFor(`!window.__shotOld && document.readyState === 'complete' && !document.querySelector('.view-loading, [aria-busy="true"]')`, 30000)
        await page.js(`document.fonts.ready.then(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))))`).catch(() => {})
        await sleep(1500)
        const state = (await act(page, it.opts, phone)) && (!it.target || (await reach(page, it.target, phone)))
        if (it.key) { await page.key(it.key, it.key, KEYS[it.key]); await page.js(`(document.activeElement?.blur?.(), 1)`).catch(() => {}); await sleep(800) }
        if (it.wait) await sleep(it.wait * 1000)
        // q=<word>: typed into the open palette (a phone opens it on the list, so the field takes focus first), else into
        // the card page's word field (a card with `typing`, #460)
        if (it.query) { await page.js(`(document.querySelector('.pal-input') ?? document.querySelector('.wp-type input'))?.focus(), 1`).catch(() => {}); await page.cdp('Input.insertText', { text: it.query }); await sleep(800) }
        // a full page (capped), except the viewport-only options
        if (!it.target && !it.opts.some(o => VIEWPORT.includes(o))) {
          const h = Math.min(4000, Math.max(H, Math.ceil(await page.js<number>('document.documentElement.scrollHeight').catch(() => H))))
          await page.cdp('Emulation.setDeviceMetricsOverride', { width: it.width, height: h, deviceScaleFactor: dpr, mobile: phone })
          await sleep(800)
        }
        await page.shot(join(out, it.file))
        // let go of a held press off the button, so it doesn't fire
        if (needMouse) { await page.mouse('mouseMoved', 4, H - 4); await page.mouse('mouseReleased', 4, H - 4) }
        if (!ok || !state) failed++
        console.log(`${ok && state ? 'OK       ' : 'NOT READY'} ${it.file} (${((Date.now() - t) / 1000).toFixed(1)} s)`)
        if (paused.length) await page.cdp('Fetch.disable').catch(() => {})
        if (it.opts.some(o => STATES[o])) await page.js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`).catch(() => {})
      }
    } finally {
      await page?.close()
    }
  }))
} finally {
  server.stop()
}
process.exit(failed ? 1 : 0)
