/**
 * Every browser probe CI runs (scripts/ci/probes.ts runs them, scripts/ci/affected.ts picks them for a PR push).
 * Long probes are split into balanced slices sharing a `group` name, so `--only mobile-boards` or `affected.ts` can
 * still ask for the logical group while CI runs every slice in parallel.
 *
 * `secs` is each probe's measured time on a GitHub runner; `packShards` balances both partial and full runs by those
 * times so no shard outlasts the rest. `exclusive` marks timing-sensitive probes (frame budgets, CPU-throttled benches,
 * WebGL/perf gates) that run alone on their runner with zero CPU contention; non-exclusive UI/a11y/CSP probes share a
 * 4-vCPU runner (`SHARD_CONCURRENCY` concurrent slots; `weight: 2` for probes that open multiple Chromes or build).
 * `$BASE` in an argument becomes the preview's URL; `$HOST` the same without the trailing slash.
 */
import { boardIds } from '../../src/widgets/manifest'
import { cardTapSecs } from './card-tap-plan'
import { BOARD_SECS, PER_SLICE, SIGN_SECS, firstDotsSlices } from './first-dots-plan'

export type Probe = {
  name: string
  /** Logical group name when a probe is split into parallel slices (e.g. `mobile-boards`, `csp`, `a11y`). */
  group?: string
  /** Measured seconds on a GitHub runner. */
  secs: number
  args: string[]
  env?: Record<string, string>
  /** Upper bound (minutes, default 5) for this probe's runner backstop and `DOT_PROBE_DEADLINE_S` cap (`timeoutMin * 60 - 15`). */
  timeoutMin?: number
  /** Timing-sensitive probe: runs one at a time on its shard so CPU contention cannot skew timings. */
  exclusive?: boolean
  /** Concurrent slots consumed on a shared runner (default 1; 2 for multi-Chrome or build probes). */
  weight?: number
}

/** Partition `items` into `n` interleaved slices (1-based `i`). */
const sliceOf = <T>(items: readonly T[], i: number, n: number): T[] => items.filter((_, k) => k % n === i - 1)
/** Boards other than `gpu` (500K DOTS on SwiftShader runs ~60 s on its own, so it gets its own mobile-boards slice). */
const NON_GPU_BOARDS = boardIds.filter(b => b !== 'gpu')
const MOBILE_BOARD_SLICES = 5
const CSP_SLICES = 5
const CSP_SECS = [49, 25, 26, 59, 27]

const HAS_CARD_BOARDS = Boolean((process.env.CARD_BOARDS ?? '').trim())
const CARD_TAP_S = await cardTapSecs()
const CARD_TAP_SLICES = 3
const FIRST_DOTS_SLICES = firstDotsSlices()

