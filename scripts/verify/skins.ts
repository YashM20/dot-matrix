/**
 * Display skin list checks (#345): four skins in the order OLED, NIXIE, VFD, CRT, and a page whose saved
 * `dot480:skin` or `?skin=` link names a removed skin (LED, INK, FLIP, LCD, GROUT) opens on OLED with no error.
 * The store is loaded fresh in a fake browser per case, as a visitor's first load reads it. The palette and the
 * About page's URL table list the same four. The stage scheduler (#583) keeps a frame inside its budget, starves no
 * stage and parks a stage out of view. On its own: `pnpm exec tsx scripts/verify/skins.ts`.
 */
import { pickSkin, SKIN_NAMES } from '../../src/engine/display/names'
import { paletteItems } from '../../src/components/palette/api'
import { URL_PARAMS } from '../../src/site/shortcuts'
import { createStageScheduler, type StageJob } from '../../src/components/skins/schedule'
import { checker, type Assert } from '../lib/check'

const REMOVED = ['led', 'eink', 'flipdisc', 'lcd', 'grout']

/** A fresh copy of the skin store in a fake browser with this address query and saved skin; returns the skin it opens on. */
async function firstSkin(search: string, saved: string | null): Promise<string> {
  const g = globalThis as Record<string, unknown>, keep = { window: g.window, localStorage: g.localStorage }
  const store = new Map<string, string>(saved === null ? [] : [['dot480:skin', saved]])
  g.window = { location: { search, href: `https://example.test/${search}` } }
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
  try {
    const fresh = await import(`../../src/components/skins/store.ts?case=${encodeURIComponent(search)}-${saved}-${Math.random()}`) as typeof import('../../src/components/skins/store')
    return fresh.getSkin()
  } finally { for (const [k, v] of Object.entries(keep)) if (v === undefined) delete g[k]; else g[k] = v }
}

export async function skinChecks(assert: Assert) {
  assert('skins: OLED, NIXIE, VFD, CRT in that order', SKIN_NAMES.join() === 'oled,nixie,vfd,crt', SKIN_NAMES.join())
  assert('skins: pickSkin: a link naming a removed or unknown skin is OLED even over a saved skin; a saved removed skin is OLED',
    REMOVED.every(r => pickSkin(r, null) === 'oled' && pickSkin(null, r) === 'oled' && pickSkin(r, r) === 'oled' && pickSkin(r, 'vfd') === 'oled')
      && pickSkin('crt', 'nixie') === 'crt' && pickSkin(null, 'nixie') === 'nixie' && pickSkin('', 'vfd') === 'vfd' && pickSkin(undefined, 42) === 'oled')

  const bad: string[] = []
  for (const r of REMOVED) {
    for (const [search, saved] of [['', r], [`?skin=${r}`, null], [`?skin=${r}`, r], [`?skin=${r}`, 'crt']] as const) {
      try { const got = await firstSkin(search, saved); if (got !== 'oled') bad.push(`${search || '(no query)'} + saved ${saved}: ${got}`) }
      catch (e) { bad.push(`${search || '(no query)'} + saved ${saved}: threw ${(e as Error).message}`) }
    }
  }
  const linked = await firstSkin('?skin=nixie', 'flipdisc')
  assert('skins: a saved dot480:skin or a ?skin= link naming a removed skin opens on OLED, no error; a valid link still wins',
    !bad.length && linked === 'nixie', [...bad, `?skin=nixie + saved flipdisc: ${linked}`].join('; '))

  const palette = paletteItems().filter(i => i.id.startsWith('a:skin-')).map(i => i.id.slice(7))
  const url = URL_PARAMS.find(p => p.keys.startsWith('?skin='))?.keys
  assert('skins: the palette lists the four skins in order; the URL table names nixie, vfd and crt only',
    palette.join() === SKIN_NAMES.join() && url === '?skin=nixie|vfd|crt', `palette ${palette.join()}, url ${url}`)
  stageScheduleChecks(assert)
}

/**
 * The display stages' frame loop (#583) on a fake 60 Hz display: each job "costs" its ms when it renders, `before` ms of
 * other frame work (the clock's cards) runs first, and the next frame starts on the first vsync after the work ends.
 */
const VSYNC = 1000 / 60
function fakeStages() {
  let t = 0, vsync = 0, pending: ((time: number) => void) | null = null
  const sched = createStageScheduler({ raf: cb => { pending = cb; return 1 }, now: () => t })
  const job = (name: string, cost: number, frames = Infinity): StageJob & { name: string; n: number; cost: number } => {
    const j = { name, n: 0, cost, visible: true, render() { t += j.cost; j.n++; return j.n < frames } }
    return j
  }
  /** One display frame: the frame's work in ms and the gap to the next frame (two vsyncs when it ran long). */
  const frame = (before = 0): { ms: number; gap: number } => {
    const start = vsync
    t = Math.max(t, start) + before
    const cb = pending
    pending = null
    cb?.(start)
    vsync = (Math.floor(t / VSYNC + 1e-9) + 1) * VSYNC
    return { ms: t - start, gap: vsync - start }
  }
  const run = (n: number, before = 0) => Array.from({ length: n }, () => frame(before))
  return { sched, job, frame, run, idle: () => pending === null }
}

