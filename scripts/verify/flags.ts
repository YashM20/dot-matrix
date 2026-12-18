/**
 * Release flag checks for `pnpm verify` (#144, #145): every flag in `src/site/flags.ts` is documented (docs/DEPLOY.md
 * names its `VITE_FLAG_<ID>`), the URL never sets a flag (a fresh load of the module in a fake browser whose address
 * has `?flags=`, `?worker=0` and `?clack=1` reads only localStorage), and with the `xray` flag off the palette, the
 * shell and the shortcuts table have no X-ray in them. The `clack` flag and its sound are gone for good: no flag, no
 * `src/media/clack.ts`, no "clack" in src/ (code or card text), and a saved `"clack": true` is ignored and dropped.
 * The dock, the card's ⓘ and the keys are UI: the browser half
 * is the `flagsoff` section of scripts/c10-browser.ts. On its own: `npx tsx scripts/verify/flags.ts`.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { FLAGS, flag, setFlag } from '../../src/site/flags'
import { SHORTCUTS, URL_PARAMS } from '../../src/site/shortcuts'
import { shellHelp, shellKnows } from '../../src/components/palette/shellHelp'
import { paletteItems } from '../../src/components/palette/api'
import { splitChunk, splitFrom } from '../../src/site/split'
import { SPLIT_CHUNK, SPLIT_DEFAULT } from '../../src/engine/renderer/canvasSplit'
import { checker, type Assert } from '../lib/check'
import { seedFlags, type Flags } from '../lib/cdp'
import { SHOT_SEED, shotFlags } from '../ci/shot-flags'

/** DotCanvas and the modules it draws and asks the sample worker through (src/components). */
const DOT_CANVAS = ['DotCanvas.tsx', 'canvasDraw.ts', 'useStaticFrames.ts', 'useLiveFrames.ts']

export async function flagChecks(assert: Assert) {
  const deploy = readFileSync('docs/DEPLOY.md', 'utf8')
  // a flag's description is the line comment right above its registry entry (src/site/flags.ts)
  const src = readFileSync('src/site/flags.ts', 'utf8')
  const described = (id: string) => new RegExp(`^ {2}// .{10,}\\r?\\n {2}\\{ id: '${id}'`, 'm').test(src)
  const undocumented = FLAGS.filter(f => !/^[a-z][a-z0-9]*$/.test(f.id) || !described(f.id) || !deploy.includes(`VITE_FLAG_${f.id.toUpperCase()}`)).map(f => f.id)
  assert('flags: every flag has a lower-case id, a description and its VITE_FLAG_<ID> row in docs/DEPLOY.md', !undocumented.length, undocumented.join(', '))
  assert('flags: ids are unique, and the URL params list names no flag param (?flags=, ?worker=, ?clack=)', new Set(FLAGS.map(f => f.id)).size === FLAGS.length
    && !URL_PARAMS.some(p => /\?(flags|worker|clack)=/.test(p.keys)))
  await urlCheck(assert)
  await clackCheck(assert)
  splitCheck(assert)
  shotCheck(assert)

  const xrayRow = (rows: readonly { keys: string; does: string }[]) => rows.some(r => /x-ray/i.test(r.does))
  const shellHasXray = () => shellHelp().some(([c]) => c.startsWith('xray'))
  const paletteHasXray = () => paletteItems().some(i => i.id === 'a:xray')
  const def = FLAGS.find(f => f.id === 'xray')
  assert('flags: xray is off by default, and off here', def?.default === false && !flag('xray'))
  assert('flags: xray off: no palette action, no shell command or help row, no X / ⇧X shortcut rows',
    !paletteHasXray() && !shellKnows('xray') && !shellKnows('X-RAY') && !shellHasXray() && !xrayRow(SHORTCUTS) && shellKnows('fps') && shellKnows('nope'),
    `palette ${paletteHasXray()}, shell ${shellKnows('xray')}, help ${shellHasXray()}, shortcuts ${xrayRow(SHORTCUTS)}`)
  setFlag('xray', true)
  const on = flag('xray') && paletteHasXray() && shellKnows('xray') && shellHasXray()
  setFlag('xray', null)
  assert('flags: setFlag(xray) brings the palette action and the shell command back; null drops the override', on && !flag('xray') && !paletteHasXray())
}