export const PROBES: Probe[] = [
  // editor (split into 4 desktop + 5 phone/landscape slices, ~10-56 s each)
  { name: 'editor-core', group: 'editor', secs: 56, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-core'] },
  { name: 'editor-e2', group: 'editor', secs: 42, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-e2'] },
  { name: 'editor-e3', group: 'editor', secs: 42, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-e3'] },
  { name: 'editor-e5', group: 'editor', secs: 43, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-e5'] },
  { name: 'editor-phone-core', group: 'editor-phone', secs: 52, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-core'] },
  { name: 'editor-phone-e35', group: 'editor-phone', secs: 56, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-e35'] },
  { name: 'editor-phone-e6', group: 'editor-phone', secs: 48, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-e6'] },
  { name: 'editor-landscape', group: 'editor-phone', secs: 10, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'landscape'] },
  { name: 'editor-phone-proto', group: 'editor-phone', secs: 20, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-proto'] },
  { name: 'editor-pan', group: 'editor', secs: 45, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'pan-zoom'] },
  { name: 'editor-perf', group: 'editor', secs: 70, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'perf'] },

  // c10 (split into 2 independent halves)
  { name: 'c10-xray', group: 'c10', secs: 38, args: ['scripts/c10-browser.ts', '$BASE'], env: { C10_ONLY: 'xray,card,time,holdt,share' } },
  { name: 'c10-pal', group: 'c10', secs: 59, args: ['scripts/c10-browser.ts', '$BASE'], env: { C10_ONLY: 'palette,help,shell,remix,flagsoff,konami' } },

  // layout (split per width: 31-77 s each)
  { name: 'layout-1920', group: 'layout', secs: 61, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1920'] },
  { name: 'layout-1440', group: 'layout', secs: 77, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1440'] },
  { name: 'layout-1280', group: 'layout', secs: 62, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1280'] },
  { name: 'layout-1024', group: 'layout-narrow', secs: 57, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1024'] },
  { name: 'layout-768', group: 'layout-narrow', secs: 63, args: ['scripts/site/layout.ts', '$BASE', '--widths', '768'] },
  { name: 'layout-390', group: 'layout-narrow', secs: 43, args: ['scripts/site/layout.ts', '$BASE', '--widths', '390'] },
  { name: 'layout-320', group: 'layout-narrow', secs: 31, args: ['scripts/site/layout.ts', '$BASE', '--widths', '320'] },

  // chunks + browse (multi-Chrome internal concurrency, so weight 2)
  { name: 'chunks', secs: 33, weight: 2, args: ['scripts/site/chunks-browser.ts'] },
  { name: 'browse', secs: 64, weight: 2, args: ['scripts/site/browse-browser.ts'] },

  // the static heads' boxes against the mounted page's (#780)
  { name: 'static-head', secs: 50, args: ['scripts/site/static-head-browser.ts'] },

  // mobile (3 non-board slices + gpu isolated + 5 interleaved board slices, ~21-60 s each)
  { name: 'mobile-core', group: 'mobile', secs: 10, args: ['scripts/site/mobile.ts', '$BASE', 'first-load,fps'] },
  { name: 'mobile-chrome', group: 'mobile', secs: 53, args: ['scripts/site/mobile.ts', '$BASE', 'chrome'] },
  { name: 'mobile-tabs', group: 'mobile', secs: 21, args: ['scripts/site/mobile.ts', '$BASE', 'tab:make=tune,tab:make=compose,tab:make=code,tab:make=draw,tab:about'] },
  { name: 'mobile-boards-gpu', group: 'mobile-boards', secs: 60, args: ['scripts/site/mobile.ts', '$BASE', 'gpu'] },
  ...Array.from({ length: MOBILE_BOARD_SLICES }, (_, k): Probe => ({
    name: `mobile-boards-${k + 1}`, group: 'mobile-boards', secs: 33,
    args: ['scripts/site/mobile.ts', '$BASE', sliceOf(NON_GPU_BOARDS, k + 1, MOBILE_BOARD_SLICES).join(',')],
  })),

  // CSP (5 interleaved slices across all pages)
  ...Array.from({ length: CSP_SLICES }, (_, k): Probe => ({
    name: `csp-${k + 1}`, group: 'csp', secs: CSP_SECS[k],
    args: ['scripts/site/csp-browser.ts', '--slice', `${k + 1}/${CSP_SLICES}`],
  })),

  // nav (8 slices: 2 route halves + desktop tab walk + history/sheets + phone tab walk + back to ALL from a card and new
  // places from the top + categories + the timed Back to ALL)
  { name: 'nav-routes-1', group: 'nav', secs: 43, args: ['scripts/site/nav.ts', '$BASE', '--only', 'routes', '--slice', '1/2'] },
  { name: 'nav-routes-2', group: 'nav', secs: 46, args: ['scripts/site/nav.ts', '$BASE', '--only', 'routes', '--slice', '2/2'] },
  { name: 'nav-tabs-desk', group: 'nav', secs: 57, args: ['scripts/site/nav.ts', '$BASE', '--only', 'tabs-desktop'] },
  { name: 'nav-hs', group: 'nav', secs: 48, args: ['scripts/site/nav.ts', '$BASE', '--only', 'history,sheets'] },
  { name: 'nav-tabs-phone', group: 'nav', secs: 48, args: ['scripts/site/nav.ts', '$BASE', '--only', 'tabs-phone'] },
  { name: 'nav-back-all', group: 'nav', secs: 60, args: ['scripts/site/nav.ts', '$BASE', '--only', 'back-all,top'] },
  // #707: the back pill's press to ALL on screen at 1x and 4x CPU, timed, so it runs alone
  { name: 'nav-back-time', group: 'nav', secs: 90, exclusive: true, args: ['scripts/site/nav.ts', '$BASE', '--only', 'back-time'] },
  // #724: a category by keyboard, its chips, a board inside it, a card from it, and Back to the category
  { name: 'nav-categories', group: 'nav', secs: 40, args: ['scripts/site/nav.ts', '$BASE', '--only', 'categories'] },

  // essay (3 slices)
  { name: 'essay-desktop', group: 'essay', secs: 51, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'desktop' } },
  { name: 'essay-keys', group: 'essay', secs: 46, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'keys,reduced' } },
  { name: 'essay-phone', group: 'essay', secs: 52, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'phone,draft,index' } },

  // a11y (split by colour mode / accent group / page subset, 19-69 s each, sharing $BASE)
  { name: 'a11y-dark', group: 'a11y', secs: 37, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'dark'] },
  { name: 'a11y-light', group: 'a11y', secs: 31, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'light'] },
  { name: 'a11y-phone-dark', group: 'a11y-phone', secs: 33, args: ['scripts/site/a11y.ts', '$BASE', '--width', '390', '--modes', 'dark'] },
  { name: 'a11y-phone-light', group: 'a11y-phone', secs: 34, args: ['scripts/site/a11y.ts', '$BASE', '--width', '390', '--modes', 'light'] },
  { name: 'a11y-contrast-more', group: 'a11y-contrast', secs: 68, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'more-dark,more-light'] },
  { name: 'a11y-contrast-switch', group: 'a11y-contrast', secs: 69, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'switch-dark,switch-light'] },
  { name: 'a11y-accents-1', group: 'a11y-accents', secs: 69, args: ['scripts/site/a11y.ts', '$BASE', '--routes', 'home,widget,about', '--modes', ['amber', 'phosphor', 'cyan'].flatMap(a => [`dark:${a}`, `light:${a}`]).join(',')] },
  { name: 'a11y-accents-2', group: 'a11y-accents', secs: 57, args: ['scripts/site/a11y.ts', '$BASE', '--routes', 'home,widget,about', '--modes', ['cobalt', 'vite', 'magenta'].flatMap(a => [`dark:${a}`, `light:${a}`]).join(',')] },
  { name: 'a11y-keys-once', group: 'a11y-keys', secs: 74, args: ['scripts/site/a11y-keys.ts', '$BASE', '--modes', 'dark', '--only', 'desktop-once'] },
  { name: 'a11y-keys-dark', group: 'a11y-keys', secs: 20, args: ['scripts/site/a11y-keys.ts', '$BASE', '--modes', 'dark', '--only', 'desktop-extra'] },
  { name: 'a11y-keys-light', group: 'a11y-keys', secs: 20, args: ['scripts/site/a11y-keys.ts', '$BASE', '--modes', 'light', '--only', 'desktop-extra'] },
  { name: 'a11y-keys-phone', group: 'a11y-keys', secs: 29, args: ['scripts/site/a11y-keys.ts', '$BASE', '--only', 'phone'] },
  { name: 'a11y-zoom-1', group: 'a11y-zoom', secs: 69, args: ['scripts/site/a11y-zoom.ts', '$BASE', '--pages', 'home,mosaic,widget'] },
  { name: 'a11y-zoom-2', group: 'a11y-zoom', secs: 60, args: ['scripts/site/a11y-zoom.ts', '$BASE', '--pages', 'make,about,post,privacy'] },

  // break-ui (2 balanced halves)
  { name: 'break-ui-1', group: 'break-ui', secs: 55, args: ['scripts/site/break-ui.ts', '$BASE', '--only', 'rows,widget'], timeoutMin: 8 },
  { name: 'break-ui-2', group: 'break-ui', secs: 52, args: ['scripts/site/break-ui.ts', '$BASE', '--only', 'palette,toast,theme,boards,editor'], timeoutMin: 8 },

  // smaller UI / feature probes
  { name: 'audio', secs: 28, args: ['scripts/audio-chrome.ts'], env: { URL: '$BASE' } },
  { name: 'theme-boot', secs: 15, args: ['scripts/site/theme-boot.ts'] },
  { name: 'light', secs: 28, weight: 2, args: ['scripts/light-browser.ts'], env: { DOT_PROBE_DEADLINE_S: '135' } },
  { name: 'game', secs: 23, args: ['scripts/game-browser.ts', '$BASE'] },
  { name: 'wallpaper', secs: 22, args: ['scripts/site/wallpaper-browser.ts'], env: { DOT_PROBE_DEADLINE_S: '150' } },
  { name: 'c6', secs: 31, args: ['scripts/c6-browser.ts', '--url', '$HOST'] },
  { name: 'camera-worker', secs: 110, exclusive: true, args: ['scripts/camera-worker-browser.ts', '$BASE'], timeoutMin: 6 },
  { name: 'analytics', secs: 84, weight: 2, args: ['scripts/site/analytics-browser.ts'] },
  // prerender on hover (#707): a fresh Chrome a run, hover then click, main's rules against this tree's; times click to LCP
  { name: 'prerender', secs: 200, timeoutMin: 8, exclusive: true, args: ['scripts/site/prerender-browser.ts'] },
  { name: 'likes', secs: 14, args: ['scripts/likes-browser.ts'] },
  { name: 'theme-picker', secs: 95, args: ['scripts/site/theme-picker.ts'] },
  { name: 'input', secs: 15, args: ['scripts/input-browser.ts', '$BASE'] },
  { name: 'arcade', secs: 12, args: ['scripts/arcade-browser.ts', '$BASE'] },
  { name: 'lift', secs: 40, args: ['scripts/lift-browser.ts', '$BASE'] },
  // ambient mode (#667): enter and leave on a desktop and a phone; secs is an estimate until CI measures it
  { name: 'ambient', secs: 45, args: ['scripts/ambient-browser.ts', '$BASE'] },
  // the header and the page stay put: menus and sheets, and from page to page (#576, #577)
  { name: 'header-steady', secs: 45, args: ['scripts/site/header-steady.ts', '$BASE'] },

  // timing-sensitive / GPU probes: exclusive = true so no concurrent probe contends for CPU
  { name: 'ir-worker', secs: 42, exclusive: true, args: ['scripts/ir-worker-browser.ts', '$BASE'] },
  { name: 'workshop', secs: 16, exclusive: true, args: ['scripts/workshop-browser.ts'] },
  { name: 'gates', secs: 6, exclusive: true, args: ['scripts/gates.ts', '--runs', '10'] },
  { name: 'webgl', secs: 24, exclusive: true, args: ['scripts/webgl.ts', '--no-perf', '--swiftshader'] },
  { name: 'squares', secs: 14, exclusive: true, args: ['scripts/squares-browser.ts'] },
  { name: 'skins', secs: 3, exclusive: true, args: ['scripts/skins-browser.ts', '--fidelity'] },
  { name: 'theme-speed', secs: 95, exclusive: true, args: ['scripts/site/theme-speed.ts', '$BASE'] },
  // the menu buttons (widget MORE, card MORE, DISPLAY) place their menu on the first frame it shows, on a CPU
  // throttled 6× (#598, #605); secs is an estimate (three times the old one-menu run) until CI measures it
  { name: 'menu-flash', secs: 60, exclusive: true, args: ['scripts/site/menu-flash.ts', '$BASE'] },
  // the palette and help open under budget (#683), Back to ALL keeps its filter and scroll (#693); exclusive for timing stability
  { name: 'open-speed', secs: 60, exclusive: true, args: ['scripts/site/open-speed.ts', '$BASE'] },
  // #752: a card opened from ALL, cold, timed at 1x and 4x on desktop and phone, with and without a rest on the card first
  { name: 'card-open', secs: 110, exclusive: true, args: ['scripts/site/card-open.ts', '$BASE'] },
  { name: 'life-desktop', group: 'life', secs: 60, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'desktop,touch'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'life-x1', group: 'life', secs: 58, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'x1,phone390'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'life-phone', group: 'life', secs: 68, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'phone375,reduced'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'viewport-frames-sq-1280', group: 'viewport-frames', secs: 46, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '1280'], timeoutMin: 6 },
  { name: 'viewport-frames-sq-390-w', group: 'viewport-frames', secs: 58, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '390', '--modes', 'worker'], timeoutMin: 6 },
  { name: 'viewport-frames-sq-390-m', group: 'viewport-frames', secs: 58, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '390', '--modes', 'main'], timeoutMin: 6 },
  { name: 'viewport-frames-sc', group: 'viewport-frames', secs: 62, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'scenes'], timeoutMin: 6 },
  // card-tap (#522): on a card PR (CARD_BOARDS set) runs those boards per-card; on a full run splits all boards into 3 slices
  ...(HAS_CARD_BOARDS
    ? [{ name: 'card-tap', secs: CARD_TAP_S, exclusive: true, args: ['scripts/site/card-tap.ts', '$BASE'], timeoutMin: Math.max(8, Math.ceil(CARD_TAP_S * 2 / 60)) }]
    : Array.from({ length: CARD_TAP_SLICES }, (_, k): Probe => ({
        name: `card-tap-${k + 1}`, group: 'card-tap', secs: [82, 43, 43][k] ?? Math.ceil(CARD_TAP_S / CARD_TAP_SLICES) + 6, exclusive: true,
        args: ['scripts/site/card-tap.ts', '$BASE', '--slice', `${k + 1}/${CARD_TAP_SLICES}`], timeoutMin: 8,
      }))),
  { name: 'card-time', secs: 75, exclusive: true, args: ['scripts/card-time-browser.ts', '--parts', 'sq-ammann,sq-hat'], timeoutMin: 8 },
  // #919: each card's blank time at 4x and 6x CPU (CARD_BOARDS, `all`, or WORLD TREE's board), in slices past seven boards;
  // the first also checks the loading sign (a late card shows it, a quick one never does) and takes its pictures
  ...Array.from({ length: FIRST_DOTS_SLICES }, (_, k): Probe => ({
    name: FIRST_DOTS_SLICES > 1 ? `first-dots-${k + 1}` : 'first-dots', group: FIRST_DOTS_SLICES > 1 ? 'first-dots' : undefined,
    secs: 15 + BOARD_SECS * (FIRST_DOTS_SLICES > 1 ? PER_SLICE : 1) + (k === 0 ? SIGN_SECS : 0), exclusive: true, timeoutMin: 8,
    args: ['scripts/site/first-dots.ts', '$BASE', '--slice', `${k + 1}/${FIRST_DOTS_SLICES}`, ...(k === 0 ? ['--sign'] : [])],
  })),
]

