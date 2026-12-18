/** C10 browser probe (scripts/c10-browser.ts): the `?` help sheet: every registry row, the Pro switch and what Pro shows in the palette (#35). */
import { SHELL_KEYS, SHORTCUTS, URL_PARAMS } from '../../src/site/shortcuts'
import { sleep, js, check, shot, waitFor, text, key, typeText, press, open } from './shared'

// ── the ? help sheet and the Pro switch (#35)
export async function help(): Promise<void> {
  await open('?board=henry'); await sleep(1200)
  await js(`(localStorage.removeItem('dot480:pro'), 1)`)
  const sheet = 'dialog.help-sheet', sw = `${sheet} .tool-pro[role=switch]`
  await key('?', 8)
  check('? opens the help sheet, focus inside it', await waitFor(`!!document.querySelector('${sheet}[open]') && document.querySelector('${sheet}').contains(document.activeElement)`, 4000))
  const listed = await js(`[...document.querySelectorAll('${sheet} .about-keys dd')].map(d => d.textContent)`) as string[]
  const missing = [...SHORTCUTS, ...SHELL_KEYS, ...URL_PARAMS].filter(r => !listed.includes(r.does)).map(r => r.keys)
  check('the help sheet lists every key and URL in the registry (src/site/shortcuts.ts)', listed.length > 0 && !missing.length, missing.length ? `missing ${missing.join(', ')}` : `${listed.length} rows`)
  check('the Pro switch starts off', (await js(`document.querySelector('${sw}')?.getAttribute('aria-checked')`)) === 'false')
  await js(`(document.querySelector('${sw}').focus(), 1)`); await key(' ')
  check('Space on the Pro switch turns Pro on and stores it; the sheet stays open',
    await waitFor(`document.querySelector('${sw}')?.getAttribute('aria-checked') === 'true' && localStorage.getItem('dot480:pro') === 'on'`, 2000), String(await js(`localStorage.getItem('dot480:pro')`)))
  await shot('07-help-pro')
  await key('Escape')
  check('Escape closes the help sheet', await waitFor(`!document.querySelector('${sheet}')`, 2000))
  const rows = () => js(`[...document.querySelectorAll('.pal-item .pal-text')].map(t => t.textContent)`) as Promise<string[]>
  const search = async (q: string) => { await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText(q) }
  await search('renderer')
  check('Pro: the palette lists the renderer rows', (await rows()).some(t => /^Renderer:/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await key('Escape'); await search('queen')
  check('Pro: a card row shows its raw id', await waitFor(`(document.querySelector('.pal-item--sel')?.textContent ?? '').includes('lv-queen')`, 8000), await text('.pal-item--sel'))
  await key('Escape')
  // the dock's help button opens the same sheet; the switch turns Pro back off
  await js(`(document.querySelector('.pal-dock .dock-help').click(), 1)`)
  check('the dock help button opens the help sheet', await waitFor(`!!document.querySelector('${sheet}[open]')`, 4000))
  await js(`(document.querySelector('${sw}').click(), 1)`)
  check('the Pro switch turns Pro off', await waitFor(`document.querySelector('${sw}')?.getAttribute('aria-checked') === 'false' && localStorage.getItem('dot480:pro') === null`, 2000))
  await key('Escape'); await search('renderer')
  check('Pro off: the palette hides the renderer rows again', !(await rows()).some(t => /^Renderer:/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await key('Escape')
  // #726: a tap on the empty space above the panel closes the sheet
  await js(`(document.querySelector('.pal-dock .dock-help').click(), 1)`)
  await waitFor(`(() => { const d = document.querySelector('${sheet}.sheet--ready'); return !!d && d.scrollTop >= d.scrollHeight - d.clientHeight - 2 })()`, 4000)
  const restAt = await js(`(() => { const r = document.querySelector('${sheet} .sheet-panel').getBoundingClientRect(); return { x: Math.round(innerWidth / 2), y: Math.max(4, Math.round(r.top / 2)) } })()`) as { x: number; y: number }
  const restHit = await js(`document.elementFromPoint(${restAt.x}, ${restAt.y})?.className ?? ''`) as string
  await press(restAt.x, restAt.y)
  check('a tap above the help panel closes the sheet (#726)', await waitFor(`!document.querySelector('${sheet}')`, 2000), `tapped ${restHit} at ${restAt.x},${restAt.y}`)
  // #726: Back pressed while help is still opening closes it, and the page stays. Back goes in once React has rendered
  // the sheet (its microtask) but before the first frame, the window where a deferred history entry was still missing
  await sleep(300)
  const opening = await js(`(async () => {
    window.__c10Stay = 1
    document.querySelector('.pal-dock .dock-help').click()
    // one timer turn: after React's render and effects, still ahead of the timer a deferred entry queues in the first frame
    await new Promise(r => setTimeout(r, 0))
    const shown = !!document.querySelector('${sheet}')
    history.back()
    return shown
  })()`).catch(() => false)
  await sleep(600)
  const stayed = await js(`window.__c10Stay === 1 && !document.querySelector('${sheet}')`).catch(() => false)
  check('Back right after opening help closes it and stays on the page (#726)', opening === true && stayed === true, `sheet rendered before Back: ${opening}, ${String(await js('location.href').catch(() => '?'))}`)
}