/** The `split` flag (#434): off by default, the number both draw paths pass to the renderer, and its palette rows. */
/**
 * CI shots show what a visitor sees (#524): the probes' launch seed turns MAKE and the lab on, and a shot that only
 * dropped its overrides got both back from the seed on the next page. Replays the seed and the item's overrides on an
 * empty store, the way the page does, and reads each flag as `src/site/flags.ts` would with no build value.
 */
function shotCheck(assert: Assert) {
  const page = (seed: Flags | undefined, opts: readonly string[]) => {
    const o: Record<string, boolean> = {}
    for (const [f, v] of Object.entries(shotFlags(opts))) if (v !== null) o[f] = v
    for (const [f, v] of Object.entries(seedFlags(seed))) if (!(f in o)) o[f] = v // the seed runs on every page, after the overrides
    return Object.fromEntries(FLAGS.map(f => [f.id, o[f.id] ?? f.default]))
  }
  const visitor = Object.fromEntries(FLAGS.map(f => [f.id, f.default])), plain = page(SHOT_SEED, [])
  const differ = FLAGS.filter(f => plain[f.id] !== visitor[f.id]).map(f => f.id)
  assert('flags: a CI shot with no flag option has every flag at its visitor default (no MAKE or LAB)', !differ.length, differ.join(', '))
  assert('flags: the shot options make, lab and xray-dot turn on just their flag', page(SHOT_SEED, ['make']).make && !page(SHOT_SEED, ['make']).lab
    && page(SHOT_SEED, ['lab']).lab && !page(SHOT_SEED, ['lab']).make && page(SHOT_SEED, ['xray-dot']).xray)
  assert('flags: the shot option other-tab turns MAKE on (its two-tab note is in MAKE)', page(SHOT_SEED, ['other-tab']).make)
  assert('flags: the probes still start with MAKE and the lab on', page(undefined, []).make && page(undefined, []).lab)
  const shots = readFileSync('scripts/ci/shots.ts', 'utf8')
  assert('flags: scripts/ci/shots.ts launches with the shot seed and saves shotFlags per item',
    /launch\([^)]*flags: SHOT_SEED/.test(shots) && shots.includes('setFlags(shotFlags(it.opts))'))
}

