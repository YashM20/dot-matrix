/**
 * T5 picker probe (docs/LAYOUT-THEME-PLAN.md §5 T5 gate: "touch probe for the sheet; reduced-motion probe"), headless
 * Chrome over CDP (Node's built-in WebSocket, no deps). Serves `dist/` itself on port 4381 (the production CSP and
 * page rewrites from `vercel.json`, like `theme-boot.ts`) and checks:
 *  - desktop (1280 × 800, a mouse): THEME opens on 100 ms of hover intent (not before, focus stays put) and closes
 *    150 ms after the mouse leaves; hovering a swatch or a scheme previews it on the popover only; a click switches
 *    the page through one view transition whose wipe starts at the pressed swatch, persists, and cleans up; the
 *    keyboard opens it on the current scheme, arrows pick, Escape returns focus;
 *  - the share-link opt-in: "Copy deep link" carries `?theme=` only when it is on;
 *  - CONTRAST: MORE (issue #34): the switch sets `data-contrast`, gives the roles of the OS `prefers-contrast: more`
 *    (and shows ON · SYSTEM, locked, under it), persists, rides in shared links; a custom hue's link carries
 *    `?scheme=` + `?hue=` and opens as the same theme in a fresh profile;
 *  - ⌘K: "Theme: system / light / dark", "Accent: <name>" and "Accent: next" replace the raw theme ids;
 *  - URL params: `?theme=` / `?scheme=` + `?accent=` apply and aren't stored; a pick drops them from the URL;
 *  - reduced motion (the OS setting, and the palette's override): a pick is instant, with no view transition; the
 *    override wins over the OS both ways (#351): `<html data-motion>` and a card's CSS border fade follow it, and
 *    "off" under an OS reduce brings the view transition back; "on" survives a reload (`dot480:motion`) and
 *    "system" removes the key;
 *  - touch (390 × 844, touch emulation): TOOLS › THEME has 44 px targets, no overflow, and taps switch scheme and
 *    accent with the sheet staying open; the header THEME button is hidden;
 *  - CARD SIZE: the popover's labelled radio group (LARGE checked by default, one tab stop), a click reflows the
 *    components board (3 → 4 a row at 1280) without re-mounting a card and stores it, arrows pick, a reload keeps
 *    it, ⌘K "Card size: large" runs; on a phone TOOLS › DISPLAY › COMPACT puts 2 a row.
 *  - the header's dotted pills at load: no border and no ring until the idle command layer rings them, then the ring
 *    fades in (at once under reduced motion); a pressed phone tab glyph sinks to .94.
 * Captures to look at go to `.snapshots/t5/` (the popover previewing, an accent and a scheme wipe held at 20% and 45%, the phone sheet,
 * the dotted pills up close as `ring-*` and at load as `arrive-*`).
 * Needs a build: `npx vite build`, then `npx tsx scripts/site/theme-picker.ts`. Chrome: $CHROME or the usual paths.
 * The harness is theme-picker-kit.ts; the sections run in this order from theme-picker-desktop.ts, -motion.ts,
 * -custom.ts, -touch.ts and -rings.ts.
 */
import { check, close, errors, report } from './theme-picker-kit'
import { desktopChecks } from './theme-picker-desktop'
import { motionChecks } from './theme-picker-motion'
import { customHueChecks } from './theme-picker-custom'
import { cardSizeChecks, touchChecks } from './theme-picker-touch'
import { ringArrival, ringCloseUps } from './theme-picker-rings'

try {
  const btn = await desktopChecks()
  await motionChecks(btn)
  await customHueChecks(btn)
  await cardSizeChecks(btn)
  await touchChecks()
  await ringCloseUps()
  await ringArrival()
  check('no page errors', errors.length === 0, errors.join(' | '))
} finally {
  await close()
}
report()
