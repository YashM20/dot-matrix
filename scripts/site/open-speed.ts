/**
 * Opening things without waiting on board chunks (#683, #693), in headless Chrome over CDP (scripts/lib/cdp.ts):
 *  - the palette opens with every card listed and fetches no board chunk;
 *  - a card opened from a filtered, scrolled ALL (`/?tag=clock`) names ALL on its close button, and both close and the
 *    browser's Back bring back ALL with its filter and scroll, on desktop (1440) and phone (390);
 *  - ALL, a card, NEXT, then close: still back on ALL.
 * It also times each top-bar panel and a card open, from the press to the first frame that shows the panel, cold and
 * warm. The command menu and help hold the #683 budget (DOM work under 10 ms at 1x, 16 ms at 4x, the first frame
 * within one display frame of that, no long task over 50 ms; a miss is tried twice more on a fresh load and fails on
 * two of three, #807); the other panels are logged only. The help sheet must show its panel on the first frame after
 * its DOM is ready, counted in frames, so a slow runner can't hide a late peek (#817). The THEME popover's
 * slot is filled by the command layer before any press, so a first click renders it on its own frame (#753).
 *
 *   pnpm exec tsx scripts/site/open-speed.ts [baseUrl]
 * Needs the built site behind <baseUrl> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { cpus } from 'node:os'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'
import { boardIds } from '../../src/widgets/manifest'

const base = (process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const { assert, done } = checker('open-speed')

if (!findChrome()) { console.log('open-speed: no Chrome found (set $CHROME): skipped'); process.exit(0) }

/** The card page's close (the last link in its own row, named by where it goes back to) and its NEXT. */
const BACK = `document.querySelector('.wp-close a.pill-btn')`
const NEXT = `document.querySelector('.wp-step a.pill-btn[aria-label^="Next card"]')`
const ON_CARD = `!!${BACK} && !!document.querySelector('.wp-stage canvas, .wp-stage svg')`
const ON_ALL = `location.pathname === '/' && /tag=clock/.test(location.search) && !!document.querySelector('.browse-count')`
/** A board's chunk: vite names it after the board's module (`<board>-<hash>.js`); boards kept in a folder are missed. */
const BOARD_CHUNK = new RegExp(`/assets/(${boardIds.join('|')})-[\\w-]+\\.js`)

/** Browser Back via CDP navigation history (as scripts/site/nav.ts does). */
async function goBack(p: Page) {
  const h = await p.cdp('Page.getNavigationHistory')
  const prev = h.result.entries[(h.result.currentIndex as number) - 1]
  if (prev) await p.cdp('Page.navigateToHistoryEntry', { entryId: prev.id })
}

/** Filtered ALL, scrolled; returns the scroll it was left at. */
async function openAll(p: Page, label: string) {
  await p.cdp('Page.navigate', { url: `${base}?tag=clock` })
  assert(`${label}: /?tag=clock loads ALL`, await p.waitFor(`${ON_ALL} && document.querySelectorAll('.browse-item .dot-card-row-open').length >= 4`, 30000))
  await sleep(400)
  const y = await p.js<number>(`(() => {
    const max = Math.max(0, document.documentElement.scrollHeight - innerHeight)
    scrollTo({ top: Math.min(480, Math.round(max * 0.6)), behavior: 'instant' })
    return Math.round(scrollY)
  })()`)
  await sleep(250)
  return y
}
const openThird = (p: Page) => p.js(`document.querySelectorAll('.browse-item .dot-card-row-open')[2].click(), 1`)

/** Back on ALL with its filter, the ALL chip current (desktop) and the scroll it was left at. */
async function backOnAll(p: Page, what: string, wantY: number, phone: boolean) {
  const ok = await p.waitFor(ON_ALL, 10000)
  await sleep(300)
  const at = await p.js<{ search: string; chip: string | null; y: number }>(`({
    search: location.search, y: Math.round(scrollY),
    chip: document.querySelector('.board-group-tabs [data-board="all"]')?.getAttribute('aria-current') ?? null,
  })`)
  assert(what, ok && (phone || at.chip === 'page') && (wantY < 40 || Math.abs(at.y - wantY) <= 80), `wantY=${wantY} got=${JSON.stringify(at)}`)
}

async function checkBackToAll(p: Page, label: string, phone: boolean) {
  const wantY = await openAll(p, label)
  await openThird(p)
  const opened = await p.waitFor(ON_CARD, 15000)
  const pill = await p.js<string>(`${BACK}?.getAttribute('aria-label') ?? ''`)
  assert(`${label}: a card opened from ALL names ALL on its close button`, opened && pill === 'Back to all cards', `label="${pill}"`)
  await p.js(`${BACK}.click(), 1`)
  await backOnAll(p, `${label}: close brings back ALL, its filter and scroll`, wantY, phone)

  await openThird(p)
  assert(`${label}: the card opens again`, await p.waitFor(ON_CARD, 10000))
  await sleep(200)
  await goBack(p)
  await backOnAll(p, `${label}: browser Back brings back ALL, its filter and scroll`, wantY, phone)
}

