/**
 * Likes in headless Chrome (#169), against `vite preview` of `dist/` with the likes API mocked in the page (no
 * store, no secrets). With the `likes` flag on (its default): the button renders beside the card without moving it,
 * the first like asks "Remember this browser?" (focus on the sheet, no answer pre-selected), Remember checks in and
 * likes (BotID tags the requests), and the button shows each state: counting soon, already liked, limit reached, likes
 * paused, forgotten. With the flag off (seeded through `launch`, then turned on with `setFlags`), or with the API
 * answering 404, there is no button and no BotID. The card page's rail holds the like row's place from its first paint,
 * so the credit line and the toolbar under it stay put when the button arrives (#758), at 1280 and 390 px. Gallery
 * programs get buttons too. TRENDING (#690): once the page is idle it reads `/api/likes/trending` once and tags the card (`?lkmock=trend` answers the timer); with the API down the
 * kept list still shows, and with nothing kept and the API off no card is tagged.
 * BotID's challenge is stubbed the way `botid/client/core` reads it (`window.V_C`, and its script tag caught by path), since its
 * Vercel edge route doesn't exist locally.
 *
 *   npx vite build && npx tsx scripts/likes-browser.ts     → exit 1 on a failure; PNGs in .snapshots/likes/
 */
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { findChrome, launch, serveDist, sleep, type Page } from './lib/cdp'
import { checker } from './lib/check'

if (!findChrome()) { console.log('no Chrome found (set $CHROME)'); process.exit(0) }
const OUT = join(import.meta.dirname, '../.snapshots/likes')
mkdirSync(OUT, { recursive: true })
const uid = (JSON.parse(readFileSync('src/widgets/ids.json', 'utf8')) as Record<string, string>).timer
const { assert, done } = checker('likes browser')

const MOCK = `(() => {
  const q = new URLSearchParams(location.search), st = { mode: q.get('lkmock') || 'ok', liked: {}, counted: {}, calls: [], challenge: 0 }
  window.__lk = st
  // #758: whether the card page's rail held the like row's place in the commit that drew it
  new MutationObserver((_, o) => { const r = document.querySelector('.wp-rail'); if (r) { st.railSlot = !!r.querySelector('.lk-slot'); o.disconnect() } }).observe(document, { childList: true, subtree: true })
  window.V_C = [{ b: 1, v: 'probe', e: '', d: 0 }]
  // BotID's challenge script, caught by its path as BotID appends it (its query changes by version: 1.5.15 added a
  // timestamp, #738): the tag goes in as text/plain, so the browser never fetches it, and reports loaded
  const append = Node.prototype.appendChild
  Node.prototype.appendChild = function (n) {
    if (n instanceof HTMLScriptElement && n.src.includes('/a-4-a/c.js')) { n.type = 'text/plain'; st.challenge++; setTimeout(() => n.onload && n.onload(new Event('load'))) }
    return append.call(this, n)
  }
  const real = window.fetch.bind(window)
  const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
  window.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href)
    if (!url.pathname.startsWith('/api/')) return real(input, init)
    const h = new Headers(init.headers || {}), body = init.body ? JSON.parse(init.body) : null
    st.calls.push({ path: url.pathname, method: init.method || 'GET', human: h.has('x-is-human'), body })
    if (st.mode === 'off') return reply(404, {})
    if (st.mode === 'paused') return reply(503, { error: 'paused' })
    if (url.pathname === '/api/likes/widgets') return reply(200, { w: { ${JSON.stringify(uid)}: 12 } })
    if (url.pathname === '/api/likes/trending') return reply(200, { t: st.mode === 'trend' ? [${JSON.stringify(uid)}] : [] })
    if (url.pathname.startsWith('/api/likes/p/')) return reply(200, { n: 3 })
    if (url.pathname === '/api/like') {
      if (st.mode === 'limit') return reply(429, { error: 'limit' })
      // n: the item's public count after this change, as the server reports it (12, less this browser's like once counted)
      const k = body.item || JSON.stringify(body.program), was = !!st.liked[k] || !!st.counted[k]
      if (body.on) { st.liked[k] = true; return reply(200, st.mode === 'already' || was ? { on: true, soon: true, already: true, n: 12 } : { on: true, soon: true, n: 12 }) }
      const n = 12 - (st.counted[k] ? 1 : 0); delete st.liked[k]; delete st.counted[k]; return reply(200, { on: false, soon: false, n })
    }
    if (url.pathname === '/api/visit' && st.mode === 'visitfail') return reply(503, { error: 'paused' })
    return reply(200, { ok: true })
  }
})()`