/** All valid probe targets: individual probe names plus logical `group` aliases. */
export const PROBE_TARGETS = new Set([...PROBES.map(p => p.name), ...PROBES.flatMap(p => (p.group ? [p.group] : []))])

/** Expand a list of probe names and/or group aliases into concrete `Probe` rows, plus any unknown names. */
export function resolveProbes(names: readonly string[]): { probes: Probe[]; unknown: string[] } {
  const unknown = names.filter(n => !PROBE_TARGETS.has(n))
  const want = new Set(names)
  return { probes: PROBES.filter(p => want.has(p.name) || (p.group !== undefined && want.has(p.group))), unknown }
}

/** Default concurrent probe slots on a 4-vCPU runner (non-exclusive shards only: 2 vCPUs per Chrome). */
export const DEFAULT_CONCURRENCY = 2
/** Cap shard count so a full run + CI stay inside GitHub's 20-job free concurrency cap without queuing. */
export const MAX_SHARDS = 15
/** Minimum target wall time per shard (s), so small PRs finish near 40 s without fanning out tiny jobs. */
const MIN_SHARD_WALL_S = 42

/** Exact greedy slot-scheduled wall time for a list of concurrent probes (longest first, weight-aware). */
export function shardWallSecs(probes: readonly Probe[], repeat = 1, concurrency = DEFAULT_CONCURRENCY): number {
  if (!probes.length) return 0
  if (concurrency <= 1 || probes.some(p => p.exclusive)) return probes.reduce((s, p) => s + p.secs * repeat, 0)
  const slots = Array<number>(concurrency).fill(0)
  const items = probes.flatMap(p => Array<Probe>(repeat).fill(p)).sort((a, b) => b.secs - a.secs || a.name.localeCompare(b.name))
  for (const p of items) {
    const w = Math.min(concurrency, p.weight ?? 1)
    slots.sort((a, b) => a - b)
    const start = slots[w - 1]
    for (let i = 0; i < w; i++) slots[i] = start + p.secs
  }
  return Math.max(...slots)
}

