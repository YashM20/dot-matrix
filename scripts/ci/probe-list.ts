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

export type Probe = {
  name: string
  /** Logical group name when a probe is split into parallel slices (e.g. `mobile-boards`, `csp`, `a11y`). */
  group?: string
  /** Measured seconds on a GitHub runner. */
  secs: number
  args: string[]
  env?: Record<string, string>
  timeoutMin?: number
  /** Timing-sensitive probe: runs one at a time on its shard so CPU contention cannot skew timings. */
  exclusive?: boolean
  /** Concurrent slots consumed on a shared runner (default 1; 2 for multi-Chrome or build probes). */
  weight?: number
}

/** Partition `items` into `n` interleaved slices (1-based `i`). */
const sliceOf = <T>(items: readonly T[], i: number, n: number): T[] => items.filter((_, k) => k % n === i - 1)
const MOBILE_BOARD_SLICES = 6
const CSP_SLICES = 5

const HAS_CARD_BOARDS = Boolean((process.env.CARD_BOARDS ?? '').trim())
const CARD_TAP_S = await cardTapSecs()
const CARD_TAP_SLICES = 3

export const PROBES: Probe[] = [
  // editor (split into 3 desktop + 3 phone/landscape slices, ~45-60 s each)
  { name: 'editor-core', group: 'editor', secs: 52, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-core'] },
  { name: 'editor-e23', group: 'editor', secs: 52, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-e23'] },
  { name: 'editor-e5', group: 'editor', secs: 50, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'desktop-e5'] },
  { name: 'editor-phone-core', group: 'editor-phone', secs: 60, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-core'] },
  { name: 'editor-phone-ext', group: 'editor-phone', secs: 60, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'phone-ext'] },
  { name: 'editor-landscape', group: 'editor-phone', secs: 20, args: ['scripts/editor-browser.ts', '$BASE', '--only', 'landscape'] },

  // c10 (split into 2 independent halves)
  { name: 'c10-xray', group: 'c10', secs: 45, args: ['scripts/c10-browser.ts', '$BASE'], env: { C10_ONLY: 'xray,card,time,holdt,share' } },
  { name: 'c10-pal', group: 'c10', secs: 40, args: ['scripts/c10-browser.ts', '$BASE'], env: { C10_ONLY: 'palette,help,shell,remix,flagsoff,konami' } },

  // layout (split per width: ~30-65 s each)
  { name: 'layout-1920', group: 'layout', secs: 48, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1920'] },
  { name: 'layout-1440', group: 'layout', secs: 65, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1440'] },
  { name: 'layout-1280', group: 'layout', secs: 58, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1280'] },
  { name: 'layout-1024', group: 'layout-narrow', secs: 48, args: ['scripts/site/layout.ts', '$BASE', '--widths', '1024'] },
  { name: 'layout-768', group: 'layout-narrow', secs: 52, args: ['scripts/site/layout.ts', '$BASE', '--widths', '768'] },
  { name: 'layout-390', group: 'layout-narrow', secs: 45, args: ['scripts/site/layout.ts', '$BASE', '--widths', '390'] },
  { name: 'layout-320', group: 'layout-narrow', secs: 30, args: ['scripts/site/layout.ts', '$BASE', '--widths', '320'] },

  // chunks + browse (multi-Chrome internal concurrency, so weight 2)
  { name: 'chunks', secs: 30, weight: 2, args: ['scripts/site/chunks-browser.ts'] },
  { name: 'browse', secs: 55, weight: 2, args: ['scripts/site/browse-browser.ts'] },

  // mobile (2 non-board slices + 6 interleaved board slices, ~35-38 s each)
  { name: 'mobile-core', group: 'mobile', secs: 38, args: ['scripts/site/mobile.ts', '$BASE', 'first-load,fps,chrome'] },
  { name: 'mobile-tabs', group: 'mobile', secs: 38, args: ['scripts/site/mobile.ts', '$BASE', 'tab:make=tune,tab:make=compose,tab:make=code,tab:make=draw,tab:about'] },
  ...Array.from({ length: MOBILE_BOARD_SLICES }, (_, k): Probe => ({
    name: `mobile-boards-${k + 1}`, group: 'mobile-boards', secs: 35,
    args: ['scripts/site/mobile.ts', '$BASE', sliceOf(boardIds, k + 1, MOBILE_BOARD_SLICES).join(',')],
  })),

  // CSP (5 interleaved slices across all pages, ~38 s each)
  ...Array.from({ length: CSP_SLICES }, (_, k): Probe => ({
    name: `csp-${k + 1}`, group: 'csp', secs: 38,
    args: ['scripts/site/csp-browser.ts', '--slice', `${k + 1}/${CSP_SLICES}`],
  })),

  // nav (4 slices: 2 route halves + desktop tab walk + history/sheets/phone)
  { name: 'nav-routes-1', group: 'nav', secs: 40, args: ['scripts/site/nav.ts', '$BASE', '--only', 'routes', '--slice', '1/2'] },
  { name: 'nav-routes-2', group: 'nav', secs: 40, args: ['scripts/site/nav.ts', '$BASE', '--only', 'routes', '--slice', '2/2'] },
  { name: 'nav-tabs-desk', group: 'nav', secs: 65, args: ['scripts/site/nav.ts', '$BASE', '--only', 'tabs-desktop'] },
  { name: 'nav-flow', group: 'nav', secs: 55, args: ['scripts/site/nav.ts', '$BASE', '--only', 'history,sheets,tabs-phone'] },

  // essay (3 slices)
  { name: 'essay-desktop', group: 'essay', secs: 55, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'desktop' } },
  { name: 'essay-keys', group: 'essay', secs: 35, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'keys,reduced' } },
  { name: 'essay-phone', group: 'essay', secs: 30, args: ['scripts/essay-browser.ts', '$BASE'], env: { ESSAY_ONLY: 'phone' } },

  // a11y (split by colour mode / accent group / page subset, ~25-58 s each, sharing $BASE)
  { name: 'a11y-dark', group: 'a11y', secs: 28, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'dark'] },
  { name: 'a11y-light', group: 'a11y', secs: 28, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'light'] },
  { name: 'a11y-phone-dark', group: 'a11y-phone', secs: 28, args: ['scripts/site/a11y.ts', '$BASE', '--width', '390', '--modes', 'dark'] },
  { name: 'a11y-phone-light', group: 'a11y-phone', secs: 28, args: ['scripts/site/a11y.ts', '$BASE', '--width', '390', '--modes', 'light'] },
  { name: 'a11y-contrast-more', group: 'a11y-contrast', secs: 58, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'more-dark,more-light'] },
  { name: 'a11y-contrast-switch', group: 'a11y-contrast', secs: 58, args: ['scripts/site/a11y.ts', '$BASE', '--modes', 'switch-dark,switch-light'] },
  { name: 'a11y-accents-1', group: 'a11y-accents', secs: 48, args: ['scripts/site/a11y.ts', '$BASE', '--routes', 'home,widget,about', '--modes', ['amber', 'phosphor', 'cyan'].flatMap(a => [`dark:${a}`, `light:${a}`]).join(',')] },
  { name: 'a11y-accents-2', group: 'a11y-accents', secs: 48, args: ['scripts/site/a11y.ts', '$BASE', '--routes', 'home,widget,about', '--modes', ['cobalt', 'vite', 'magenta'].flatMap(a => [`dark:${a}`, `light:${a}`]).join(',')] },
  { name: 'a11y-keys-dark', group: 'a11y-keys', secs: 55, args: ['scripts/site/a11y-keys.ts', '$BASE', '--modes', 'dark', '--only', 'desktop'] },
  { name: 'a11y-keys-light', group: 'a11y-keys', secs: 25, args: ['scripts/site/a11y-keys.ts', '$BASE', '--modes', 'light', '--only', 'desktop-extra'] },
  { name: 'a11y-keys-phone', group: 'a11y-keys', secs: 45, args: ['scripts/site/a11y-keys.ts', '$BASE', '--only', 'phone'] },
  { name: 'a11y-zoom-1', group: 'a11y-zoom', secs: 58, args: ['scripts/site/a11y-zoom.ts', '$BASE', '--pages', 'home,mosaic,widget'] },
  { name: 'a11y-zoom-2', group: 'a11y-zoom', secs: 58, args: ['scripts/site/a11y-zoom.ts', '$BASE', '--pages', 'make,about,post,privacy'] },

  // break-ui (2 halves)
  { name: 'break-ui-1', group: 'break-ui', secs: 45, args: ['scripts/site/break-ui.ts', '$BASE', '--only', 'rows,widget,palette'], timeoutMin: 8 },
  { name: 'break-ui-2', group: 'break-ui', secs: 45, args: ['scripts/site/break-ui.ts', '$BASE', '--only', 'toast,theme,boards,editor'], timeoutMin: 8 },

  // smaller UI / feature probes
  { name: 'audio', secs: 28, args: ['scripts/audio-chrome.ts'], env: { URL: '$BASE' } },
  { name: 'theme-boot', secs: 12, args: ['scripts/site/theme-boot.ts'] },
  { name: 'light', secs: 25, weight: 2, args: ['scripts/light-browser.ts'] },
  { name: 'ir-worker', secs: 25, args: ['scripts/ir-worker-browser.ts', '$BASE'] },
  { name: 'game', secs: 19, args: ['scripts/game-browser.ts', '$BASE'] },
  { name: 'wallpaper', secs: 21, args: ['scripts/site/wallpaper-browser.ts'] },
  { name: 'c6', secs: 28, args: ['scripts/c6-browser.ts', '--url', '$HOST'] },
  { name: 'analytics', secs: 55, weight: 2, args: ['scripts/site/analytics-browser.ts'] },
  { name: 'likes', secs: 15, args: ['scripts/likes-browser.ts'] },
  { name: 'theme-picker', secs: 55, args: ['scripts/site/theme-picker.ts'] },
  { name: 'input', secs: 6, args: ['scripts/input-browser.ts', '$BASE'] },
  { name: 'arcade', secs: 11, args: ['scripts/arcade-browser.ts', '$BASE'] },

  // timing-sensitive / GPU probes: exclusive = true so no concurrent probe contends for CPU
  { name: 'workshop', secs: 18, exclusive: true, args: ['scripts/workshop-browser.ts'] },
  { name: 'gates', secs: 6, exclusive: true, args: ['scripts/gates.ts', '--runs', '10'] },
  { name: 'webgl', secs: 22, exclusive: true, args: ['scripts/webgl.ts', '--no-perf', '--swiftshader'] },
  { name: 'squares', secs: 16, exclusive: true, args: ['scripts/squares-browser.ts'] },
  { name: 'skins', secs: 2, exclusive: true, args: ['scripts/skins-browser.ts', '--fidelity'] },
  { name: 'life-desktop', group: 'life', secs: 65, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'desktop'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'life-x1', group: 'life', secs: 60, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'touch,x1'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'life-phone', group: 'life', secs: 62, exclusive: true, args: ['scripts/life-browser.ts', '--only', 'phone375,phone390,reduced'], timeoutMin: 5, env: { LIFE_BROWSER_TIMEOUT_S: '240' } },
  { name: 'viewport-frames-sq-1280', group: 'viewport-frames', secs: 50, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '1280'], timeoutMin: 6 },
  { name: 'viewport-frames-sq-390-w', group: 'viewport-frames', secs: 56, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '390', '--modes', 'worker'], timeoutMin: 6 },
  { name: 'viewport-frames-sq-390-m', group: 'viewport-frames', secs: 57, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'squares', '--viewports', '390', '--modes', 'main'], timeoutMin: 6 },
  { name: 'viewport-frames-sc', group: 'viewport-frames', secs: 61, exclusive: true, args: ['scripts/site/viewport-frames.ts', '$BASE', '--boards', 'scenes'], timeoutMin: 6 },
  // card-tap (#522): on a card PR (CARD_BOARDS set) runs those boards per-card; on a full run splits all boards into 3 slices
  ...(HAS_CARD_BOARDS
    ? [{ name: 'card-tap', secs: CARD_TAP_S, exclusive: true, args: ['scripts/site/card-tap.ts', '$BASE'], timeoutMin: Math.max(8, Math.ceil(CARD_TAP_S * 2 / 60)) }]
    : Array.from({ length: CARD_TAP_SLICES }, (_, k): Probe => ({
        name: `card-tap-${k + 1}`, group: 'card-tap', secs: Math.ceil(CARD_TAP_S / CARD_TAP_SLICES) + 6, exclusive: true,
        args: ['scripts/site/card-tap.ts', '$BASE', '--slice', `${k + 1}/${CARD_TAP_SLICES}`], timeoutMin: 8,
      }))),
  { name: 'card-time', secs: 48, exclusive: true, args: ['scripts/card-time-browser.ts', '--parts', 'sq-ammann,sq-hat'], timeoutMin: 8 },
]

/** All valid probe targets: individual probe names plus logical `group` aliases. */
export const PROBE_TARGETS = new Set([...PROBES.map(p => p.name), ...PROBES.flatMap(p => (p.group ? [p.group] : []))])

/** Expand a list of probe names and/or group aliases into concrete `Probe` rows, plus any unknown names. */
export function resolveProbes(names: readonly string[]): { probes: Probe[]; unknown: string[] } {
  const unknown = names.filter(n => !PROBE_TARGETS.has(n))
  const want = new Set(names)
  return { probes: PROBES.filter(p => want.has(p.name) || (p.group !== undefined && want.has(p.group))), unknown }
}

/** Default concurrent probe slots on a 4-vCPU runner (non-exclusive shards only). */
export const DEFAULT_CONCURRENCY = 3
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
