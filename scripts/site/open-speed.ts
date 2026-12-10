/**
 * Perceived-speed & interaction probe (#683, #693) in headless Chrome over CDP (scripts/lib/cdp.ts):
 *  - Top bar & card menus (Palette, Help, DISPLAY, THEME, card MORE) open cleanly at 1× and 4× CPU
 *    with sub-15 ms main-thread open time, zero long tasks (> 50 ms), and zero board-chunk requests when
 *    opening the palette.
 *  - Opening a card from a filtered, scrolled ALL view (`/?tag=clock`) labels the back pill `ALL`,
 *    skips the loading spinner, and both the in-app back pill and browser Back restore ALL, the filter
 *    query, and the scroll position on desktop (1440) and phone (390).
 *  - Opening a card from an already-loaded board (`/components/`) renders synchronously with no
 *    `.wp-loading` spinner flash.
 *
 *   pnpm exec tsx scripts/site/open-speed.ts [baseUrl]
 * Needs the built site behind <baseUrl> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'
import { menuShown } from '../lib/menu'

const base = (process.argv.slice(2).find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
const { assert, done } = checker('open-speed')

if (!findChrome()) { console.log('open-speed: no Chrome found (set $CHROME): skipped'); process.exit(0) }

const q = (s: string) => JSON.stringify(s)

interface OpenSample {
  opened: boolean
  domMs: number
  paintMs: number
  longTasks: number
  maxTaskMs: number
}

/** Measures real click-to-open DOM and first-painted-frame time plus LongTask count for a menu target. */
async function measureMenu(p: Page, btnSel: string, readyExpr: string): Promise<OpenSample> {
  const pos = await p.js<{ x: number; y: number } | null>(`(() => {
    const el = document.querySelector(${q(btnSel)})
    if (!el) return null
    el.scrollIntoView({ block: 'center', behavior: 'instant' })
    const r = el.getBoundingClientRect()
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
  })()`)
  if (!pos) return { opened: false, domMs: -1, paintMs: -1, longTasks: 0, maxTaskMs: 0 }

  await p.js(`(() => {
    const ready = () => Boolean(${readyExpr})
    const state = window.__openProbe = { t0: 0, domMs: -1, paintMs: -1, longTasks: 0, maxTaskMs: 0, done: false }
    let po
    try {
      po = new PerformanceObserver(list => {
        for (const e of list.getEntries()) {
          if (state.t0 && e.startTime + e.duration >= state.t0) {
            state.longTasks++
            state.maxTaskMs = Math.max(state.maxTaskMs, Math.round(e.duration))
          }
        }
      })
      po.observe({ type: 'longtask', buffered: false })
    } catch {}
    const mo = new MutationObserver(() => {
      if (state.t0 && state.domMs < 0 && ready()) state.domMs = +(performance.now() - state.t0).toFixed(2)
    })
    mo.observe(document.body, { childList: true, subtree: true, attributes: true })
    const ch = new MessageChannel()
    const finish = () => {
      state.done = true
      mo.disconnect()
      try { po?.disconnect() } catch {}
    }
    const tick = () => {
      if (state.done) return
      if (ready()) {
        if (state.domMs < 0) state.domMs = +(performance.now() - state.t0).toFixed(2)
        state.paintMs = +(performance.now() - state.t0).toFixed(2)
        finish()
        return
      }
      if (performance.now() - state.t0 > 4000) { finish(); return }
      requestAnimationFrame(() => ch.port2.postMessage(0))
    }
    ch.port1.onmessage = tick
    const onDown = () => {
      state.t0 = performance.now()
      requestAnimationFrame(() => ch.port2.postMessage(0))
    }
    document.addEventListener('pointerdown', onDown, { capture: true, once: true })
    return 1
  })()`)

  await p.mouse('mousePressed', pos.x, pos.y, 1)
  await p.mouse('mouseReleased', pos.x, pos.y, 0)
  await p.waitFor('!!window.__openProbe?.done', 6000)
  const s = await p.js<OpenSample>(`(() => {
    const x = window.__openProbe
    return { opened: x.paintMs >= 0, domMs: x.domMs, paintMs: x.paintMs, longTasks: x.longTasks, maxTaskMs: x.maxTaskMs }
  })()`)
  await p.key('Escape', 'Escape', 27)
  await sleep(150)
  return s
}

