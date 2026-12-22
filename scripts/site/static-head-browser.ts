/**
 * The static heads land where the page puts the same words (#780, scripts/site/board-head-html.ts). For `/`, two
 * category pages, ABOUT, the one-card boards and a full board, on phones 320, 360, 390 and 600 px wide: the page with
 * its scripts blocked (the copy alone), then the page as a visitor gets it. Each copied part must hold the same words in
 * the same box, to 1 px, or be hidden on both, so the hand-over moves nothing; the copy must be gone after it. 390 px runs
 * again with the intro line closed. At 390 px each page's title must also have a board page's computed type, colour and
 * gaps (#788). The copy's dot name is the page's own pixels, so the hand-over shows no change (#794: the box was empty). scripts/verify/front-heads.ts checks the words and rules without a browser.
 *
 * Needs a build: `npx vite build`, then `npx tsx scripts/site/static-head-browser.ts` (it serves dist/).
 */
import { mkdirSync } from 'node:fs'
import { HEAD as H } from './board-head-html'
import { launch, serveDist, sleep } from '../lib/cdp'
import { checker } from '../lib/check'

const { assert, done } = checker('static head')
/** Each part of the copy and the page's own element for it. */
const PARTS: readonly (readonly [copy: string, page: string])[] = [
  [`.${H}-name`, '.board-title .dot-name'], [`.${H}-sub`, '.board-title-sub'], [`.${H}-blurb`, '.board-blurb'],
  [`.${H}-link`, '.category-head a'], [`.${H}-line`, '.category-blurb'],
  [`.${H}-jump span:last-child`, '.about-jump a:last-child'], [`.${H}-lede`, '.about-lede'], [`.${H}-intro-text`, '.board-intro p'],
]
const PATHS = ['', 'play/', 'ui-kit/', 'about/', 'tree/', 'optics/', 'mosaic/']
const SIZES: readonly (readonly [width: number, intro: boolean])[] = [[320, true], [360, true], [390, true], [390, false], [600, true]]

interface Box { x: number; y: number; w: number; h: number; text: string }
/** Every part's box: the first match, null when the page has none or hides it. */
const boxes = (sels: readonly string[]) => `(() => ${JSON.stringify(sels)}.map(s => {
  const e = document.querySelector(s), r = e && e.getClientRects().length ? e.getBoundingClientRect() : null
  return r && { x: r.x, y: r.y + scrollY, w: r.width, h: r.height, text: e.textContent.trim() }
}))()`
/** A title's look: its own and its subtitle's computed type, colour and spacing (the subtitle's when there is one). */
const LOOK = `(() => ['.board-title', '.board-title-sub'].map(s => { const e = document.querySelector(s), c = e && getComputedStyle(e)
  return c && ['display', 'alignItems', 'gap', 'fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'color', 'paddingBottom'].map(k => k + ' ' + c[k]).join(', ') }))()`
const FONTS = `document.fonts.ready.then(() => document.fonts.status === 'loaded')`
/** The copy's name: how many of its wraps show (one, at any width a phone gives). */
const WRAPS = `[...document.querySelectorAll('.${H}-name > svg')].filter(s => getComputedStyle(s).display !== 'none').length`

/** The copy alone, then the page, at 390 px, for the PR (CI keeps them in the shard's `probe-captures`). */
const SHOTS = '.snapshots/static-head'
mkdirSync(SHOTS, { recursive: true })

