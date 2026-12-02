/**
 * Every keyboard shortcut and URL parameter, in one list: ABOUT and the `?` help sheet show it (`keySections`, #35,
 * docs/UX-PLAN.md §5.5) and the dot shell's `help keys` reads `SHELL_KEYS`. Keys live in `components/palette/CommandLayer.tsx`,
 * URL views in `./views.ts`, release flags in `./flags.ts` (the X rows only show while the `xray` flag is on).
 * Lazy: only ABOUT, the help sheet and the dot shell import it. Keys are written the Windows way and shown for the platform through
 * `forPlatform` (./keys.ts: ⌘K on Apple, Ctrl K elsewhere).
 */
import { flag } from './flags'
import { forPlatform } from './keys'

export interface Shortcut { keys: string; does: string }

export const SHORTCUTS: readonly Shortcut[] = [
  { keys: forPlatform('Ctrl K'), does: 'command palette: boards, cards, views, actions' },
  { keys: '`', does: 'dot shell (type help)' },
  { keys: '?', does: 'this help: every key and link, and the Pro switch' },
  ...(flag('xray') ? [{ keys: 'X', does: 'X-ray the card under the pointer' }, { keys: forPlatform('Shift+X'), does: 'X-ray every card' }] : []),
  { keys: 'hold T', does: 'time machine: freeze the board, move the pointer to scrub' },
  { keys: '← →', does: 'while frozen: step a frame (Shift for a second)' },
  { keys: 'Space', does: 'while frozen: resume the clock' },
  { keys: '↑↑↓↓←→←→BA', does: 'you know' },
]

/** Keys inside the dot shell (its footer and `help keys` read these; its commands are in `help`). */
export const SHELL_KEYS: readonly Shortcut[] = [
  { keys: 'Tab', does: 'complete a command, board, view, card or word' },
  { keys: '↑ ↓', does: 'history (kept for this tab); the line you were typing comes back' },
  { keys: 'Ctrl-C', does: 'cancel the line, or stop the running command (copies when text is selected)' },
  { keys: 'Ctrl-U', does: 'clear the line before the cursor' },
  { keys: 'Ctrl-L', does: 'clear the screen' },
  { keys: 'PgUp PgDn', does: 'scroll back through the output' },
  { keys: 'Esc', does: 'close the shell' },
]

export const URL_PARAMS: readonly Shortcut[] = [
  { keys: '/<board>/', does: 'open a board (the first board is /)' },
  { keys: '?make=tune|compose|code|draw', does: 'open MAKE in a mode' },
  { keys: '?make=code&p=…', does: 'a shared field program' },
  { keys: '/about/', does: 'the about page: credits, keys and the changelog' },
  { keys: '/widget/<id>/', does: 'one card on its own page (also /<short id>)' },
  { keys: '?skin=nixie|vfd|crt', does: 'display skin' },
  { keys: '?tab=…, ?board=…', does: 'old links: still open the view they named' },
]

export interface KeySection { title: string; rows: readonly Shortcut[]; /** Keyboard keys, said as words (KeyWords); URL rows are read as written. */ spoken: boolean }

/** The tables ABOUT and the `?` sheet show, in order. Without MAKE (its flag) the `?make` rows drop out. */
export const keySections = (make: boolean): readonly KeySection[] => [
  { title: 'KEYBOARD', rows: SHORTCUTS, spoken: true },
  { title: 'URL', rows: make ? URL_PARAMS : URL_PARAMS.filter(r => !r.keys.startsWith('?make')), spoken: false },
  { title: 'DOT SHELL (TYPE HELP)', rows: SHELL_KEYS, spoken: true },
]
