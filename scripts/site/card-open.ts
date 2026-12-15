/**
 * Opening a card from ALL, cold (#752), in headless Chrome over CDP (scripts/lib/cdp.ts). Each run loads `/` with an
 * empty HTTP cache, so the card page's chunk (`WidgetPage-<hash>.js`) has to come over the network, then opens one
 * card by its name in the row under it. It times the press to the first frame that shows the card page, at 1x and 4x
 * CPU, on a desktop (1440, a mouse) and a phone (390, touch), two ways:
 *  - `tap`: the pointer goes straight to the name and presses (desktop), or a finger taps the name (phone);
 *  - `rest`: the pointer rests on the card itself first (desktop), or a finger touches the card and lifts (phone), and
 *    the press on the name comes 300 ms later, or once the chunk has landed (at most 2 s). With prefetch on intent (src/site/prefetch.ts) the chunk is fetched by
 *    the time of the press.
 * The network is a steady 4G-like link (100 ms round trip, 10 Mbit/s down), so the fetch costs what it would for a
 * visitor and not what it does on localhost. Each case runs `--runs` times (default 3); the table shows the median.
 *
 * Checks (exit 1 on a failure): the card opens every time; loading `/` fetches no card page chunk (a prefetch waits
 * for the visitor to point at a card); a `tap` fetches it no earlier than the press; a `rest` has fetched it before
 * the press; no page errors. The times are a report, in the log and the job summary.
 *
 *   pnpm exec tsx scripts/site/card-open.ts [baseUrl] [--runs 3]
 * Needs the built site behind <baseUrl> (CI's preview, or `vite preview`). Chrome: $CHROME or the usual paths.
 */
import { appendFileSync } from 'node:fs'
import { findChrome, launch, sleep, type Page } from '../lib/cdp'
import { checker } from '../lib/check'

const argv = process.argv.slice(2)
const base = (argv.find(a => /^https?:/.test(a)) ?? 'http://localhost:4173/').replace(/\/?$/, '/')
/** Opens per form, CPU rate and way; the table shows their median. */
const RUNS = Math.max(1, +(argv[argv.indexOf('--runs') + 1] ?? 3) || 3)
const { assert, done } = checker('card-open')

if (!findChrome()) { console.log('card-open: no Chrome found (set $CHROME): skipped'); process.exit(0) }

/** ALL is up: its rows are built and the slot we open has drawn its card. */
const SLOT = `document.querySelectorAll('.browse-grid .browse-item')[1]`
const ALL_READY = `(() => { const s = ${SLOT}; return !!s && !!s.querySelector('.dot-card-row-name') && !!s.querySelector('canvas, svg') })()`
/** The card page has drawn its card. */
const ON_CARD = `!!document.querySelector('.shell--widget .wp-stage canvas, .shell--widget .wp-stage svg')`
const CHUNK = /\/assets\/WidgetPage-[\w-]+\.js/
const RATES = [1, 4] as const
const WAYS = ['tap', 'rest'] as const
type Way = typeof WAYS[number]

interface Run { form: string; rate: number; way: Way; ms: number; fetchedAtPress: boolean; askedBeforePress: boolean; onLoad: boolean }
const runs: Run[] = []

/** Where the slot's card and its name are, after scrolling the slot to the middle of the screen. */
async function spots(p: Page) {
  return p.js<{ card: [number, number]; name: [number, number] } | null>(`(() => {
    const s = ${SLOT}; if (!s) return null
    s.scrollIntoView({ block: 'center', behavior: 'instant' })
    const mid = el => { const r = el.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2] }
    const card = s.querySelector('.dot-card'), name = s.querySelector('.dot-card-row-name')
    return card && name ? { card: mid(card), name: mid(name) } : null
  })()`)
}

/** Arms the clock: a capture `pointerdown` starts it, each animation frame after looks for the card page. */
const ARM = `(() => {
  const s = window.__co = { t0: 0, ms: -1, done: false }
  const frame = () => {
    const now = performance.now()
    if (${ON_CARD}) { s.ms = +(now - s.t0).toFixed(1); s.done = true }
    else if (now - s.t0 < 15000) requestAnimationFrame(frame)
    else s.done = true
  }
  addEventListener('pointerdown', () => { s.t0 = performance.now(); requestAnimationFrame(frame) }, { capture: true, once: true })
  return 1
})()`