const { url: base, stop } = await serveDist(4347)
try {
  for (const [width, intro] of SIZES) {
    const p = await launch(width, 844, { flags: { make: false, lab: false }, testHooks: false })
    const looks = new Map<string, (string | null)[]>()
    try {
      await p.cdp('Emulation.setDeviceMetricsOverride', { width, height: 844, deviceScaleFactor: 1, mobile: true })
      await p.cdp('Emulation.setTouchEmulationEnabled', { enabled: true })
      await p.cdp('Network.enable')
      await p.cdp('Page.navigate', { url: `${base}robots.txt` }); await sleep(300)
      if (!intro) await p.js(`(localStorage.setItem('dot480:intro', 'off'), 1)`)
      for (const path of PATHS) {
        const at = `/${path} at ${width} px${intro ? '' : ', intro closed'}`
        await p.cdp('Network.setBlockedURLs', { urls: ['*/assets/*.js'] })
        await p.cdp('Page.navigate', { url: base + path })
        const up = await p.waitFor(`location.pathname === '/${path}' && !!document.querySelector('.${H}') && ${FONTS}`)
        const copy = await p.js<(Box | null)[]>(boxes(PARTS.map(x => x[0])))
        // the name's pixels as the copy paints them, to hold against the page's own at the same place (#794)
        const box = copy[0], wraps = await p.js<number>(WRAPS)
        const clip = box && { x: Math.floor(box.x), y: Math.floor(box.y), width: Math.ceil(box.w) + 1, height: Math.ceil(box.h) + 1, scale: 1 }
        const pixels = async () => clip ? (await p.cdp('Page.captureScreenshot', { format: 'png', clip, captureBeyondViewport: true })).result.data as string : ''
        const copyName = await pixels()
        const shot = width === 390 && intro ? (what: string) => p.shot(`${SHOTS}/${path.replace('/', '') || 'home'}-${what}.png`) : undefined
        await shot?.('copy')
        await p.cdp('Network.setBlockedURLs', { urls: [] })
        await p.cdp('Page.navigate', { url: `${base}robots.txt` }); await sleep(200)
        await p.cdp('Page.navigate', { url: base + path })
        const drawn = await p.waitFor(`location.pathname === '/${path}' && !document.querySelector('.${H}') && !!document.querySelector('.board-blurb:not(:empty), .about-lede') && ${FONTS}`, 20000)
        await sleep(300)
        const page = await p.js<(Box | null)[]>(boxes(PARTS.map(x => x[1])))
        const pageName = await pixels()
        await shot?.('page')
        if (shot) looks.set(path, await p.js<(string | null)[]>(LOOK))
        const off = PARTS.flatMap(([sel], i) => {
          const a = copy[i], b = page[i], s = (x: Box | null) => (x ? [x.x, x.y, x.w, x.h].map(n => n.toFixed(1)).join(' ') : 'hidden')
          // a full board's intro sits under its grid, far below the fold: the copy leaves it out
          if (!a && sel === `.${H}-intro-text`) return []
          if (!a || !b) return a || b ? [`${sel} copy ${s(a)}, page ${s(b)}`] : []
          const same = Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y), Math.abs(a.w - b.w), Math.abs(a.h - b.h)) <= 1
          return same && (a.text === b.text || sel === `.${H}-name`) ? [] : [`${sel} copy ${s(a)}, page ${s(b)}${a.text === b.text ? '' : ' (other words)'}`]
        })
        const n = copy.filter(Boolean).length
        assert(`${at}: the copy's parts and the page's share their words and boxes`, up && drawn && !off.length && (n > 1 || width < 360), !up ? 'no copy' : !drawn ? 'the page never took over' : off.join('; ') || `${n} parts`)
        if (box) assert(`${at}: the copy paints the page's dot name, the same pixels in the same place`, wraps === 1 && !!copyName && copyName === pageName, `${wraps} wraps shown${copyName === pageName ? '' : ', the pixels differ'}`)
      }
      if (looks.size) {
        const board = looks.get('mosaic/')!
        const odd = [...looks].filter(([, l]) => !l[0] || l.some((x, i) => x && x !== board[i])).map(([path, l]) => `/${path} ${l.find((x, i) => x !== board[i])}`)
        assert('every page\'s title and subtitle have a board page\'s type, colour and spacing', !!board[0] && !!board[1] && !odd.length, odd.join('; ') || `${looks.size} pages`)
      }
    } finally { await p.close() }
  }
} finally { stop() }
done('static heads land on the page')