export function stageScheduleChecks(assert: Assert) {
  // headroom: four CRT stages at 2.5 ms and 2 ms of card draws fit a 60 Hz frame, so every stage renders every frame
  // (no turns: a CRT trail stays as smooth as with one loop per stage)
  {
    const { sched, job, run } = fakeStages()
    const jobs = ['a', 'b', 'c', 'd'].map(n => job(n, 2.5))
    jobs.forEach(j => sched.request(j))
    const frames = run(60, 2)
    assert('skin stages (#583): with headroom every stage renders every frame, no turns',
      jobs.every(j => j.n === 60) && !sched.turns() && frames.every(f => f.gap < VSYNC + 1e-6), jobs.map(j => j.n).join(','))
  }
  // fast stages (0.3 ms): all seventeen render every frame
  {
    const { sched, job, run } = fakeStages()
    const jobs = Array.from({ length: 17 }, (_, i) => job(`s${i}`, .3))
    jobs.forEach(j => sched.request(j))
    run(5, 2)
    assert('skin stages (#583): a fast page renders every stage every frame', jobs.every(j => j.n === 5), jobs.map(j => j.n).join(','))
  }
  // no headroom: four stages at 6 ms (CI's software raster) run frames long, so after two long frames the stages take
  // turns inside half a frame; the page is back at 60 Hz and every stage still renders at least every 4th frame
  {
    const { sched, job, run } = fakeStages()
    const jobs = ['a', 'b', 'c', 'd'].map(n => job(n, 6))
    jobs.forEach(j => sched.request(j))
    const warm = run(4, 1), counts0 = jobs.map(j => j.n), frames = run(40, 1), counts = jobs.map((j, k) => j.n - counts0[k])
    assert('skin stages (#583): when frames run long the stages take turns and the page keeps 60 Hz, none starved',
      sched.turns() && warm.some(f => f.gap > VSYNC * 1.5) && frames.every(f => f.gap < VSYNC + 1e-6) && counts.every(n => n >= 10),
      `gaps ${frames.map(f => Math.round(f.gap)).join(',')}, renders ${counts.join(',')}`)
  }
  // turns end once the stages fit again (30 frames): back to every stage every frame
  {
    const { sched, job, run } = fakeStages()
    const jobs = ['a', 'b', 'c', 'd'].map(n => job(n, 6))
    jobs.forEach(j => sched.request(j))
    run(6, 1)
    const was = sched.turns()
    jobs.forEach(j => { j.cost = 1 })
    run(32, 1)
    const n0 = jobs.map(j => j.n)
    run(10, 1)
    assert('skin stages (#583): turns end once every stage fits again', was && !sched.turns() && jobs.every((j, k) => j.n - n0[k] === 10), `${was} ${sched.turns()}`)
  }
  // one stage slower than a whole frame still renders each frame (a frame always makes progress)
  {
    const { sched, job, run } = fakeStages()
    const big = job('big', 20)
    sched.request(big)
    run(5, 9)
    assert('skin stages (#583): a frame always renders one stage, even past the budget', big.n === 5, `${big.n}`)
  }
  // a stage that settles stops asking; a new frame (feed) asks again
  {
    const { sched, job, frame, idle } = fakeStages()
    const j = job('settle', 1, 2)
    sched.request(j)
    frame(); frame(); frame()
    const settled = j.n === 2 && idle()
    sched.request(j); frame()
    assert('skin stages (#583): a settled stage stops, and a new card frame wakes it', settled && j.n === 3, `n ${j.n}, idle ${settled}`)
  }
  // out of view: the first render still runs (it starts the power-on clock), then the stage parks until it is shown
  {
    const { sched, job, frame } = fakeStages()
    const j = job('below', 1)
    j.visible = false
    sched.request(j)
    frame(); frame(); frame()
    const hidden = j.n
    sched.request(j); frame() // a card frame while out of view: still parked
    const fed = j.n
    j.visible = true; sched.shown(j); frame(); frame()
    assert('skin stages (#583): a stage out of view renders its first frame, then waits until it is back in view',
      hidden === 1 && fed === 1 && j.n === 3 && sched.pending() === 1, `hidden ${hidden}, fed ${fed}, shown ${j.n}`)
  }
  // a cancelled stage (unmount, a new skin) renders no more
  {
    const { sched, job, frame } = fakeStages()
    const j = job('gone', 1)
    sched.request(j); frame(); sched.cancel(j); frame(); frame()
    assert('skin stages (#583): a cancelled stage renders no more', j.n === 1 && sched.pending() === 0, `${j.n}`)
  }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/skins.ts')) {
  const { assert, done } = checker('skins')
  await skinChecks(assert)
  done('skins: all checks passed')
}