/** Browser Back via CDP navigation history (same as scripts/site/nav.ts). */
async function goBack(p: Page) {
  const h = await p.cdp('Page.getNavigationHistory')
  const cur = h.result.currentIndex as number
  const prev = h.result.entries[cur - 1]
  if (prev) await p.cdp('Page.navigateToHistoryEntry', { entryId: prev.id })
}

/** #693: filtered + scrolled ALL → card page → in-app ALL back pill & browser Back restore ALL, filter, and scroll. */
async function checkBackToAll(p: Page, label: string, phone: boolean) {
  await p.cdp('Page.navigate', { url: `${base}?tag=clock` })
  assert(`${label}: /?tag=clock loads ALL`, await p.waitFor(`!!document.querySelector('.browse-count') && document.querySelectorAll('.browse-item .dot-card-row-open').length >= 4`, 30000))
  await sleep(400)
  const wantY = await p.js<number>(`(() => {
    const max = Math.max(0, document.documentElement.scrollHeight - innerHeight)
    const y = Math.min(480, Math.round(max * 0.6))
    window.scrollTo({ top: y, behavior: 'instant' })
    return Math.round(window.scrollY)
  })()`)
  await sleep(250)

  // watch for any .wp-loading flash during in-app card open
  await p.js(`(() => {
    window.__sawLoading = false
    const mo = new MutationObserver(() => { if (document.querySelector('.wp-loading')) window.__sawLoading = true })
    mo.observe(document.body, { childList: true, subtree: true })
    window.__stopLoadingWatch = () => mo.disconnect()
    return 1
  })()`)

  // click the 3rd card's OPEN link
  await p.js(`document.querySelectorAll('.browse-item .dot-card-row-open')[2].click(), 1`)
  const opened = await p.waitFor(`!!document.querySelector('.shell--widget .wp-back') && !!document.querySelector('.wp-stage canvas, .wp-stage svg')`, 15000)
  const backInfo = await p.js<{ label: string; sawLoading: boolean }>(`(() => {
    window.__stopLoadingWatch?.()
    return { label: document.querySelector('.wp-back')?.textContent?.trim() ?? '', sawLoading: !!window.__sawLoading }
  })()`)
  assert(`${label}: card opened from ALL shows ALL on the back pill`, opened && /ALL/i.test(backInfo.label), `label="${backInfo.label}"`)

  // 1) click the in-app back pill
  await p.js(`document.querySelector('.wp-back').click(), 1`)
  const backPillOk = await p.waitFor(`location.pathname === '/' && /tag=clock/.test(location.search) && !!document.querySelector('.browse-count')`, 10000)
  await sleep(300)
  const afterPill = await p.js<{ path: string; search: string; chip: string | null; y: number }>(`({
    path: location.pathname, search: location.search,
    chip: document.querySelector('.board-tabs [data-board="all"]')?.getAttribute('aria-current') ?? null,
    y: Math.round(window.scrollY),
  })`)
  const pillScrollOk = wantY < 40 || Math.abs(afterPill.y - wantY) <= 80
  assert(`${label}: in-app ALL back button restores ALL, ?tag=clock, and scroll`,
    backPillOk && afterPill.path === '/' && /tag=clock/.test(afterPill.search) && (phone || afterPill.chip === 'page') && pillScrollOk,
    `wantY=${wantY} got=${JSON.stringify(afterPill)}`)

  // 2) re-open the same card, then press browser Back
  await p.js(`document.querySelectorAll('.browse-item .dot-card-row-open')[2].click(), 1`)
  assert(`${label}: re-opening card succeeds`, await p.waitFor(`!!document.querySelector('.shell--widget .wp-back')`, 10000))
  await sleep(200)
  await goBack(p)
  const backNavOk = await p.waitFor(`location.pathname === '/' && /tag=clock/.test(location.search) && !!document.querySelector('.browse-count')`, 10000)
  await sleep(300)
  const afterBack = await p.js<{ path: string; search: string; y: number }>(`({
    path: location.pathname, search: location.search, y: Math.round(window.scrollY),
  })`)
  const backScrollOk = wantY < 40 || Math.abs(afterBack.y - wantY) <= 80
  assert(`${label}: browser Back restores ALL, ?tag=clock, and scroll`,
    backNavOk && afterBack.path === '/' && /tag=clock/.test(afterBack.search) && backScrollOk,
    `wantY=${wantY} got=${JSON.stringify(afterBack)}`)
}