const server = await serveDist(4327)
const p: Page = await launch(1280, 900, { flags: { likes: false } })
try {
  await p.cdp('Page.addScriptToEvaluateOnNewDocument', { source: MOCK })
  const go = async (path: string, ready: string, ms = 30000) => { await p.cdp('Page.navigate', { url: server.url.replace(/\/$/, '') + path }); return p.waitFor(ready, ms) }
  const rect = (sel: string) => p.js<number[] | null>(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round) })()`)
  const click = async (sel: string) => {
    const r = await p.js<number[] | null>(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2] })()`)
    if (!r) return false
    await p.mouse('mouseMoved', r[0], r[1], 0); await p.mouse('mousePressed', r[0], r[1]); await p.mouse('mouseReleased', r[0], r[1]); await sleep(250)
    return true
  }
  const note = () => p.js<string>(`document.querySelector('.lk-note')?.textContent ?? ''`)
  const pressed = () => p.js<string | null>(`document.querySelector('.lk-btn')?.getAttribute('aria-pressed') ?? null`)
  const calls = () => p.js<{ path: string; method: string; human: boolean }[]>('window.__lk.calls')
  const shot = (name: string) => p.shot(join(OUT, `${name}.png`)).then(() => console.log(`  .snapshots/likes/${name}.png`))
  const widget = '/widget/timer/', stage = '.wp-stage'

  // flag off: no button, no API call, no BotID
  await go(widget, `!!document.querySelector('${stage} canvas, ${stage} svg')`)
  await sleep(1500)
  const plain = await rect(stage)
  assert('likes-browser: flag off: no like button, no API call and no BotID script', !(await p.js('!!document.querySelector(".lk")')) && (await calls()).length === 0 && !(await p.js('!!window.KPSDK || window.__lk.challenge > 0 || [...document.scripts].some(s => s.src.includes("/a-4-a/c.js"))')))

  // API off (404): the flag alone shows nothing
  await p.setFlags({ likes: true })
  await go(`${widget}?lkmock=off`, `window.__lk.calls.length > 0`)
  await sleep(1200)
  assert('likes-browser: flag on, API answering 404: the button stays hidden and the rail holds no empty place for it', !(await p.js('!!document.querySelector(".lk-btn, .lk-slot")')))

  // #758: the like row's place is in the rail's first paint, so the credit line and the toolbar under it stay put when
  // the button arrives. Before it arrives the place is empty, as it is with the row hidden: the two must line up
  const below = `(() => { const r = document.querySelector('.wp-rail').getBoundingClientRect().top; return [document.querySelector('.wp-rail :is(.concept-credit, .wp-credit)'), document.querySelector('.wp-actions')].map(e => e ? Math.round(e.getBoundingClientRect().top - r) : null) })()`
  const holds = async (label: string) => {
    const came = await go(`${widget}?lkmock=ok`, `!!document.querySelector('.lk-btn')`)
    await sleep(300)
    const first = await p.js<boolean>('window.__lk.railSlot === true'), withRow = await p.js<(number | null)[]>(below)
    const sizes = await p.js<number[]>(`[document.querySelector('.lk-slot'), document.querySelector('.lk-slot > .lk')].map(e => Math.round(e.getBoundingClientRect().height))`)
    await p.js(`document.querySelector('.lk-slot > .lk').style.display = 'none'; 1`)
    const empty = await p.js<(number | null)[]>(below)
    await p.js(`document.querySelector('.lk-slot > .lk').style.display = ''; 1`)
    assert(`likes-browser: ${label}: the rail holds the like row's place from its first paint, the row's height, and the credit line and toolbar sit the same with the button or without (#758)`,
      came && first && withRow.every(v => v !== null) && JSON.stringify(withRow) === JSON.stringify(empty) && sizes[0] === sizes[1], `first ${first}, with ${JSON.stringify(withRow)} / empty ${JSON.stringify(empty)}, slot ${sizes[0]} row ${sizes[1]}`)
    await shot(`like-held-${label}`)
  }
  await holds('1280')
  await p.cdp('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true })
  await holds('390')
  await p.cdp('Emulation.clearDeviceMetricsOverride')

  // on: the button beside the card, the card where it was
  await p.js(`localStorage.removeItem('dot480:likes'); 1`)
  const shown = await go(`${widget}?lkmock=ok`, `!!document.querySelector('.lk-btn')`)
  await sleep(600)
  const withLikes = await rect(stage), text = await p.js<string>(`document.querySelector('.lk-btn').textContent`)
  assert('likes-browser: the like button renders with the count, outside the card, and the card does not move', shown && /12/.test(text) && (await pressed()) === 'false' && JSON.stringify(withLikes) === JSON.stringify(plain)
    && await p.js<boolean>(`!document.querySelector('.wp-stage .lk') && !!document.querySelector('.lk [role="status"][aria-live="polite"]')`), `${text} ${withLikes} vs ${plain}`)
  await shot('like-rest')

  // first like: the remember sheet
  await click('.lk-btn')
  const sheet = await p.waitFor(`!!document.querySelector('.lk-sheet')`, 3000)
  const neutral = await p.js<boolean>(`document.activeElement === document.querySelector('.lk-sheet') && document.querySelectorAll('.lk-choices button').length === 2`)
  assert('likes-browser: the first like opens "Remember this browser?" with two equal buttons and focus on the sheet, none pre-selected', sheet && neutral && (await calls()).every(c => c.path !== '/api/like'))
  await shot('remember-sheet')
  await click('.lk-choices button:first-child')
  await p.waitFor(`document.querySelector('.lk-btn')?.getAttribute('aria-pressed') === 'true'`, 6000)
  const c1 = await calls(), visit = c1.findIndex(c => c.path === '/api/visit'), like = c1.findIndex(c => c.path === '/api/like')
  const live = await p.js<string>(`document.querySelector('.lk [role="status"]').textContent`)
  assert('likes-browser: Remember checks in, then likes; both carry BotID\'s header from its (stubbed) challenge; the count and "counting soon" show at once', visit >= 0 && like > visit && c1[visit].human && c1[like].human && await p.js<number>('window.__lk.challenge') > 0
    && (await note()) === 'Liked. Counting soon.' && /13/.test(await p.js<string>(`document.querySelector('.lk-count').textContent`)) && /13 likes/.test(live) && await p.js<boolean>(`!!document.querySelector('.lk-forget')`), `${await note()} | ${live}`)
  await shot('like-soon')

  // unlike, then "already liked", then a limit
  await click('.lk-btn'); await p.waitFor(`document.querySelector('.lk-btn')?.getAttribute('aria-pressed') === 'false'`, 4000)
  const unliked = await pressed()
  await p.js(`window.__lk.mode = 'already'; 1`)
  await click('.lk-btn'); await p.waitFor(`document.querySelector('.lk-note')?.textContent === 'Already liked.'`, 4000)
  assert('likes-browser: a second click unlikes (aria-pressed false); a like the server already has says "Already liked."', unliked === 'false' && (await note()) === 'Already liked.' && !(await p.js('!!document.querySelector(".lk-sheet")')))
  await shot('like-already')
  await p.js(`window.__lk.mode = 'ok'; 1`); await click('.lk-btn'); await p.waitFor(`document.querySelector('.lk-btn')?.getAttribute('aria-pressed') === 'false'`, 4000)
  await p.js(`window.__lk.mode = 'limit'; 1`); await click('.lk-btn'); await p.waitFor(`document.querySelector('.lk-note')?.textContent.startsWith('Limit')`, 4000)
  assert('likes-browser: over a limit the button says "Limit reached. Try again later." and stays unliked', (await note()) === 'Limit reached. Try again later.' && (await pressed()) === 'false')
  await shot('like-limit')

  // forget this browser
  await p.js(`window.__lk.mode = 'ok'; 1`)
  await click('.lk-forget'); await p.waitFor(`document.querySelector('.lk-note')?.textContent === 'This browser is forgotten.'`, 4000)
  assert('likes-browser: "Forget this browser" calls the API, clears dot480:likes and says so', (await calls()).some(c => c.path === '/api/forget') && await p.js<boolean>(`localStorage.getItem('dot480:likes') === null && !document.querySelector('.lk-forget')`))
  await shot('like-forgotten')
  // the keyboard: Enter opens the sheet again (the choice was forgotten), Escape cancels without a like
  const before = (await calls()).filter(c => c.path === '/api/like').length
  await p.js(`document.querySelector('.lk-btn').focus(); 1`)
  const focused = await p.js<boolean>(`document.activeElement === document.querySelector('.lk-btn')`)
  // a real Enter: a keyDown without its text is a raw key, which never activates a focused button
  const enter = async () => {
    await p.cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' })
    await p.cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 })
  }
  await enter()
  const again = await p.waitFor(`!!document.querySelector('.lk-sheet')`, 3000)
  await p.key('Escape', 'Escape', 27)
  const left = await p.js<boolean>('!!document.querySelector(".lk-sheet")'), likes = (await calls()).filter(c => c.path === '/api/like').length
  assert('likes-browser: from the keyboard, Enter asks again and Escape cancels without a like', again && !left && likes === before, `focused ${focused}, sheet ${again}, still open ${left}, likes ${before} → ${likes}`)
  // #352: Escape hands focus back to the like button, and a like from the keyboard keeps it there while the request
  // runs (aria-disabled, not disabled); the name stays "Like …" and aria-pressed says liked
  const home = await p.js<boolean>(`document.activeElement === document.querySelector('.lk-btn')`)
  await enter(); await p.waitFor(`!!document.querySelector('.lk-sheet')`, 3000)
  await p.js(`document.querySelector('.lk-choices button:last-child').focus(); 1`)
  await enter()
  const kept: boolean[] = []
  for (let i = 0; i < 12; i++) { kept.push(await p.js<boolean>(`document.activeElement === document.querySelector('.lk-btn')`)); if (await pressed() === 'true') break; await sleep(100) }
  const kname = await p.js<string>(`document.querySelector('.lk-btn')?.getAttribute('aria-label') ?? ''`)
  assert('likes-browser: a keyboard like keeps focus on the button throughout; its name stays "Like …" while aria-pressed turns true (#352)',
    home && kept.every(Boolean) && (await pressed()) === 'true' && /^Like /.test(kname), `back ${home}, focus ${kept.join(',')}, name "${kname}"`)

  // A5.3 (docs/STATE-MACHINES.md): Remember, but the check-in fails. Nothing is remembered (no cookie came back), no
  // like is sent, and the next like asks again
  await p.js(`localStorage.removeItem('dot480:likes'); 1`)
  await go(`${widget}?lkmock=visitfail`, `!!document.querySelector('.lk-btn')`)
  await sleep(300)
  await click('.lk-btn'); await p.waitFor(`!!document.querySelector('.lk-sheet')`, 3000)
  await click('.lk-choices button:first-child')
  await p.waitFor(`document.querySelector('.lk-note')?.textContent !== ''`, 6000)
  const failed = await p.js<{ stored: string | null; forget: boolean; pressed: string | null; note: string; likes: number }>(`({ stored: localStorage.getItem('dot480:likes'), forget: !!document.querySelector('.lk-forget'),
    pressed: document.querySelector('.lk-btn')?.getAttribute('aria-pressed') ?? null, note: document.querySelector('.lk-note')?.textContent ?? '', likes: window.__lk.calls.filter(c => c.path === '/api/like').length })`)
  assert('likes-browser: a failed check-in after Remember stores no choice, shows no "Forget this browser", sends no like and says "Likes paused." (A5.3)',
    !/"c"/.test(failed.stored ?? '') && !failed.forget && failed.pressed === 'false' && failed.note === 'Likes paused.' && failed.likes === 0, JSON.stringify(failed))
  await shot('remember-failed')

  // A5.2: liked here earlier and counted since, so the count read (12) already holds this browser's like (liked at 11).
  // An unlike shows the count the server reports after it (11), where it used to keep showing 12
  await p.js(`localStorage.setItem('dot480:likes', JSON.stringify({ c: 'o', mine: { 'w:${uid}': 11 } })); 1`)
  await go(`${widget}?lkmock=ok`, `document.querySelector('.lk-btn')?.getAttribute('aria-pressed') === 'true'`)
  await p.js(`window.__lk.counted['w:${uid}'] = true; 1`)
  const likedCount = await p.js<string>(`document.querySelector('.lk-count')?.textContent ?? ''`)
  await click('.lk-btn'); await p.waitFor(`document.querySelector('.lk-btn')?.getAttribute('aria-pressed') === 'false'`, 4000)
  const unlikedCount = await p.js<string>(`document.querySelector('.lk-count')?.textContent ?? ''`)
  assert('likes-browser: unliking a like that was counted since lowers the count (12 → 11) (A5.2)', likedCount === '12' && unlikedCount === '11', `${likedCount} → ${unlikedCount}`)
  await shot('unlike-counted')

  // paused: the API is down
  await go(`${widget}?lkmock=paused`, `!!document.querySelector('.lk-btn')`)
  await sleep(300)
  // aria-disabled, so it stays focusable; Enter on it does nothing (#352)
  await p.js(`document.querySelector('.lk-btn').focus(); 1`)
  const pausedCalls = (await calls()).filter(c => c.path === '/api/like').length
  await enter(); await sleep(300)
  assert('likes-browser: with the API down the button is aria-disabled, keeps focus, ignores Enter and says "Likes paused."',
    await p.js<boolean>(`(b => b.getAttribute('aria-disabled') === 'true' && !b.disabled && document.activeElement === b && !document.querySelector('.lk-sheet'))(document.querySelector('.lk-btn'))`)
    && (await calls()).filter(c => c.path === '/api/like').length === pausedCalls && (await note()) === 'Likes paused.')
  await shot('like-paused')

  // TRENDING (#690): one idle read, the list kept, the tag on the card page's eyebrow and on the board's card row
  await p.js(`localStorage.removeItem('dot480:trending'); 1`)
  const tagged = await go(`${widget}?lkmock=trend`, `!!document.querySelector('.wp-eyebrow .card-tag[data-tag="trending"]')`)
  const keptList = await p.js<{ t?: string[] } | null>(`JSON.parse(localStorage.getItem('dot480:trending') || 'null')`)
  const reads1 = (await calls()).filter(c => c.path === '/api/likes/trending')
  assert('likes-browser: TRENDING: the page reads /api/likes/trending once, after it is idle, keeps the list and tags the card page (#690)',
    tagged && reads1.length === 1 && reads1[0].method === 'GET' && JSON.stringify(keptList?.t) === '["timer"]' && await p.js<string>(`document.querySelector('.wp-eyebrow .card-tag')?.textContent ?? ''`) === 'TRENDING', JSON.stringify({ tagged, reads: reads1.length, keptList }))
  await shot('trending-widget')
  const row = `.dot-card-row:has(a.dot-card-row-open[href="/widget/timer/"]) .card-tag[data-tag="trending"]`
  const onBoard = await go(`/henry/?lkmock=paused`, `!!document.querySelector(${JSON.stringify(row)})`)
  await sleep(3000)
  const rows = await p.js<number>(`document.querySelectorAll('.dot-card-row .card-tag[data-tag="trending"]').length`)
  const label = await p.js<string>(`document.querySelector('.dot-card-row:has(a.dot-card-row-open[href="/widget/timer/"]) .dot-card-row-open')?.getAttribute('aria-label') ?? ''`)
  assert('likes-browser: TRENDING: with the API down the kept list still tags the card row on its board, one row, and OPEN says it', onBoard && rows === 1 && /, trending$/.test(label) && await p.js<boolean>(`!!localStorage.getItem('dot480:trending')`), `${rows} rows, "${label}"`)
  await shot('trending-board')
  await p.js(`localStorage.removeItem('dot480:trending'); 1`)
  await go(`/henry/?lkmock=off`, `!!document.querySelector('.dot-card-row')`)
  await p.waitFor(`window.__lk.calls.some(c => c.path === '/api/likes/trending')`, 15000)
  await sleep(500)
  assert('likes-browser: TRENDING: with nothing kept and the API off, no card is tagged', !(await p.js<boolean>(`!!document.querySelector('.card-tag[data-tag="trending"]')`)))

  // gallery programs in MAKE · CODE
  const gallery = await go(`/?make=code&lkmock=ok`, `document.querySelectorAll('.lk-gallery .lk-btn').length >= 8`, 40000)
  await p.js(`document.querySelector('.lk-gallery').scrollIntoView({ block: 'center' }); 1`); await sleep(500)
  const reads = (await calls()).filter(c => c.path.startsWith('/api/likes/p/'))
  assert('likes-browser: gallery programs get like buttons (the 8 seeds), each read by its 64-hex key', gallery && reads.length >= 8 && reads.every(c => /^\/api\/likes\/p\/[0-9a-f]{64}$/.test(c.path)) && /3/.test(await p.js<string>(`document.querySelector('.lk-gallery .lk-btn').textContent`)))
  await shot('gallery-likes')

  const errors = p.logs.filter(l => !/Failed to load resource/.test(l))
  assert('likes-browser: no uncaught errors or console errors', !errors.length, errors.slice(0, 3).join(' | '))
} finally {
  await p.close(); server.stop()
}
done('all likes browser checks passed')
