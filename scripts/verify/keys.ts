/**
 * Keyboard hints (#411): `isApple`, `modKey`, `forPlatform` and `keyWords` (src/site/keys.ts) with a faked
 * `navigator` for a Mac, Windows, an iPad (both ways it reports itself), an iPhone and Android, and the words a screen
 * reader gets for every keycap ABOUT lists. On its own: `pnpm exec tsx scripts/verify/keys.ts`.
 */
import { forPlatform, isApple, keyWords, modKey, type KeyNav } from '../../src/site/keys'
import { checker, type Assert } from '../lib/check'

const NAVS: Record<string, { nav: KeyNav; apple: boolean }> = {
  mac: { nav: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' }, apple: true },
  'mac (client hints)': { nav: { userAgentData: { platform: 'macOS' }, userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/140.0.0.0' }, apple: true },
  windows: { nav: { userAgentData: { platform: 'Windows' }, userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0' }, apple: false },
  'windows (no client hints)': { nav: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:140.0) Gecko/20100101 Firefox/140.0' }, apple: false },
  ipad: { nav: { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }, apple: true },
  'ipad (desktop site)': { nav: { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15' }, apple: true },
  iphone: { nav: { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148' }, apple: true },
  android: { nav: { userAgentData: { platform: 'Android' }, userAgent: 'Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/140.0.0.0 Mobile' }, apple: false },
  linux: { nav: { userAgentData: { platform: 'Linux' }, userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0.0.0' }, apple: false },
  'no navigator': { nav: {}, apple: false },
}

/** Hints as the site writes them, and what an Apple device shows (elsewhere they stay as written). */
const APPLE: [string, string][] = [
  ['Ctrl K', '⌘K'], ['Shift+X', '⇧X'], ['Ctrl+Shift+L', '⌘⇧L'], ['Ctrl+Z · Ctrl+Shift+Z / Ctrl+Y', '⌘Z · ⌘⇧Z / ⌘Y'],
  ['Ctrl-drag on a frame', '⌘-drag on a frame'], ['Ctrl + / Ctrl − · wheel', '⌘+ / ⌘− · wheel'], ['zoom (Ctrl+wheel or pinch zooms)', 'zoom (⌘+wheel or pinch zooms)'],
  ['drag (hold Ctrl: no snapping)', 'drag (hold ⌘: no snapping)'], ['Shift-click · drag', 'Shift-click · drag'], ['Enter / Shift+Enter', 'Enter / ⇧Enter'],
  ['Alt+Shift+H', 'Alt+⇧H'], ['Ctrl+] / Ctrl+[', '⌘] / ⌘['], ['Shift+1', '⇧1'], ['arrows (Shift: ×10)', 'arrows (Shift: ×10)'], ['Undo (Ctrl+Z)', 'Undo (⌘Z)'],
]

/** Keycaps and the words a screen reader should hear. */
const WORDS: [string, string][] = [
  ['⌘K', 'Command K'], ['Ctrl K', 'Control K'], ['⇧X', 'Shift X'], ['Shift+X', 'Shift X'], ['← →', 'Left Right'], ['↑ ↓', 'Up Down'],
  ['↑↑↓↓←→←→BA', 'Up Up Down Down Left Right Left Right B A'], ['`', 'Backtick'], ['Ctrl-C', 'Control C'], ['PgUp PgDn', 'Page up Page down'],
  ['Esc', 'Escape'], ['Tab', 'Tab'], ['Space', 'Space'], ['hold T', 'hold T'], ['X', 'X'], ['⌘⇧L', 'Command Shift L'],
  ['Ctrl+Z · Ctrl+Shift+Z / Ctrl+Y', 'Control Z, Control Shift Z or Control Y'], ['Ctrl + / Ctrl −', 'Control Plus or Control Minus'],
  ['⌘+ / ⌘−', 'Command Plus or Command Minus'], ['[ ]', 'Left bracket Right bracket'], ['I · Alt-click (draw)', 'I, Alt click (draw)'], ['F2', 'F2'],
]

export function keyChecks(assert: Assert) {
  const platform = Object.entries(NAVS).filter(([, c]) => isApple(c.nav) !== c.apple).map(([n]) => n)
  assert('keys: isApple is true on a Mac, an iPad (either way it reports) and an iPhone; false on Windows, Android, Linux and with no navigator',
    !platform.length, platform.join(', '))
  const mods = Object.entries(NAVS).filter(([, c]) => modKey(c.nav) !== (c.apple ? '⌘' : 'Ctrl')).map(([n]) => n)
  assert('keys: modKey is ⌘ on Apple, Ctrl elsewhere', !mods.length, mods.join(', '))

  const mac = NAVS.mac.nav, win = NAVS.windows.nav
  const apple = APPLE.filter(([h, want]) => forPlatform(h, mac) !== want).map(([h, want]) => `${h} → ${forPlatform(h, mac)} (want ${want})`)
  const other = APPLE.filter(([h]) => forPlatform(h, win) !== h || forPlatform(h, NAVS.android.nav) !== h).map(([h]) => h)
  assert('keys: forPlatform swaps Ctrl for ⌘ and Shift+ for ⇧ on Apple, joined to the key; Windows and Android keep the hint as written',
    !apple.length && !other.length, [...apple, ...other.map(h => `changed off Apple: ${h}`)].join('; '))

  const g = globalThis as { navigator?: unknown }, keep = Object.getOwnPropertyDescriptor(g, 'navigator')
  let fromGlobal = ''
  try {
    Object.defineProperty(g, 'navigator', { value: NAVS.ipad.nav, configurable: true, writable: true })
    fromGlobal = `${modKey()} ${forPlatform('Ctrl K')}`
    Object.defineProperty(g, 'navigator', { value: NAVS.windows.nav, configurable: true, writable: true })
    fromGlobal += ` | ${modKey()} ${forPlatform('Ctrl K')}`
  } finally { if (keep) Object.defineProperty(g, 'navigator', keep); else delete g.navigator }
  assert('keys: with no argument they read the page\'s navigator (iPad: ⌘K, Windows: Ctrl K)', fromGlobal === '⌘ ⌘K | Ctrl Ctrl K', fromGlobal)

  const words = WORDS.filter(([k, want]) => keyWords(k) !== want).map(([k, want]) => `${k} → "${keyWords(k)}" (want "${want}")`)
  assert('keys: keyWords gives screen readers words for symbols ("⇧X" → "Shift X", "← →" → "Left Right", the code as single keys)', !words.length, words.join('; '))
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify/keys.ts')) {
  const { assert, done } = checker('keys')
  keyChecks(assert)
  done('keys: all checks passed')
}
