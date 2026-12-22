/**
 * A card page's first frame from its HTML (#794, the `builtframe` flag, off by default; src/site/builtFrame.ts,
 * scripts/site/built-frame.ts):
 * - the flag is registered and off by default, and the build writes no frame with it off;
 * - the format carries every dot bit for bit;
 * - for the card pages measured for #794 (two light, two heavy) and two more, the frame the page draws (decoded from the
 *   built element, with the palette, shape and pitch the page sets) is the frame a fresh page samples at its first live
 *   time, t = 0: a fresh Node process samples each card once, on a third wall clock, and the two must match bit for bit;
 * - a card whose first frame is not the same every time gets none: one that reads the wall clock, one that rolls
 *   dice, one whose first call moves its own state (made-up cards), and SQUARES' LCD, a clock;
 * - the page draws the frame only for its card and the key it was sampled for, and only once;
 * - the card page still draws its card at the density the build samples for (WidgetPage.tsx, DotWidget.tsx).
 *
 * On its own: `node_modules/.bin/tsx scripts/verify/built-frame.ts`.
 */
import { execFile } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { DotBuffer } from '../../src/engine/buffer/dotBuffer'
import { checker, type Assert } from '../lib/check'

/** Card pages measured for #794 (light-torch, lv-title light; fr-flame, fr-popcorn heavy) and two more boards' cards. */
const CARDS = ['light-torch', 'lv-title', 'fr-flame', 'fr-popcorn', 'kt-flap', 'chart-sankey']

const hashBuf = (b: DotBuffer) => {
  const h = createHash('sha1'), n = b.n
  h.update(`${n}|${b.palette.join(',')}|${b.shape}|${b.roundness}|${b.pitch}|`)
  for (const a of [b.x, b.y, b.r, b.opacity]) h.update(new Uint8Array(a.buffer, a.byteOffset, 4 * n))
  h.update(new Uint8Array(b.tone.buffer, b.tone.byteOffset, n))
  return h.digest('hex').slice(0, 16)
}

/** The boards behind `ids`, loaded into the registry (only those). */
async function presets(ids: readonly string[]) {
  const { catalog } = await import('../../src/widgets/catalog')
  const { loadBoard } = await import('../../src/widgets/manifest')
  const { registeredPreset } = await import('../../src/widgets/registry')
  for (const b of new Set(catalog.filter(([id]) => ids.includes(id)).map(([, , board]) => board))) await loadBoard(b)
  return ids.map(id => registeredPreset(id)!)
}

/** A fresh page's first live frame of each card: sampled once, at t = 0, on a third wall clock. */
async function livePass(): Promise<Record<string, string>> {
  const { freezeWallClock } = await import('../lib/freeze')
  freezeWallClock(2026, 2, 10, 14, 5, 12)
  const { withChrome } = await import('../../src/widgets/chrome')
  const { sampleLayersInto } = await import('../../src/engine/sampler/gridSampler')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const { cardPageLook } = await import('../site/built-frame')
  const out: Record<string, string> = {}
  for (const p of await presets(CARDS)) {
    const { grid, style } = cardPageLook(p)
    out[p.id] = hashBuf(sampleLayersInto(withChrome(p)({ t: 0, frame: 0, data: { ...(p.defaults ?? {}) }, grid }), grid, style, dot480))
  }
  return out
}

const child = () => new Promise<Record<string, string>>((done, fail) => {
  execFile(process.execPath, [...process.execArgv, resolve('scripts/verify/built-frame.ts'), '--live'], { encoding: 'utf8', maxBuffer: 1 << 24 }, (error, stdout) => {
    if (error) { fail(error); return }
    try { done(JSON.parse(stdout.trim().split('\n').pop()!) as Record<string, string>) } catch (e) { fail(e) }
  })
})

/** A stand-in `document` holding one built element, as the page's HTML would; `taken` says whether it was removed. */
function fakePage(html: string) {
  const m = /^<script type="application\/octet-stream" id="([^"]+)" data-card="([^"]*)" data-n="(\d+)" data-key="([^"]*)">([^<]*)<\/script>$/.exec(html)
  if (!m) return null
  const unattr = (s: string) => s.replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
  const page = { taken: false }
  const el = { dataset: { card: unattr(m[2]), n: m[3], key: unattr(m[4]) }, textContent: m[5], remove: () => { page.taken = true } }
  ;(globalThis as { document?: unknown }).document = { getElementById: (id: string) => (id === m[1] && !page.taken ? el : null) }
  return page
}

