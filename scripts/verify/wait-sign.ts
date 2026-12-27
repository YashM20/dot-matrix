/**
 * The loading sign's checks (#919, src/components/waitSign.ts) for `pnpm verify`, on a fake page in Node (a fake
 * IntersectionObserver and elements with attributes): a card that waits on screen gets `data-wait` with the full
 * delay still to go (the CSS default); its first dots set `data-drawn` and take `data-wait` away; a card that drew before it came on
 * screen never gets `data-wait`; a frame with no dots changes nothing; a slot's ghost hands its wait on to the card
 * that replaces it, and a slot that left the screen starts over. A card whose observer callback is held back (a card page
 * warming up ahead of other work) still gets `data-wait` from a look two frames on, and a later sighting keeps its clock;
 * a ghost never reads layout. The CSS keeps the same delay as the module, its
 * sign exists only while a card waits (no box or layer on any other card), and it animates opacity alone. On its own: `pnpm exec tsx scripts/verify/wait-sign.ts`.
 * The browser side (the sign shows on a late card, never on a quick one) is scripts/site/first-dots.ts --sign.
 */
import { readFileSync } from 'node:fs'
import { checker, type Assert } from '../lib/check'

interface FakeEl { attrs: Map<string, string>; props: Map<string, string>; parent: FakeEl | null; top: number | null }
/** `top`: where it sits in an 800 px tall window (null: not laid out); every box is 200 px tall. */
const el = (parent: FakeEl | null = null, attrs: Record<string, string> = {}, top: number | null = null): FakeEl => ({ attrs: new Map(Object.entries(attrs)), props: new Map(), parent, top })
const doms = new WeakMap<FakeEl, Element>()
let reads = 0
/** The element for `e`, the same object every time (as the DOM's own `closest` gives). */
function domOf(e: FakeEl): Element {
  const known = doms.get(e)
  if (known) return known
  const d = {
    hasAttribute: (n: string) => e.attrs.has(n),
    setAttribute: (n: string, v: string) => { e.attrs.set(n, v) },
    removeAttribute: (n: string) => { e.attrs.delete(n) },
    closest: (sel: string) => { const n = /^\[([\w-]+)\]$/.exec(sel)![1]; for (let x: FakeEl | null = e; x; x = x.parent) if (x.attrs.has(n)) return domOf(x); return null },
    isConnected: true,
    getBoundingClientRect: () => (reads++, e.top === null ? { top: 0, bottom: 0, left: 0, right: 0, height: 0 } : { top: e.top, bottom: e.top + 200, left: 0, right: 300, height: 200 }),
    style: { setProperty: (k: string, v: string) => { e.props.set(k, v) }, removeProperty: (k: string) => { e.props.delete(k) } },
    __fake: e,
  } as unknown as Element
  doms.set(e, d)
  return d
}
const fakeOf = (x: Element) => (x as unknown as { __fake: FakeEl }).__fake