function splitCheck(assert: Assert) {
  const def = FLAGS.find(f => f.id === 'split'), row = () => paletteItems().map(i => i.id).filter(id => id.startsWith('a:split-'))
  const off = def?.default === false && !flag('split') && splitChunk() === 0 && SPLIT_DEFAULT === 0 && row().join() === 'a:split-on'
  setFlag('split', true)
  const on = splitChunk() === SPLIT_CHUNK && SPLIT_CHUNK > 0 && row().join() === 'a:split-off'
  setFlag('split', null)
  assert('flags: split is off by default (split 0, one fill); on gives SPLIT_CHUNK; the palette offers the other state', off && on && splitChunk() === 0 && splitChunk(true) === SPLIT_CHUNK && splitChunk(false) === 0)
  assert('flags: splitFrom reads a whole number of dots from a message, anything else is 0', splitFrom(256) === 256 && [undefined, '256', -1, 0, 1.5, NaN, Infinity, 1e9, null].every(v => splitFrom(v) === 0))
  // both call sites: DotCanvas's own draw and its worker request pass the flag, the worker passes what the request carries.
  // DotCanvas draws through canvasDraw.ts and asks the worker from its frame hooks: every one of them is read
  const canvas = DOT_CANVAS.map(f => readFileSync(`src/components/${f}`, 'utf8')).join('\n'), worker = readFileSync('src/workers/sampleWorker.ts', 'utf8')
  const calls = (src: string) => src.match(/renderCanvasBuffer\([^\n]*/g) ?? []
  // every worker request, `remote.request(` or `remote?.request(`, in each frame hook: one hook's request can't hide the other's
  const asked = (f: string) => readFileSync(`src/components/${f}`, 'utf8').match(/remote\??\.request\([^\n]*/g) ?? []
  const requests = canvas.match(/remote\??\.request\([^\n]*/g) ?? []
  const eachHook = ['useStaticFrames.ts', 'useLiveFrames.ts'].every(f => asked(f).length >= 1)
  assert('flags: split reaches both draw paths (DotCanvas passes splitChunk() to every renderCanvasBuffer and in every request\'s px.split; the worker passes splitFrom(req.px.split))',
    calls(canvas).length >= 1 && calls(canvas).every(c => c.includes('splitChunk()')) && requests.length >= 2 && eachHook && requests.every(r => /split: splitChunk\(\) \}/.test(r))
    && calls(worker).length === 1 && calls(worker)[0]!.includes('splitFrom(req.px.split)'), `${calls(canvas).join(' | ')} / ${requests.length} requests / ${calls(worker).join(' | ')}`)
}

/** A fresh copy of the flags module in a fake browser: the address asks for flags, localStorage holds one override. */
async function urlCheck(assert: Assert) {
  const g = globalThis as Record<string, unknown>, keep = { window: g.window, location: g.location, localStorage: g.localStorage }
  const store = new Map<string, string>([['dot480:flags', JSON.stringify({ make: true })]])
  g.window = { addEventListener() {}, removeEventListener() {} }
  g.location = { search: '?flags=xray,likes,-analytics,lab,split&split=1&worker=0&clack=1', href: 'https://example.test/?flags=xray,split' }
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
  try {
    const fresh = await import(`../../src/site/flags.ts?url-check=${Date.now()}`) as typeof import('../../src/site/flags')
    const want = Object.fromEntries(FLAGS.map(f => [f.id, f.id === 'make' ? true : f.default]))
    const got = Object.fromEntries(FLAGS.map(f => [f.id, fresh.flag(f.id)]))
    assert('flags: URL params (?flags=, ?split=1, ?worker=0, ?clack=1) change no flag; the saved localStorage override still does', JSON.stringify(got) === JSON.stringify(want)
      && store.get('dot480:flags') === JSON.stringify({ make: true }), JSON.stringify(got))
    const likes = FLAGS.find(f => f.id === 'likes')
    assert('flags: likes is on by default', likes?.default === true)
  } finally { for (const [k, v] of Object.entries(keep)) if (v === undefined) delete g[k]; else g[k] = v }
}

/** Every .ts / .tsx file under `dir`. */
const sources = (dir: string): string[] => readdirSync(dir).flatMap(n => {
  const f = join(dir, n)
  return statSync(f).isDirectory() ? sources(f) : /\.tsx?$/.test(n) ? [f] : []
})

/** The clack sound and its flag were removed (owner decision after #345): they stay out, and an old saved value is harmless. */
async function clackCheck(assert: Assert) {
  // any "clack" in src/ (code, a flag read, or card text such as the flip-disc card's old CLACK MUTED line)
  const users = sources('src').filter(f => /clack/i.test(readFileSync(f, 'utf8')))
  assert('flags: no clack flag, no src/media/clack.ts, and no "clack" anywhere in src/ (code or card text)',
    !FLAGS.some(f => (f.id as string) === 'clack') && !existsSync('src/media/clack.ts') && !users.length, users.join(', '))

  const g = globalThis as Record<string, unknown>, keep = { window: g.window, location: g.location, localStorage: g.localStorage }
  const store = new Map<string, string>([['dot480:flags', JSON.stringify({ clack: true, make: true })], ['dot480:clack', '1']])
  g.window = { addEventListener() {}, removeEventListener() {} }
  g.location = { search: '', href: 'https://example.test/' }
  g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) }
  try {
    const fresh = await import(`../../src/site/flags.ts?clack-check=${Date.now()}`) as typeof import('../../src/site/flags')
    const make = fresh.flag('make')
    fresh.setFlag('lab', true)
    const after = JSON.parse(store.get('dot480:flags') ?? '{}') as Record<string, unknown>
    assert('flags: a saved "clack": true (and the old dot480:clack key) is ignored with no error, and the next save drops it',
      make && !('clack' in after) && after.make === true && after.lab === true, JSON.stringify(after))
  } catch (e) {
    assert('flags: a saved "clack": true (and the old dot480:clack key) is ignored with no error, and the next save drops it', false, (e as Error).message)
  } finally { for (const [k, v] of Object.entries(keep)) if (v === undefined) delete g[k]; else g[k] = v }
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/flags.ts')) {
  const { assert, done } = checker('flags')
  await flagChecks(assert)
  done('flags: all checks passed')
}