export async function builtFrameChecks(assert: Assert) {
  const live = child()
  const { FLAGS, flag, setFlag } = await import('../../src/site/flags')
  const { builtFrame, builtFrameHead, cardPageLook, PAGE_DENSITY } = await import('../site/built-frame')
  const { decodeFrame, encodeFrame, frameKey, takeBuiltFrame } = await import('../../src/site/builtFrame')
  const { createDotBuffer } = await import('../../src/engine/buffer/dotBuffer')
  const { framePalette } = await import('../../src/engine/sampler/composite')
  const { withChrome } = await import('../../src/widgets/chrome')
  const { dot480 } = await import('../../src/engine/theme/tokens')
  const cards = await presets([...CARDS, 'sq-gameboy'])

  const def = FLAGS.find(f => f.id === 'builtframe')
  assert('built-frame: the flag is registered and off by default, and the build writes no frame with it off', def?.default === false && !flag('builtframe') && builtFrameHead(cards[0]) === null)

  // the format: odd floats, every tone
  const n = 1031, b = createDotBuffer(n)
  for (let i = 0; i < n; i++) { b.x[i] = i * 1.37 + 1e-7 * i; b.y[i] = -i / 7; b.r[i] = Math.fround(Math.sqrt(i)); b.opacity[i] = i % 11 / 10; b.tone[i] = i & 255 }
  b.n = n; b.palette = []
  const back = decodeFrame(encodeFrame(b), n)
  const exact = !!back && back.n === n && Array.from({ length: n }).every((_, i) => Object.is(back.x[i], b.x[i]) && Object.is(back.y[i], b.y[i]) && Object.is(back.r[i], b.r[i]) && Object.is(back.opacity[i], b.opacity[i]) && back.tone[i] === b.tone[i])
  assert('built-frame: the format carries every dot bit for bit, and a frame of the wrong length reads as none', exact && decodeFrame(encodeFrame(b), n + 1) === null)

  setFlag('builtframe', true)
  try {
    // the frame the page draws, from its HTML, against a fresh page's own first sample
    const drawn: Record<string, string> = {}, missing: string[] = []
    for (const p of cards.filter(c => c.id !== 'sq-gameboy')) {
      const html = builtFrameHead(p), page = html ? fakePage(html) : null
      const data = { ...(p.defaults ?? {}) }, { grid, style } = cardPageLook(p), pitch = grid.pitch!
      const buf = page ? takeBuiltFrame(p.id, frameKey(grid, pitch, style, data)) : null
      if (!buf) { missing.push(`${p.id}: ${typeof builtFrame(p) === 'string' ? builtFrame(p) : 'not drawn'}`); continue }
      // what the page sets, as useLiveFrames does, from the layers it builds for that frame
      buf.palette = framePalette(dot480, withChrome(p)({ t: 0, frame: 0, data, grid })).palette; buf.shape = style.shape; buf.roundness = style.cornerRoundness; buf.pitch = pitch
      drawn[p.id] = hashBuf(buf)
    }
    assert(`built-frame: the ${CARDS.length} cards' pages carry their first frame`, !missing.length, missing.join('; '))
    const fresh = await live
    const differ = CARDS.filter(id => drawn[id] && drawn[id] !== fresh[id])
    assert("built-frame: the frame a page draws is a fresh page's own first live frame (t = 0), bit for bit", !differ.length && Object.keys(fresh).length === CARDS.length, differ.join(', '))

    // cards whose first frame is not the same every time get none
    const base = cards[0]
    let calls = 0
    const made = (id: string, value: () => number) => ({ ...base, id, narrow: undefined, chrome: undefined, layers: () => [{ field: () => value(), tone: 'idle' as const }] })
    const reasons = {
      clock: builtFrame(made('made-clock', () => (new Date().getMonth() > 3 ? 1 : .5))),
      dice: builtFrame(made('made-dice', () => Math.random())),
      state: builtFrame({ ...made('made-state', () => .7), layers: () => { calls++; return [{ field: () => (calls % 2 ? .4 : .9), tone: 'idle' as const }] } }),
      lcd: builtFrame(cards.find(c => c.id === 'sq-gameboy')!),
      steady: builtFrame(made('made-steady', () => .8)),
    }
    const wrong = Object.entries(reasons).filter(([k, r]) => (k === 'steady') === (typeof r === 'string')).map(([k, r]) => `${k}: ${typeof r === 'string' ? r : 'got one'}`)
    assert('built-frame: a card that reads the clock, rolls dice or moves its state on its first call gets no frame, a steady one does', !wrong.length, wrong.join('; '))

    // drawn only for its card and key, once
    const p = cards[0], data = { ...(p.defaults ?? {}) }, { grid, style } = cardPageLook(p), pitch = grid.pitch!, key = frameKey(grid, pitch, style, data)
    const html = builtFrameHead(p)!
    const otherCard = fakePage(html) && takeBuiltFrame('fr-flame', key)
    const otherData = fakePage(html) && takeBuiltFrame(p.id, frameKey(grid, pitch, style, { ...data, extra: 1 }))
    const otherGrid = fakePage(html) && takeBuiltFrame(p.id, frameKey(p.grid, p.grid.pitch!, p.style, data))
    const page = fakePage(html), first = takeBuiltFrame(p.id, key), second = takeBuiltFrame(p.id, key)
    assert('built-frame: a page draws the frame only for its card, data and look, and only once', otherCard === null && otherData === null && otherGrid === null && !!first && second === null && !!page?.taken)

    // the look the build samples for is the card page's: WidgetPage passes `density` at PAGE_DENSITY card pitches, and
    // DotWidget scales the dot sizes by density over pitch
    const page2 = readFileSync('src/components/widget/WidgetPage.tsx', 'utf8'), widget = readFileSync('src/components/DotWidget.tsx', 'utf8')
    const same = page2.includes(`const pitch = (preset.grid.pitch ?? dot480.gridPx) * ${PAGE_DENSITY}`) && page2.includes('density={pitch}')
      && /pitch = o\.density \?\? native, k = pitch \/ native/.test(widget) && widget.includes('sizeMin: preset.style.sizeMin * k, sizeMax: preset.style.sizeMax * k')
    assert('built-frame: the card page draws its card at the density the build samples for', same)
  } finally {
    setFlag('builtframe', null)
    delete (globalThis as { document?: unknown }).document
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv.includes('--live')) console.log(JSON.stringify(await livePass()))
  else {
    const { assert, done } = checker('built-frame')
    await builtFrameChecks(assert)
    done('built frame checks pass')
  }
}