/** Pack `picked` into balanced shards (1-based) by measured seconds, keeping `exclusive` probes isolated from
 *  concurrent shards. Uses binary search over simulated slot makespan + greedy load balancing so both partial and
 *  full runs stay flat across shards and never exceed `maxShards`. */
export function packShards(picked: Probe[], repeat = 1, concurrency = DEFAULT_CONCURRENCY, maxShards = MAX_SHARDS): Map<string, number> {
  const out = new Map<string, number>()
  if (!picked.length) return out
  const cost = (p: Probe) => p.secs * repeat
  const excl = concurrency <= 1 ? [...picked] : picked.filter(p => p.exclusive)
  const conc = concurrency <= 1 ? [] : picked.filter(p => !p.exclusive)
  const byCost = (a: Probe, b: Probe) => cost(b) - cost(a) || a.name.localeCompare(b.name)
  excl.sort(byCost)
  conc.sort(byCost)

  const countBins = (items: Probe[], cap: number, concSlots: number): number => {
    const bins: Probe[][] = []
    for (const p of items) {
      let best = -1
      for (let i = 0; i < bins.length; i++) {
        if (shardWallSecs([...bins[i], p], repeat, concSlots) <= cap) { best = i; break }
      }
      if (best < 0) bins.push([p]); else bins[best].push(p)
    }
    return bins.length
  }

  let lo = Math.max(MIN_SHARD_WALL_S, ...picked.map(cost))
  let hi = Math.max(lo, picked.reduce((s, p) => s + cost(p), 0))
  const totalAt = (cap: number) => countBins(excl, cap, 1) + countBins(conc, cap, concurrency)
  let cap = lo
  if (totalAt(lo) > maxShards) {
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2)
      if (totalAt(mid) <= maxShards) hi = mid; else lo = mid + 1
    }
    cap = lo
  }

  // Greedy makespan-minimizing assignment into the exact bin counts found above
  const assign = (items: Probe[], k: number, concSlots: number, offset: number) => {
    if (!k) return
    const bins: Probe[][] = Array.from({ length: k }, () => [])
    for (const p of items) {
      let best = 0, bestWall = Infinity, bestLoad = Infinity
      for (let i = 0; i < k; i++) {
        const w = shardWallSecs([...bins[i], p], repeat, concSlots)
        const load = bins[i].reduce((s, x) => s + cost(x) * (x.weight ?? 1), 0)
        if (w < bestWall || (w === bestWall && load < bestLoad)) { best = i; bestWall = w; bestLoad = load }
      }
      bins[best].push(p)
      out.set(p.name, offset + best + 1)
    }
  }
  const kExcl = countBins(excl, cap, 1), kConc = countBins(conc, cap, concurrency)
  assign(excl, kExcl, 1, 0)
  assign(conc, kConc, concurrency, kExcl)
  return out
}