interface OpenTiming {
  frameMs: number
  /** Frames from the one after the DOM was ready to the first that shows the panel: 1 when that first frame shows it. */
  frames: number
  /** The first frame whose own callback of ours saw the panel (the reading before #807), for comparison. */
  rafMs: number
  domMs: number
  maxLongTaskMs: number
  longTasksOver50: number
}

/** A page expression: true when `sel` has a box that overlaps the viewport (a sheet's panel still below it is not open yet). */
const inView = (sel: string) => `(() => { const r = document.querySelector(${JSON.stringify(sel)})?.getBoundingClientRect()
  return !!r && r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0 && r.left < innerWidth && r.right > 0 })()`

/**
 * Pointerdown to the first frame that shows the panel, in ms: the clock starts in a capture `pointerdown` listener,
 * records when `ready` turns true (via MutationObserver, `domMs`), then takes the time at each animation frame's
 * callback and stops at the first frame that shows the panel (`frameMs`, -1 if none within 2 s). Whether a frame shows
 * it is read in a ResizeObserver callback, which runs after every animation frame callback and the layout of that same
 * frame: the page may bring the panel into view in its own callback of that frame (the help sheet's peek), and a
 * callback of ours that ran before it would wrongly put the panel one frame later (#807). `rafMs` is the old reading,
 * taken in our callback, printed for comparison. A PerformanceObserver watches for any long
 * task over 50 ms through the open and 200 ms after; the records still queued at the end are drained before it stops,
 * so a task that ends right at the window's edge is counted too (#726). A real press and release over CDP.
 */
async function timeOpen(p: Page, btn: string, ready: string, visible = 'true'): Promise<OpenTiming> {
  const at = await p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${JSON.stringify(btn)}); if (!el) return null
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!at) return { frameMs: -1, frames: 0, rafMs: -1, domMs: -1, maxLongTaskMs: 0, longTasksOver50: 0 }
  await p.js(`(() => {
    const s = window.__open = { t0: 0, domMs: -1, frameMs: -1, frames: 0, rafMs: -1, longTasks: [], done: false }
    const ready = () => Boolean(${ready}), visible = () => Boolean(${visible})
    const take = entries => { for (const e of entries) if (s.t0 && e.startTime + e.duration >= s.t0) s.longTasks.push(+e.duration.toFixed(1)) }
    const po = new PerformanceObserver(list => take(list.getEntries()))
    try { po.observe({ type: 'longtask', buffered: false }) } catch {}
    const frame = () => {
      const now = performance.now(), at = +(now - s.t0).toFixed(1)
      s.frames++
      if (s.rafMs < 0 && visible()) s.rafMs = at
      // a new observation is reported in this frame, after its animation frame callbacks and its layout
      const ro = new ResizeObserver(() => {
        ro.disconnect()
        if (visible()) s.frameMs = at
        else if (now - s.t0 < 2000) { requestAnimationFrame(frame); return }
        setTimeout(() => { take(po.takeRecords()); po.disconnect(); s.done = true }, 200)
      })
      ro.observe(document.documentElement)
    }
    const finish = () => {
      if (s.domMs >= 0) return
      s.domMs = +(performance.now() - s.t0).toFixed(1)
      mo.disconnect()
      requestAnimationFrame(frame)
    }
    const mo = new MutationObserver(() => { if (s.t0 && ready()) finish() })
    addEventListener('pointerdown', () => {
      s.t0 = performance.now()
      mo.observe(document.body, { childList: true, subtree: true, attributes: true })
      if (ready()) finish()
    }, { capture: true, once: true })
    return 1
  })()`)
  await p.mouse('mousePressed', at.x, at.y, 1)
  await p.mouse('mouseReleased', at.x, at.y, 0)
  await p.waitFor('window.__open.done', 5000)
  const raw = await p.js<{ frameMs: number; frames: number; rafMs: number; domMs: number; longTasks: number[] }>('({ frameMs: window.__open.frameMs, frames: window.__open.frames, rafMs: window.__open.rafMs, domMs: window.__open.domMs, longTasks: window.__open.longTasks })')
  await p.key('Escape', 'Escape', 27)
  await sleep(250)
  const maxLongTaskMs = raw.longTasks.length ? Math.max(...raw.longTasks) : 0
  const longTasksOver50 = raw.longTasks.filter(d => d > 50).length
  return { frameMs: raw.frameMs, frames: raw.frames, rafMs: raw.rafMs, domMs: raw.domMs, maxLongTaskMs, longTasksOver50 }
}

