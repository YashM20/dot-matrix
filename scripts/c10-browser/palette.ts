/** C10 browser probe (scripts/c10-browser.ts): the ⌘K palette: groups, arrows, axe, search, actions, the hovered card and a cold open. */
import { readFileSync } from 'node:fs'
import { sleep, ws, cdp, js, check, shot, waitFor, count, text, key, typeText, move, press, centre, cardPoint, open } from './shared'

// ── ⌘K palette
export async function palette(): Promise<void> {
  if (!(await js(`!!document.querySelector('.shell')`))) { await open('?board=henry'); await sleep(800) }
  const reopen = async () => { await key('Escape'); await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 2000) }
  const rows = () => js(`[...document.querySelectorAll('.pal-item .pal-text')].map(t => t.textContent)`) as Promise<string[]>
  await key('k', 2)
  check('Ctrl-K opens the palette, focus in the combobox', await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 2000))
  // #41: boards and places come first on a mouse too; renderer, worker and fps rows only in Pro; one label for the essay;
  // the dock has no shell button, so the palette must still offer the shell
  // #724: the categories head the list, the boards follow
  const heads0 = await js(`[...document.querySelectorAll('.pal-head')].slice(0, 2).map(h => h.textContent).join(' / ')`) as string
  check('palette opens on the categories, then the boards (every pointer)', heads0 === 'Categories / Boards', heads0)
  // #682: a heading names each group (the empty query lists 60 rows: the boards, then the pages), each option has one name (its visitor label), counts are quiet text, no grab
  // handle on a desktop, and the arrows still move the active row across the groups
  const shape = await js(`(() => {
    const out = [], list = document.querySelector('.pal [role=listbox]'), groups = [...list.querySelectorAll('[role=group]')]
    const heads = groups.map(g => document.getElementById(g.getAttribute('aria-labelledby'))?.textContent ?? '')
    if (groups.length < 2 || heads.some(h => !h) || new Set(heads).size !== heads.length) out.push('groups ' + heads.join('/'))
    for (const o of list.querySelectorAll('[role=option]:not(.pal-empty)')) {
      const names = o.querySelectorAll('.pal-text'), name = names[0]?.textContent ?? ''
      // the name is the row's text: everything else in it is aria-hidden (and describes it)
      const extra = [...o.children].flatMap(c => c.classList.contains('pal-main') ? [...c.children] : [c]).filter(c => c !== names[0] && c.getAttribute('aria-hidden') !== 'true')
      if (names.length !== 1 || extra.length || !o.closest('[role=group]')) out.push('name ' + o.id)
      else if (/ · /.test(name) && o.closest('[role=group]') === groups[0]) out.push('two names: ' + name)
    }
    if (list.querySelector('.pal-group, .pal-meta kbd, kbd.pal-meta')) out.push('a type column or a count keycap')
    if (getComputedStyle(document.querySelector('.pal-grab')).display !== 'none') out.push('grab handle shown')
    return out.join('; ')
  })()`) as string
  check('palette: a heading per group, one name per option, no type column, no desktop grab handle (#682)', !shape, shape)
  const active = () => js(`(() => { const id = document.activeElement?.getAttribute('aria-activedescendant'); const o = id && document.getElementById(id); return o?.getAttribute('aria-selected') === 'true' && o.classList.contains('pal-item--sel') ? [...document.querySelectorAll('.pal [role=option]')].indexOf(o) : -1 })()`) as Promise<number>
  const a0 = await active(); await key('ArrowDown'); const a1 = await active(); await key('ArrowUp'); const a2 = await active()
  check('palette: ↓ and ↑ move the active row (aria-activedescendant, aria-selected)', a0 === 0 && a1 === 1 && a2 === 0, `${a0} → ${a1} → ${a2}`)
  // past the boards into the next group: the active row crosses the heading
  await key('PageDown'); for (let i = 0; i < 6 && (await js(`document.querySelector('.pal-item--sel')?.closest('[role=group]') === document.querySelector('.pal [role=group]')`)); i++) await key('PageDown')
  check('palette: the arrows cross from one group into the next', !(await js(`document.querySelector('.pal-item--sel')?.closest('[role=group]') === document.querySelector('.pal [role=group]')`)), await text('.pal-item--sel .pal-text'))
  // axe on the open palette only (the page behind is inert): serious or critical findings fail
  await cdp('Runtime.evaluate', { expression: readFileSync('node_modules/axe-core/axe.min.js', 'utf8') })
  const axe = await js(`axe.run(document.querySelector('.pal-backdrop'), { resultTypes: ['violations'], runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'] } })
    .then(r => r.violations.filter(v => v.impact === 'serious' || v.impact === 'critical').map(v => v.id + ' (' + v.nodes.slice(0, 2).map(n => n.target.join(' ')).join(', ') + ')').join('; '))`) as string
  check('palette: axe finds nothing serious or critical in the open menu', !axe, axe)
  await shot('05-palette-groups')
  // #726: an arrow pressed before the full list has mounted (the first frame shows one row) still moves the active row.
  // Ctrl K and the arrow go in one page turn, so the arrow lands while only that first row is in
  await key('Escape')
  const early = await js(`(async () => {
    const down = (key, mods = {}) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))
    down('k', { ctrlKey: true })
    for (let i = 0; i < 4; i++) await Promise.resolve()
    if (document.activeElement !== document.querySelector('.pal input')) return 'the input has no focus'
    const firstFrame = !document.querySelector('.pal-foot')
    down('ArrowDown')
    return firstFrame ? 'first frame' : 'the full list was already in'
  })()`) as string
  await sleep(300)
  const earlyRow = await active()
  check('palette: ArrowDown pressed before the full list mounts moves to the second row (#726)', early === 'first frame' && earlyRow === 1, `${early}, active row ${earlyRow}`)
  await reopen()
  await typeText('renderer')
  check('palette lists no renderer, worker or fps rows outside Pro', !(await rows()).some(t => /^Renderer:|fps meter/.test(t)), (await rows()).slice(0, 4).join(' | '))
  await reopen(); await typeText('essay')
  check('palette: "essay" ranks HOW IT WORKS first', (await text('.pal-item--sel .pal-text')) === 'HOW IT WORKS', await text('.pal-item--sel .pal-text'))
  await reopen(); await typeText('shell')
  check('palette offers the dot shell; the dock has no shell button', /Open the dot shell/.test(await text('.pal-item--sel')) && !(await js(`[...document.querySelectorAll('.pal-dock button')].some(b => b.textContent === '>_')`)), await text('.pal-item--sel'))
  await reopen()
  await typeText('queen')
  // cards join the search once the lazy board chunks load
  // the raw id is searchable, but the row shows it only in Pro (#35): the queen is Level 07 on LEVELS
  await waitFor(`(document.querySelector('.pal-item--sel')?.textContent ?? '').includes('Level 07')`, 8000)
  const first = await text('.pal-item--sel'), aria = await js(`(() => { const i = document.activeElement; return i.getAttribute('aria-activedescendant') === document.querySelector('[role=option][aria-selected=true]')?.id && i.getAttribute('aria-expanded') === 'true' && !!document.getElementById(i.getAttribute('aria-controls')) })()`)
  check('palette fuzzy-finds a card by its id, shown without the id outside Pro; ARIA combobox wiring holds', /Level 07/.test(first) && !/lv-queen/.test(first) && aria, first)
  await shot('05-palette')
  await open('?board=henry'); await sleep(1200)
  // a fresh page: wait for the palette input to take focus before typing (the layer and its panels load lazily)
  await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('levels')
  await key('ArrowDown'); await key('ArrowUp')
  const pick = `${await text('.pal-item--sel')} (query "${await js(`document.querySelector('.pal input')?.value ?? ''`)}")`
  await key('Enter')
  const opened = await waitFor(`document.querySelector('.board-tabs .selected')?.textContent === 'LEVELS'`, 4000)
  check('palette search + Enter opens a board', opened && (await count('.pal')) === 0, pick)
  await key('k', 2); await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('xray every')
  await waitFor(`/x-ray/i.test(document.querySelector('.pal-item--sel')?.textContent ?? '')`, 4000)
  await key('Enter')
  check('palette action toggles x-ray', await waitFor(`document.querySelectorAll('.xr-overlay').length > 0`, 5000))
  await key('x', 8); await waitFor(`document.querySelectorAll('.xr-overlay').length === 0`, 4000)

  // #726: the command button keeps the hovered card, as Ctrl K does: its copy-link row is listed
  const hoverId = await js(`document.querySelector('.board-view [data-card-id]')?.dataset.cardId ?? ''`) as string
  const over = await cardPoint(`.board-view [data-card-id="${hoverId}"]`)
  await move(over.x, over.y); await sleep(150)
  const cmdBtn = await centre('.pal-dock button[aria-keyshortcuts^="Meta+K"]')
  if (cmdBtn) { await move(cmdBtn.x, cmdBtn.y); await press(cmdBtn.x, cmdBtn.y) }
  await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 4000); await typeText('copy deep link')
  const linkRows = await rows()
  check('palette: opened from the command button, it lists the hovered card\'s own actions (#726)', !!hoverId && linkRows.includes(`Copy deep link to ${hoverId}`), `${hoverId}: ${linkRows.slice(0, 4).join(' | ')}`)
  await key('Escape')

  // #726: a palette opened before its chunk has loaded keeps the typed query when the layer renders again (a toast,
  // TIME). The palette's chunk is held at the network until Ctrl K has opened the menu, so the open is truly cold
  const paused: string[] = []
  const onPause = (e: { data: unknown }) => { const m = JSON.parse(String(e.data)); if (m.method === 'Fetch.requestPaused') paused.push(m.params.requestId) }
  ws.addEventListener('message', onPause)
  await cdp('Network.enable'); await cdp('Network.setCacheDisabled', { cacheDisabled: true })
  await cdp('Fetch.enable', { patterns: [{ urlPattern: '*/assets/Palette-*' }] })
  await open('?board=henry')
  await waitFor(`!!document.querySelector('.pal-dock:not(.dock-ghost)')`, 10000)
  await key('k', 2)
  for (let i = 0; i < 30 && !paused.length; i++) await sleep(100)
  const cold = paused.length > 0 && !(await js(`!!document.querySelector('.pal input')`))
  for (const id of paused.splice(0)) await cdp('Fetch.continueRequest', { requestId: id })
  await cdp('Fetch.disable'); await cdp('Network.setCacheDisabled', { cacheDisabled: false })
  ws.removeEventListener('message', onPause)
  await waitFor(`document.activeElement?.getAttribute('role') === 'combobox'`, 6000); await typeText('lev')
  await js(`(document.querySelector('.pal-dock [aria-keyshortcuts="T"]').click(), 1)`); await sleep(400)
  const kept = await js(`document.querySelector('.pal input')?.value ?? null`) as string | null
  check('palette: typing in a cold-opened palette survives the layer rendering again (#726)', cold && kept === 'lev', `cold=${cold} query=${JSON.stringify(kept)}`)
  await js(`(document.querySelector('.pal-dock [aria-keyshortcuts="T"]').click(), 1)`)
  await key('Escape')
}