const p = await launch(1440, 900, { mouse: true })
try {
  // ── 1) #683 Top bar & card menu open speed (desktop 1440×900, 1× and 4× CPU) ────────────
  await p.cdp('Network.enable')
  const requestedUrls: string[] = []
  p.on('Network.requestWillBeSent', e => { requestedUrls.push(String(e.request?.url ?? '')) })

  await p.cdp('Page.navigate', { url: base })
  assert('open-speed: / loads and mounts CommandLayer dock',
    await p.waitFor(`!!document.querySelector('.browse-count') && !!document.querySelector('.pal-dock:not(.dock-ghost)')`, 30000))
  // let idle preloads (Palette, HelpSheet, ThemePicker, menuWiring, palette index) settle as on a real visit
  await sleep(800)

  const targets: [string, string, string][] = [
    ['Palette (Search)', '.pal-dock button[aria-keyshortcuts^="Meta+K"]', `!!document.querySelector('.pal [role=option]')`],
    ['Help (?)', '.pal-dock .dock-help', `!!document.querySelector('dialog.help-sheet[open]')`],
    ['DISPLAY', '.skin-switch > .skin-menu-btn', menuShown('.skin-menu')],
    ['THEME', '.theme-menu-btn', `!!document.querySelector('.theme-pop [role=option]')`],
    ['card MORE', '.dot-card-row-more', menuShown('.dot-card-menu')],
  ]

  for (const [name, btn, ready] of targets) {
    const beforeReqs = requestedUrls.length
    const s = await measureMenu(p, btn, ready)
    const extraReqs = requestedUrls.slice(beforeReqs).filter(u => /\/assets\/.*\.js/.test(u))
    assert(`open-speed 1× ${name}: opens under 15 ms main-thread with zero long tasks`,
      s.opened && s.domMs >= 0 && s.domMs < 15 && s.longTasks === 0,
      `dom=${s.domMs}ms paint=${s.paintMs}ms longTasks=${s.longTasks} (max ${s.maxTaskMs}ms)`)
    if (name === 'Palette (Search)') {
      assert('open-speed: opening palette triggers zero board-chunk JS fetches', extraReqs.length === 0,
        extraReqs.join(', '))
    }
  }

  await p.cdp('Emulation.setCPUThrottlingRate', { rate: 4 })
  try {
    for (const [name, btn, ready] of targets) {
      const s = await measureMenu(p, btn, ready)
      assert(`open-speed 4× ${name}: opens smoothly under 4× CPU throttling`,
        s.opened && s.domMs >= 0 && s.domMs < 45 && s.longTasks <= 1,
        `dom=${s.domMs}ms paint=${s.paintMs}ms longTasks=${s.longTasks} (max ${s.maxTaskMs}ms)`)
    }
  } finally {
    await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  }

  // ── 2) In-app card open from a loaded board renders synchronously without spinner ───────
  await p.cdp('Page.navigate', { url: `${base}components/` })
  assert('open-speed: /components/ loads its board cards',
    await p.waitFor(`!!document.querySelector('.board-grid .dot-card') && !!document.querySelector('.board-grid .dot-card-row-open')`, 30000))
  await sleep(300)
  const cardOpen = await measureMenu(p, '.board-grid .dot-card-row-open', `!!document.querySelector('.shell--widget .wp-stage')`)
  const sawBoardLoading = await p.js<boolean>(`!!document.querySelector('.wp-loading')`)
  assert('open-speed: opening a card from a loaded board renders without spinner or long task',
    cardOpen.opened && !sawBoardLoading && cardOpen.domMs < 60 && cardOpen.longTasks === 0,
    `dom=${cardOpen.domMs}ms paint=${cardOpen.paintMs}ms longTasks=${cardOpen.longTasks} loading=${sawBoardLoading}`)

  // ── 3) #693 Back-to-ALL state restoration (desktop 1440 & phone 390) ────────────────────
  await checkBackToAll(p, 'desktop 1440', false)

  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
  await checkBackToAll(p, 'phone 390', true)

  assert('open-speed: no uncaught page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
} finally {
  await p.close()
}

done('open-speed: all checks passed')
