/**
 * The card tags' data (#498): the release that added each card and the release of its last visible rework, by card slug.
 * Every release adds a line here for the cards it touches (changes/README.md, docs/CHECKPOINTS.md). The rules are in
 * ./fresh.ts. Lines are never deleted: the build leaves out the releases whose tags have expired (`freshData` in
 * vite.config.ts, `liveReleases` in ./fresh.ts), so an old line costs the browser nothing (#785).
 */

/** Cards each release added. */
export const ADDED: Readonly<Record<string, readonly string[]>> = {
  '0.20': ['arc-knock', 'arc-hopline', 'arc-poise', 'lv-crest', 'world-iss', 'world-quakes', 'world-daynight', 'tree-timelines', 'frames-rain', 'frames-city'],
  '0.21': ['frames-crossing', 'xray-belt', 'optics-finder', 'kt-crowd', 'world-trail', 'arc-pinball'],
  '0.22': ['desk-printer', 'lv-lock', 'lift', 'chart-galton', 'phys-tunnel', 'light-sector', 'live-aurora'],
  '0.23': ['desk-calc', 'desk-label', 'pond-waterfall', 'mirror-pond', 'ui-range', 'ui-select', 'ui-date', 'face-grump', 'face-bobble', 'mo-voice', 'lv-stack', 'lv-lander', 'chart-sankey', 'pond-maple', 'pond-maple-mono', 'desk-typewriter'],
  '0.24': ['pond-flow'],
  '0.31': ['world-stars', 'mat-ferro', 'optics-darkroom'],
  '0.32': ['frames-snow'],
}
/** Cards each release reworked on screen (their goldens moved in a board refinement PR). */
export const UPDATED: Readonly<Record<string, readonly string[]>> = {
  '0.19': [
    'camera', 'departures', 'line-map', 'service', 'ev-charge', 'codex-usage', 'mini-game', 'vision-camera',
    'ride', 'henry-bear', 'design-review', 'memo', 'system-menu', 'notifications', 'apps', 'ir-ripple', 'ir-dial',
    'cinema-sundown', 'light-torch', 'light-orb', 'light-on-air', 'light-gloss', 'light-emissive', 'light-metal', 'light-fabric',
    'lv-scores', 'lock-notify', 'lock-idle', 'mirror-shadow', 'gpu-plasma', 'gpu-starfield', 'phys-splash', 'phys-flag',
    'phys-jelly', 'phys-pit', 'scope-wave', 'scope-spectrum', 'scope-mic', 'heal-xray', 'pond-koi', 'pond-fireflies',
    'pond-murmur', 'pond-marble', 'fr-julia', 'fr-trap', 'fr-flame', 'sc-twist', 'sc-posts', 'sc-chain', 'kt-flap',
    'kt-melt', 'kt-scramble', 'kt-wave', 'kt-magnet', 'kt-shatter', 'face-calm', 'face-curious', 'face-sleepy', 'mo-pull', 'mo-send',
  ],
  '0.22': ['lv-crest', 'xray-belt', 'kt-crowd', 'phys-flag', 'kt-flap'],
  '0.23': ['light-on-air', 'sq-ascii', 'watch-steps', 'watch-faces'],
  '0.25': ['pond-flow'],
}
