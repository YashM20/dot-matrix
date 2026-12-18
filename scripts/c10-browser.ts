/**
 * C10 (the explorable layer) in headless Chrome over CDP (Node's built-in WebSocket, no deps):
 * X-ray on three boards (hover tooltip, inspector, solo/mute, pixels unchanged once off), per-card X,
 * the time machine (T, scrub, Space; a window blur ends a held T), SHARE on the card page (a cancelled press leaves no PNG), the ⌘K palette (search + open),
 * the `?` help sheet (every registry row, the Pro switch and what it shows in the palette, #35), the dot shell (help, ls, xray,
 * t, open, Tab completion, history across reopening, Ctrl+C / Ctrl+U, did-you-mean, the output log, focus back),
 * remix in DOTS and the Konami boss. Screenshots in `.snapshots/c10/`. X-ray is behind the `xray` flag
 * (src/site/flags.ts, off by default; flags come from localStorage, never the URL), so every page opens with `xray`
 * saved on, except the `flagsoff` section, which
 * checks that with the flag off there is no X-ray control (dock, cards, widget page pill and menu), X does nothing, the
 * palette has no X-ray action, the shell answers `xray` with "command not found", the intro line never names X-ray and
 * the overlay and inspector styles never load.
 *   pnpm dev --port 5201 (or `vite build` + `vite preview`), then `npx tsx scripts/c10-browser.ts [baseUrl]`
 *   "OPEN IN CODE" lands in the editor's CODE inspector (`.dw-code textarea`); "OPEN IN COMPOSE" adds a frame.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { startChrome } from './lib/chrome'
import { addFailure, cdp, check, connect, failures, logs, shot, sleep, ws } from './c10-browser/shared'
import { card, holdt, time, xray } from './c10-browser/xray'
import { share } from './c10-browser/share'
import { palette } from './c10-browser/palette'
import { help } from './c10-browser/help'
import { shell } from './c10-browser/shell'
import { konami, remix } from './c10-browser/remix'
import { flagsoff } from './c10-browser/flagsoff'

const base = process.argv[2] ?? 'http://localhost:5201/'
const out = join('.snapshots', 'c10')
mkdirSync(out, { recursive: true })
const chrome = [process.env.CHROME, 'C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(p => p && existsSync(p))
if (!chrome) { console.log('no Chrome found (set $CHROME): skipped'); process.exit(0) }
const { proc, port, profile } = await startChrome(chrome, ['--no-first-run', '--no-default-browser-check', '--hide-scrollbars', '--window-size=1440,1100', 'about:blank'], 'dot-c10-')
await connect(base, out, proc, port)
/** `C10_ONLY=time,shell` runs just those sections. */
const only = process.env.C10_ONLY?.split(',')
const run = (name: string) => !only || only.includes(name)

try {
  await cdp('Page.enable'); await cdp('Runtime.enable')
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false })
  await cdp('Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin: new URL(base).origin }).catch(() => null)

  // the sections, in this order (each one's module in scripts/c10-browser/)
  if (run('xray')) await xray()
  if (run('card')) await card()
  if (run('time')) await time()
  if (run('holdt')) await holdt()
  if (run('share')) await share()
  if (run('palette')) await palette()
  if (run('help')) await help()
  if (run('shell')) await shell()
  if (run('remix')) await remix()
  if (run('flagsoff')) await flagsoff()
  if (run('konami')) await konami()
  const errs = logs.filter(l => !/favicon|ERR_|net::|403|font/i.test(l))
  check('no console errors or exceptions', !errs.length, errs.slice(0, 3).join(' | '))
} catch (e) {
  addFailure()
  console.log('✗ run aborted:', (e as Error).message)
  await shot('99-aborted').catch(() => null)
} finally {
  ws.close(); proc.kill()
  await sleep(300)
  try { rmSync(profile, { recursive: true, force: true }) } catch { /* chrome may still hold it */ }
}
console.log(failures ? `\n${failures} check(s) failed` : '\nall C10 browser checks pass')
process.exit(failures ? 1 : 0)