async function one(p: Page, form: string, phone: boolean, rate: number, way: Way, chunk: { asked: number; got: number }, n: number) {
  // the pointer waits off the cards (the top bar), so nothing points at a card until the run says so
  if (!phone) await p.mouse('mouseMoved', 4, 4, 0)
  await p.cdp('Network.clearBrowserCache')
  chunk.asked = chunk.got = 0
  await p.cdp('Page.navigate', { url: base })
  const up = await p.waitFor(ALL_READY, 30000)
  await sleep(2500) // the page's idle chunks (command layer, hero, trending) settle
  const onLoad = chunk.asked > 0
  const at = up ? await spots(p) : null
  if (!at) { assert(`${form} ${rate}× ${way}: ALL shows the card and its name`, false); return }
  await sleep(300) // the scroll settles, and any hover it caused is over
  await p.cdp('Emulation.setCPUThrottlingRate', { rate })
  if (way === 'rest') {
    if (phone) await p.tap(...at.card); else await p.mouse('mouseMoved', ...at.card, 0)
    // a visitor looks at a card for a moment: at least 300 ms, and up to 2 s for the chunk to land on a slow runner
    const until = performance.now() + 2000
    await sleep(300)
    while (!chunk.got && performance.now() < until) await sleep(50)
  }
  await p.js(ARM)
  const askedBeforePress = chunk.asked > 0, fetchedAtPress = chunk.got > 0
  if (phone) await p.tap(...at.name)
  else { await p.mouse('mouseMoved', ...at.name, 0); await p.mouse('mousePressed', ...at.name, 1); await p.mouse('mouseReleased', ...at.name, 0) }
  await p.waitFor('window.__co.done', 20000)
  const ms = await p.js<number>('window.__co.ms')
  await p.cdp('Emulation.setCPUThrottlingRate', { rate: 1 })
  runs.push({ form, rate, way, ms, fetchedAtPress, askedBeforePress, onLoad })
  console.log(`  time ${form} ${rate}× ${way} #${n}: ${ms} ms (chunk ${fetchedAtPress ? 'fetched' : askedBeforePress ? 'on its way' : 'not asked'} at the press)`)
  assert(`${form} ${rate}× ${way}: the card page draws`, ms >= 0, `${ms} ms`)
  assert(`${form} ${rate}× ${way}: loading / fetches no card page chunk`, !onLoad)
  if (way === 'tap') assert(`${form} ${rate}× tap: the card page chunk starts no earlier than the press`, !askedBeforePress)
  else assert(`${form} ${rate}× rest: the card page chunk is fetched before the press`, fetchedAtPress)
}

const p = await launch(1440, 900, { mouse: true })
try {
  await p.cdp('Network.enable')
  await p.cdp('Network.emulateNetworkConditions', { offline: false, latency: 100, downloadThroughput: 10e6 / 8, uploadThroughput: 5e6 / 8 })
  const chunk = { asked: 0, got: 0 }, ids = new Set<string>()
  p.on('Network.requestWillBeSent', e => { if (CHUNK.test(String(e.request?.url ?? ''))) { ids.add(e.requestId); chunk.asked++ } })
  p.on('Network.loadingFinished', e => { if (ids.has(e.requestId)) chunk.got++ })
  for (const [form, phone] of [['desktop 1440', false], ['phone 390', true]] as const) {
    if (phone) {
      await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
      await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
    }
    for (const rate of RATES) for (let n = 1; n <= RUNS; n++) for (const way of WAYS) await one(p, form, phone, rate, way, chunk, n)
  }
  assert('card-open: no uncaught page errors', !p.logs.length, p.logs.slice(0, 3).join(' | '))
} finally {
  await p.close()
}

const median = (xs: number[]) => { const s = xs.filter(x => x >= 0).sort((a, b) => a - b); return s.length ? s[(s.length - 1) >> 1] : '-' }
const table = [`| form | CPU | tap (ms) | rest, then tap (ms) |`, '|---|---|---|---|',
  ...[...new Set(runs.map(r => `${r.form}|${r.rate}`))].map(k => {
    const [form, rate] = k.split('|'), of = (w: Way) => median(runs.filter(r => r.form === form && String(r.rate) === rate && r.way === w).map(r => r.ms))
    return `| ${form} | ${rate}× | ${of('tap')} | ${of('rest')} |`
  })].join('\n')
console.log(`\n${table}`)
if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `\n### card-open: press to card page, cold, median of ${RUNS} (#752)\n\n${table}\n`)
done('card-open: all checks passed')