export async function waitSignChecks(assert: Assert) {
  let now = 0
  const watched = new Set<FakeEl>()
  let callback: ((es: IntersectionObserverEntry[]) => void) | null = null
  const g = globalThis as Record<string, unknown>
  const saved = { io: g.IntersectionObserver, perf: g.performance, raf: g.requestAnimationFrame, h: g.innerHeight, w: g.innerWidth }
  let frames: FrameRequestCallback[] = []
  const frame = () => { const fs = frames; frames = []; for (const f of fs) f(now) }
  /** The two frames the module waits before it looks. */
  const frames2 = () => { frame(); frame() }
  Object.assign(g, { requestAnimationFrame: (f: FrameRequestCallback) => frames.push(f), innerHeight: 800, innerWidth: 1280 })
  g.IntersectionObserver = class { constructor(cb: typeof callback) { callback = cb } observe(x: Element) { watched.add(fakeOf(x)) } unobserve(x: Element) { watched.delete(fakeOf(x)) } }
  Object.defineProperty(globalThis, 'performance', { value: { now: () => now }, configurable: true })
  try {
    const { watchWait, watchGhost, markDrawn, SIGN_MS } = await import('../../src/components/waitSign')
    const enter = (e: FakeEl, on = true) => callback?.([{ target: domOf(e), isIntersecting: on, time: now } as unknown as IntersectionObserverEntry])
    /** The delay the CSS will use: the custom property if set, else its default, SIGN_MS. */
    const waitIn = (e: FakeEl) => (e.props.has('--wait-in') ? parseInt(e.props.get('--wait-in')!) : SIGN_MS)

    // a late card: on screen, waiting, then its first dots
    const late = el(null, { 'data-sign': '' }), canvas = el(late)
    watchWait(domOf(late) as HTMLElement)
    assert('a card is watched from mount', watched.has(late))
    now = 1000; enter(late)
    assert('a card on screen gets data-wait', late.attrs.has('data-wait'))
    assert('with the whole delay still to go, the CSS default (no custom property to restyle the card)', !late.props.has('--wait-in'))
    markDrawn(domOf(canvas))
    assert('its first dots set data-drawn and take data-wait away', late.attrs.has('data-drawn') && !late.attrs.has('data-wait'))
    assert('and it is no longer watched', !watched.has(late))
    enter(late)
    assert('a later sighting brings no sign back', !late.attrs.has('data-wait'))

    // a quick card: drawn before it ever came on screen
    const quick = el(null, { 'data-sign': '' }), qc = el(quick)
    watchWait(domOf(quick) as HTMLElement)
    markDrawn(domOf(qc))
    enter(quick)
    assert('a card drawn before it came on screen never gets data-wait', !quick.attrs.has('data-wait') && quick.attrs.has('data-drawn'))
    assert('a drawn card is not watched again on a remount', watchWait(domOf(quick) as HTMLElement) === undefined)

    // a surface outside any card (an essay figure) is fine
    markDrawn(domOf(el(null)))
    assert('a surface outside a card draws with no sign to take away', true)

    // ALL's slot: a ghost waits 500 ms on screen, then the card mounts in its place
    const slot = el(null, { 'data-slot': 'a' }), ghost = el(slot, { 'data-sign': '' })
    const stopGhost = watchWait(domOf(ghost) as HTMLElement)
    now = 2000; enter(ghost)
    assert('a ghost on screen gets data-wait too', ghost.attrs.has('data-wait') && waitIn(ghost) === SIGN_MS)
    now = 2500; stopGhost?.()
    const body = el(slot, { 'data-sign': '' })
    watchWait(domOf(body) as HTMLElement)
    now = 2510; enter(body)
    assert('the card that replaces it takes the wait over', waitIn(body) === SIGN_MS - 510, `--wait-in ${body.props.get('--wait-in')}`)
    enter(body, false)
    assert('a card that leaves the screen loses data-wait', !body.attrs.has('data-wait'))
    now = 9000; enter(body)
    assert('and starts the whole wait again when it comes back', waitIn(body) === SIGN_MS)

    // a stale handover: the ghost went long ago
    const slot2 = el(null, { 'data-slot': 'b' }), g2 = el(slot2, { 'data-sign': '' })
    const stop2 = watchWait(domOf(g2) as HTMLElement)
    now = 10000; enter(g2); stop2?.()
    const b2 = el(slot2, { 'data-sign': '' })
    watchWait(domOf(b2) as HTMLElement)
    now = 15000; enter(b2)
    assert('a ghost gone seconds ago hands nothing on', waitIn(b2) === SIGN_MS)
    frames2()

    // a card page warming up ahead of other work: the observer's callback comes only as the card draws
    const starved = el(null, { 'data-sign': '' }, 100), below = el(null, { 'data-sign': '' }, 900), unlaid = el(null, { 'data-sign': '' })
    for (const x of [starved, below, unlaid]) watchWait(domOf(x) as HTMLElement)
    now = 20000; frames2()
    assert('a card on screen at mount, the observer still silent two frames on, waits from the first of them', starved.attrs.has('data-wait') && waitIn(starved) === SIGN_MS)
    assert('a card below the window does not', !below.attrs.has('data-wait'))
    assert('nor one with no box yet', !unlaid.attrs.has('data-wait'))
    now = 20250; enter(starved)
    assert('the late sighting keeps its clock (no delay restarted, no restyle)', !starved.props.has('--wait-in'))
    now = 20300; enter(below)
    assert('the observer still starts a card that scrolls in later', below.attrs.has('data-wait'))

    // a ghost leaves it to the observer: no layout reads in ALL's skipped slots
    const ghost3 = el(el(null, { 'data-slot': 'c' }), { 'data-sign': '' }, 100)
    watchGhost(domOf(ghost3) as HTMLElement)
    reads = 0; frames2()
    assert('and reads no layout', reads === 0)
    assert('a ghost on screen waits for the observer', !ghost3.attrs.has('data-wait'))
    enter(ghost3)
    assert('and gets data-wait from it', ghost3.attrs.has('data-wait'))

    // a board: the observer reports its cards within the two frames, so the look reads no layout and marks nothing
    const told = el(null, { 'data-sign': '' }, 100)
    watchWait(domOf(told) as HTMLElement)
    now = 21000; frame(); enter(told); markDrawn(domOf(el(told)))
    reads = 0; frame()
    assert('a card the observer already reported is not looked at', reads === 0 && !told.attrs.has('data-wait'))
    // one mounted between the two frames waits for a look of its own
    const a1 = el(null, { 'data-sign': '' }, 100), a2 = el(null, { 'data-sign': '' }, 300)
    watchWait(domOf(a1) as HTMLElement); now = 22000; frame(); now = 22010; watchWait(domOf(a2) as HTMLElement); now = 22020; frame()
    assert('a card mounted between the two frames is not looked at early', a1.attrs.has('data-wait') && !a2.attrs.has('data-wait'))
    now = 22100; frames2()
    assert('it gets its own look two frames on', a2.attrs.has('data-wait'))
  } finally {
    Object.assign(g, { IntersectionObserver: saved.io, requestAnimationFrame: saved.raf, innerHeight: saved.h, innerWidth: saved.w })
    Object.defineProperty(globalThis, 'performance', { value: saved.perf, configurable: true })
  }

  // a frame with no dots keeps the sign: every markDrawn call in the draw paths is guarded by a dot count
  const draw = readFileSync('src/components/canvasDraw.ts', 'utf8'), canvas = readFileSync('src/components/DotCanvas.tsx', 'utf8')
  const calls = [...draw.matchAll(/^.*markDrawn\(.*$/gm)].map(m => m[0].trim())
  assert('every canvas draw path marks its first dots', calls.length === 3, calls.join(' / '))
  assert('only a frame with dots takes the sign away', calls.every(c => /^if \((frame\.length \|\| passes\.length|buf\.n|dotsCount)\) markDrawn/.test(c)), calls.join(' / '))
  assert('an SVG frame with dots takes it away too', /if \(visible\) markDrawn\(svgRef\.current\)/.test(canvas))

  // the CSS: the same delay, keyed on the module's attributes, opacity only
  const css = readFileSync('src/components/waitSign.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, ''), { SIGN_MS } = await import('../../src/components/waitSign')
  const delays = [...css.matchAll(/var\(--wait-in, (\d+)ms\)/g)].map(m => +m[1])
  assert('the CSS delay matches SIGN_MS', delays.length >= 1 && delays.every(d => d === SIGN_MS), `${delays.join(', ')} vs ${SIGN_MS}`)
  const animated = [...css.matchAll(/@keyframes [\w-]+ \{([^@]*?)\n\}/g)].map(m => m[1])
  assert('the sign animates opacity alone', animated.length >= 1 && animated.every(k => [...k.matchAll(/\{\s*([\w-]+):/g)].every(p => p[1] === 'opacity')) && !/transition/.test(css))
  // one animation, no mask on a card's sign: several can wait at once, and each stays one composited opacity layer
  const cardRule = /\[data-sign\]\[data-wait\]:not\(\[data-drawn\]\)::before,[^{]*\{([^}]*)\}/.exec(css)?.[1] ?? ''
  assert('a card\'s sign is one animation with no mask', !/,/.test((/animation: ([^;]+)/.exec(cardRule)?.[1] ?? ',').replace(/\([^)]*\)/g, '')) && !/mask/.test(cardRule), cardRule.replace(/\s+/g, ' ').trim())
  // every rule on a card's [data-sign] box keys on a waiting, undrawn card: the sign costs the other cards nothing
  const signRules = [...css.matchAll(/^([^{}@]*\[data-sign\][^{}]*)\{/gm)].flatMap(m => m[1].split(',').map(x => x.trim()).filter(x => x.includes('[data-sign]')))
  assert('the sign exists only on a card that waits', signRules.length >= 2 && signRules.every(r => r.includes('[data-wait]:not([data-drawn])')), signRules.join(' | '))
  assert('never the accent', !/--red/.test(css))
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('wait-sign.ts')) {
  const { assert, done } = checker('wait-sign')
  await waitSignChecks(assert)
  done('wait-sign checks passed')
}
