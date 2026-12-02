/**
 * Keyboard hints for the platform (#411): ⌘ on a Mac, iPhone or iPad, Ctrl everywhere else, and the words a screen
 * reader should say for a keycap ("⇧X" is "Shift X", not "upwards white arrow X"). Hints are written once with Ctrl;
 * `forPlatform` swaps in ⌘ on Apple. The handlers already take either key (`e.ctrlKey || e.metaKey`).
 * Plain TypeScript, no dependency. Lazy: only the command layer, ABOUT and MAKE import it (never first load).
 * Checked by scripts/verify/keys.ts with a faked `navigator`.
 */

/** The parts of `navigator` read here (a test passes its own). */
export interface KeyNav { userAgentData?: { platform?: string }; userAgent?: string }

const current = (): KeyNav | undefined => (globalThis as { navigator?: KeyNav }).navigator

/** A Mac, iPhone or iPad: `navigator.userAgentData.platform` where the browser has it, else the user agent. An iPad
 *  that asks for desktop sites says "Macintosh", which still counts. */
export function isApple(nav: KeyNav | undefined = current()): boolean {
  return /mac|iphone|ipad|ipod/i.test(nav?.userAgentData?.platform || nav?.userAgent || '')
}

/** The modifier this platform's shortcuts use: ⌘ on Apple, Ctrl elsewhere. */
export const modKey = (nav: KeyNav | undefined = current()): '⌘' | 'Ctrl' => (isApple(nav) ? '⌘' : 'Ctrl')

/** What may follow a modifier written as one keycap: a symbol, one letter or digit, a named key, or Shift+. */
const KEY_NEXT = /^(?:[^\sa-zA-Z]|[A-Z0-9](?![a-z])|(?:Enter|Tab|Space|Esc|Delete)\b|Shift\+)/

/** A hint written the Windows way (Ctrl and Shift in words: "Ctrl K", "Ctrl+Shift+L", "Shift+X"), for this platform.
 *  Elsewhere it stays as written, which screen readers say as words. On Apple each Ctrl becomes ⌘ and each Shift+ before a
 *  key becomes ⇧, joined to the key ("Ctrl+Shift+L" → "⌘⇧L", "Ctrl K" → "⌘K", "Shift+X" → "⇧X"); VoiceOver says
 *  those signs as words. Elsewhere in a phrase they stay readable: "Ctrl-drag" → "⌘-drag", "Shift-click" as is. */
export function forPlatform(hint: string, nav: KeyNav | undefined = current()): string {
  if (!isApple(nav)) return hint
  return hint.replace(/(Ctrl|Shift)([+ ]?)/g, (all: string, key: string, sep: string, at: number) => {
    const joins = (key === 'Ctrl' ? sep : sep === '+') && KEY_NEXT.test(hint.slice(at + all.length))
    return key === 'Ctrl' ? (joins ? '⌘' : `⌘${sep}`) : joins ? '⇧' : all
  })
}

const SYMBOLS: Record<string, string> = {
  '⌘': 'Command', '⇧': 'Shift', '⌥': 'Option', '⌃': 'Control', '↑': 'Up', '↓': 'Down', '←': 'Left', '→': 'Right',
  '↵': 'Enter', '−': 'Minus', '`': 'Backtick', '?': 'Question mark', '[': 'Left bracket', ']': 'Right bracket',
  '×': 'times', '/': 'or', '·': ',',
}
const NAMES: Record<string, string> = {
  ctrl: 'Control', cmd: 'Command', esc: 'Escape', del: 'Delete', pgup: 'Page up', pgdn: 'Page down', tab: 'Tab',
  enter: 'Enter', space: 'Space', shift: 'Shift', alt: 'Alt', home: 'Home', end: 'End',
}

/** Words for a keycap, for an `aria-label` or a screen-reader-only twin: "⌘K" → "Command K", "← →" → "Left Right",
 *  "↑↑↓↓←→←→BA" → "Up Up Down Down Left Right Left Right B A", "Ctrl+⇧Z / Ctrl+Y" → "Control Shift Z or Control Y".
 *  A + or - joining keys is dropped; a + before a space or the end is the key "Plus" ("Ctrl + /", "⌘+ / ⌘−"). */
export function keyWords(keys: string): string {
  const out: string[] = []
  for (const [t, plus] of keys.matchAll(/F\d{1,2}\b|[A-Za-z]+|\d+|(\+)(?=\s|$)|\S/g)) {
    if (plus) out.push('Plus')
    else if (t === '+' || t === '-') continue
    else if (SYMBOLS[t]) out.push(SYMBOLS[t])
    else if (NAMES[t.toLowerCase()]) out.push(NAMES[t.toLowerCase()])
    else if (/^[A-Z]{2,3}$/.test(t)) out.push(...t) // a run of single keys: "BA" is B then A
    else out.push(t)
  }
  return out.join(' ').replace(/ ([,:;)])/g, '$1').replace(/\( /g, '(')
}