/** One display frame at 60 Hz: the most the next animation frame can wait for the vsync. */
const FRAME_MS = 16.7
const gap = (t: OpenTiming) => t.frameMs >= 0 && t.domMs >= 0 ? +(t.frameMs - t.domMs).toFixed(1) : -1
const fmt = (t: OpenTiming) => `${t.frameMs} ms (dom ${t.domMs} ms, gap ${gap(t)} ms in ${t.frames} frame${t.frames === 1 ? '' : 's'}, raf ${t.rafMs} ms, maxLT ${t.maxLongTaskMs} ms, >50ms ${t.longTasksOver50})`

// the runner's CPU, so runs on different runner types can be told apart (#807, #817)
console.log(`open-speed: CPU ${cpus()[0]?.model ?? 'unknown'} × ${cpus().length}`)
const p = await launch(1440, 900, { mouse: true })
try {
  // 1) the palette lists every card from the static catalog: no board chunk loads to open it (#683)
  await p.cdp('Network.enable')
  const urls: string[] = []
  p.on('Network.requestWillBeSent', e => { urls.push(String(e.request?.url ?? '')) })
  await p.cdp('Page.navigate', { url: `${base}components/` })
  assert('palette: /components/ loads with the command layer', await p.waitFor(`!!document.querySelector('.board-grid .dot-card') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000))
  await sleep(1500) // the layer's idle chunk warm-up
  const before = urls.length
  await p.js(`document.querySelector('.pal-dock button[aria-keyshortcuts^="Meta+K"]').click(), 1`)
  const listed = await p.waitFor(`document.querySelectorAll('.pal [role=option]').length > 10`, 10000)
  await sleep(500)
  const boards = urls.slice(before).filter(u => BOARD_CHUNK.test(u))
  assert('palette: opens with its list and fetches no board chunk', listed && boards.length === 0, boards.join(', '))
  await p.key('Escape', 'Escape', 27)

  // top-bar command menu and help sheet budgets (#683): < 10 ms at 1x, < 16 ms at 4x, no long task > 50 ms
  // [name, button, in the page, in view]: the help panel is in the page before it is on screen (it rises from below), so
  // its first frame is the first one where the panel overlaps the viewport (#726)
  const TOPBAR_PANELS: [string, string, string, string][] = [
    ['palette', '.pal-dock button[aria-keyshortcuts^="Meta+K"]', `!!document.querySelector('.pal [role=option]')`, inView('.pal')],
    ['help', '.pal-dock .dock-help', `!!document.querySelector('dialog.help-sheet[open] .sheet-panel')`, inView('dialog.help-sheet[open] .sheet-panel')],
  ]
  const OTHER_PANELS: [string, string, string][] = [
    ['display', '.skin-switch > .skin-menu-btn', menuShown('.skin-menu')],
    ['theme', '.theme-menu-btn', `!!document.querySelector('.theme-pop [role=option]')`],
    ['card more', '.dot-card-row-more', menuShown('.dot-card-menu')],
  ]
  /** Load `path` at full speed until it is ready and its THEME popover is filled, let it settle, then throttle by `rate`. */
  const load = async (path: string, readyExpr: string, rate: number) => {
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    await p.cdp('Page.navigate', { url: `${base}${path}` })
    await p.waitFor(readyExpr, 30000)
    const themeReady = await p.waitFor('window.__themePopoverReady === true', 15000)
    await sleep(2000)
    await p.cdp('Emulation.setCPUThrottlingRate', { rate })
    return themeReady
  }
  /** The #683 budget for one panel, cold and warm, as named checks. */
  const budget = (label: string, limitMs: number, { cold, warm }: { cold: OpenTiming; warm: OpenTiming }): [string, boolean][] => [
    [`${label} cold puts the open state in the DOM under ${limitMs} ms`, cold.domMs >= 0 && cold.domMs < limitMs],
    [`${label} warm puts the open state in the DOM under ${limitMs} ms`, warm.domMs >= 0 && warm.domMs < limitMs],
    [`${label} cold paints within one frame of that`, cold.frameMs >= 0 && cold.frameMs < limitMs + FRAME_MS],
    [`${label} warm paints within one frame of that`, warm.frameMs >= 0 && warm.frameMs < limitMs + FRAME_MS],
    [`${label} cold has no long task over 50 ms`, cold.longTasksOver50 === 0],
    [`${label} warm has no long task over 50 ms`, warm.longTasksOver50 === 0],
  ]
  for (const [pageLabel, path, readyExpr, checkBudget] of [
    ['components', 'components/', `!!document.querySelector('.board-grid .dot-card-row-more') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, true],
    ['home', '', `!!document.querySelector('.browse-grid .dot-card-row-more') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, true],
  ] as const) {
    for (const rate of [1, 4] as const) {
      const limitMs = rate === 1 ? 10 : 16
      // nothing has pointed at THEME yet: only the command layer can have filled its popover's slot (#753)
      assert(`open-speed: ${pageLabel} ${rate}× the THEME popover is ready before any press`, await load(path, readyExpr, rate))
      for (const [name, btn, ready, visible] of TOPBAR_PANELS) {
        const label = `open-speed: ${pageLabel} ${rate}× ${name}`
        const runs = [{ cold: await timeOpen(p, btn, ready, visible), warm: await timeOpen(p, btn, ready, visible) }]
        console.log(`  time ${pageLabel} ${rate}× ${name}: cold ${fmt(runs[0].cold)} | warm ${fmt(runs[0].warm)}`)
        if (!checkBudget) continue
        // the work between pointerdown and the open state in the DOM is what the code controls, so it holds the
        // budget. The next animation frame then lands up to one display frame later, wherever the vsync falls, so the
        // first frame that shows the panel gets that frame on top (a runner's vsync phase alone moved it 2 to 8 ms
        // between runs). The rule is the recorded decision on #683.
        // A cold open happens once a load, so one sample of it carries all of a runner's noise: the help sheet's first
        // frame once came at 39.6 ms with its DOM at 12.4 ms (#807). A miss gets two more tries, each on a fresh load at
        // the same throttle, and fails when two of the three miss. A panel that is really over budget misses every time.
        if (budget(label, limitMs, runs[0]).some(([, ok]) => !ok)) {
          for (let k = 0; k < 2; k++) {
            await load(path, readyExpr, rate)
            runs.push({ cold: await timeOpen(p, btn, ready, visible), warm: await timeOpen(p, btn, ready, visible) })
            console.log(`  time ${pageLabel} ${rate}× ${name}, try ${k + 2}: cold ${fmt(runs.at(-1)!.cold)} | warm ${fmt(runs.at(-1)!.warm)}`)
          }
        }
        // the help sheet's peek lands in the commit that adds it, so the first frame after its DOM is ready shows the
        // panel at any CPU speed; from a passive effect it came a frame late on a slow runner (#817). Frames, not ms
        if (name === 'help') {
          const late = runs.flatMap(r => [r.cold, r.warm]).filter(t => t.frames !== 1)
          assert(`${label} shows its panel on the first frame after its DOM is ready`, !late.length, late.map(fmt).join(' ; '))
        }
        const results = runs.map(r => budget(label, limitMs, r))
        results[0].forEach(([check], i) => {
          const passed = results.filter(r => r[i][1]).length
          const tries = runs.length > 1 ? ` (${passed} of ${runs.length} tries)` : ''
          assert(check + tries, passed * 2 > runs.length, runs.map(r => `cold ${fmt(r.cold)} | warm ${fmt(r.warm)}`).join(' ; '))
        })
      }
      if (pageLabel === 'components') {
        for (const [name, btn, ready] of OTHER_PANELS) {
          const cold = await timeOpen(p, btn, ready), warm = await timeOpen(p, btn, ready)
          console.log(`  time ${pageLabel} ${rate}× ${name}: cold ${fmt(cold)} | warm ${fmt(warm)}`)
        }
        const cardOpen = await timeOpen(p, '.board-grid .dot-card-row-open', `!!document.querySelector('.shell--widget .wp-stage')`)
        console.log(`  time ${pageLabel} ${rate}× card open from its board: ${fmt(cardOpen)}`)
      }
      await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
    }
  }

  // 2) Back to ALL (#693)
  await checkBackToAll(p, 'desktop 1440', false)

  // 3) ALL → card → NEXT → close: ALL, not the first card
  const wantY = await openAll(p, 'next')
  await openThird(p)
  assert('next: the card opens', await p.waitFor(ON_CARD, 15000))
  const first = await p.js<string>('location.pathname')
  await p.js(`${NEXT}.click(), 1`)
  const moved = await p.waitFor(`location.pathname !== ${JSON.stringify(first)} && ${ON_CARD}`, 10000)
  const pill = await p.js<string>(`${BACK}?.getAttribute('aria-label') ?? ''`)
  assert('next: the next card still names ALL on its close button', moved && pill === 'Back to all cards', `label="${pill}"`)
  await p.js(`${BACK}.click(), 1`)
  await backOnAll(p, 'next: close after NEXT brings back ALL, its filter and scroll', wantY, false)

  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await checkBackToAll(p, 'phone 390', true)

  assert('open-speed: no uncaught page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
} finally {
  await p.close()
}

done('open-speed: all checks passed')
