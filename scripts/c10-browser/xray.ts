/** C10 browser probe (scripts/c10-browser.ts): X-ray on three boards, per-card X, the time machine and a held T that a window blur ends. */
import { sleep, logs, cdp, js, check, shot, waitFor, count, text, key, move, cardPoint, cardSig, open } from './shared'

// ── X-ray on three boards
export async function xray(): Promise<void> {
  for (const [i, board, card] of [[1, 'henry', 'settings'], [2, 'levels', 'lv-queen'], [3, 'components', '']] as const) {
    const ok = await open(`?board=${board}`)
    check(`${board}: board opens`, ok, ok ? '' : logs.join(' | '))
    await sleep(1600)
    const cards = await count('.board-view [data-xr-key]')
    const target = card ? `.board-view [data-card-id="${card}"]` : '.board-view [data-xr-key]'
    const before = await cardSig(target)
    await key('x', 8)
    await waitFor(`document.querySelectorAll('.xr-overlay').length >= ${cards}`, 4000)
    check(`${board}: ⇧X x-rays every card`, (await count('.xr-overlay')) === cards, `${await count('.xr-overlay')}/${cards}`)
    // hover a lit dot: walk a few points until the tooltip names a layer
    let tip = ''
    // aim at a lit dot first (the brightest pixel row nearest the middle of the card's canvas), then wander
    const lp = await js(`(() => { const el = document.querySelector(${JSON.stringify(target)}); el.scrollIntoView({ block: 'center' }); const c = el.querySelector('.dot-card-body canvas:not(.xr-grid)'); if (!c) return null; const g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let best = null, bd = 1e9; for (let y = 0; y < c.height; y += 2) for (let x = 0; x < c.width; x += 2) { const i = (y * c.width + x) * 4; if (d[i] + d[i+1] + d[i+2] > 400) { const dd = Math.hypot(x - c.width / 2, y - c.height / 2); if (dd < bd) { bd = dd; best = [x / c.width, y / c.height] } } } if (!best) return null; const b = c.getBoundingClientRect(); return { x: b.left + best[0] * b.width, y: b.top + best[1] * b.height } })()`) as { x: number; y: number } | null
    if (lp) { await move(lp.x, lp.y); await sleep(300); tip = await text(`${target} .xr-tip`) }
    if (!/layer \d/.test(tip)) for (const [fx, fy] of [[.5, .5], [.3, .3], [.5, .2], [.2, .7], [.7, .6], [.1, .05], [.4, .8], [.08, .04], [.15, .05], [.25, .05], [.12, .3], [.12, .5], [.6, .3]]) {
      const p = await cardPoint(target, fx, fy)
      await move(p.x, p.y); await sleep(250)
      tip = await text(`${target} .xr-tip`)
      if (/layer \d/.test(tip)) break
    }
    check(`${board}: hover explains the dot (value → size step, tone, layer)`, /value .*(step|unquantized).*tone .* layer \d/.test(tip), tip.slice(0, 120))
    const hud = await text(`${target} .xr-hud`)
    check(`${board}: HUD shows renderer, fps, dots`, /(SVG|CANVAS|WEBGL)/.test(hud) && /DOTS/.test(hud) && !/^.*\b0 DOTS/.test(hud), hud)
    // U2: the inspector opens on SUMMARY (plain words); LAYERS is one tab behind it
    await waitFor(`!!document.querySelector('.xr-panel .xr-summary')`, 3000)
    check(`${board}: inspector opens on SUMMARY (dots, glossary words)`, /\d dots? on a/.test(await text('.xr-panel .xr-summary')) && (await count('.xr-panel .xr-summary .xr-term')) >= 5)
    // #352: the tabs take arrow keys (→ picks LAYERS, Home goes back), the selected one is the only tab stop, and the
    // panel is named by it
    await js(`document.querySelector('.xr-tabs [role=tab][aria-selected=true]')?.focus(); 1`)
    await key('ArrowRight')
    const tabs = await js(`(() => { const a = document.activeElement, p = document.querySelector('.xr-tabpanel'); return { on: a?.textContent === 'LAYERS' && a.getAttribute('aria-selected') === 'true', stop: document.querySelectorAll('.xr-tabs [tabindex="0"]').length === 1 && a.tabIndex === 0, named: !!a?.id && p?.getAttribute('aria-labelledby') === a.id } })()`) as { on: boolean; stop: boolean; named: boolean }
    await key('Home')
    check(`${board}: inspector tabs: arrows, Home, one tab stop, a named panel`, tabs.on && tabs.stop && tabs.named && (await js(`document.activeElement?.textContent === 'SUMMARY'`)) as boolean, JSON.stringify(tabs))
    await js(`[...document.querySelectorAll('.xr-tabs button')].find(b => b.textContent === 'LAYERS').click()`)
    await waitFor(`!!document.querySelector('.xr-panel .xr-layers li')`, 3000)
    const panel = await text('.xr-panel')
    check(`${board}: inspector lists layers + runtime`, /RENDERER/.test(panel) && (await count('.xr-panel .xr-layers li')) > 0, `${await count('.xr-panel .xr-layers li')} layers${/RENDERER/.test(panel) ? '' : '; no RENDERER in: ' + panel.slice(0, 120)}`)
    await shot(`0${i}-xray-${board}`)
    if (board === 'henry') {
      // solo / mute change the card; un-muting brings the exact frame back
      const muteSig0 = await cardSig(target)
      await js(`document.querySelector('.xr-panel .xr-layers li:last-child button[aria-label^="Solo"]').click()`); await sleep(700)
      const soloSig = await cardSig(target)
      check('solo a layer changes the card', soloSig !== muteSig0, `${muteSig0} → ${soloSig}`)
      await js(`document.querySelector('.xr-panel .xr-layers li:last-child button[aria-label^="Solo"]').click()`); await sleep(900)
      for (const tab of ['DATA', 'DESCRIBE', 'SPEC']) {
        await js(`[...document.querySelectorAll('.xr-tabs button')].find(b => b.textContent === '${tab}').click()`); await sleep(tab === 'SPEC' ? 900 : 200)
        const body = await text('.xr-tabpanel')
        // DATA is a key/value table (a card with two short keys, like settings' bluetooth/sound, is under 20 characters) or the "no data keys" note
        const ok = tab === 'DATA' ? (await count('.xr-tabpanel .xr-data tr')) > 0 || /No data keys/.test(body) : body.length > 20
        check(`inspector ${tab.toLowerCase()} tab has content`, ok, body.slice(0, 80).replace(/\s+/g, ' '))
      }
      await shot('01b-xray-spec')
    }
    await key('x', 8)
    await waitFor(`document.querySelectorAll('.xr-overlay').length === 0`, 3000)
    await sleep(900)
    const after = await cardSig(target)
    check(`${board}: x-ray off leaves no overlay${board === 'henry' ? ' and the same pixels' : ''}`, (await count('.xr-overlay')) === 0 && (board !== 'henry' || after === before), board === 'henry' ? `${before} vs ${after}` : '')
  }
}
// ── per-card X while hovering
export async function card(): Promise<void> {
  await open('?board=metro'); await sleep(1500)
  const p = await cardPoint('.board-view .dot-slot:nth-child(2) > [data-xr-key]')
  await move(p.x, p.y); await sleep(150)
  await key('x')
  // the overlay is a lazy chunk on a fresh page: wait for it
  await waitFor(`document.querySelectorAll('.xr-overlay').length > 0`, 4000)
  check('X on a hovered card x-rays only that card', (await count('.xr-overlay')) === 1 && (await count('.board-view .dot-slot:nth-child(2) > [data-xr-key] .xr-overlay')) === 1, `${await count('.xr-overlay')} overlays`)
  await key('x')
  check('X again turns it off', (await count('.xr-overlay')) === 0)
}
// ── time machine
export async function time(): Promise<void> {
  // main-thread sampling: a seek redraws in the same animation frame (a loaded worker can answer seconds late)
  await open('?board=levels', 'xray,-worker'); await sleep(1500)
  await key('t', 0, 200)
  check('T freezes the clock and shows the time machine', await waitFor(`!!document.querySelector('.xr-time')`, 2000))
  await js(`(() => { const el = document.querySelector('.xr-time input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 5); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  // the seeked frame can land a few hundred ms late on a loaded machine (worker round trip): wait until it settles
  const settled = async (sel: string) => { let prev = await cardSig(sel); for (let i = 0; i < 15; i++) { await sleep(300); const s = await cardSig(sel); if (s === prev) return s; prev = s } return prev }
  const sigA = await settled('.board-view [data-card-id="lv-corridor"]')
  await sleep(1000)
  const sigB = await cardSig('.board-view [data-card-id="lv-corridor"]')
  const tShown = await text('.xr-time-t')
  check('scrubbing sets board time and the frame holds still', /T = 5\.00s/.test(tShown) && sigA === sigB, `${tShown}; frame ${sigA === sigB ? 'still' : 'moving'} ${sigA} ${sigB}`)
  await js(`(() => { const el = document.querySelector('.xr-time input[type=range]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, 9.5); el.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  const sigC = await settled('.board-view [data-card-id="lv-corridor"]')
  check('scrubbing to another t redraws animated cards', sigC !== sigB, `${sigB} → ${sigC}`)
  await shot('04-time-machine')
  await js(`document.activeElement?.blur()`)
  await key(' ')
  check('Space resumes', !(await js(`!!document.querySelector('.xr-time')`)))
}
// ── hold T, then the window loses focus (docs/STATE-MACHINES.md A8.1): T let go in another window sends no keyup
// here, so the blur has to end the hold, or every pointer move keeps scrubbing the frozen clock
export async function holdt(): Promise<void> {
  await open('?board=levels', 'xray,-worker'); await sleep(1200)
  const tKey = { key: 't', code: 'KeyT', windowsVirtualKeyCode: 84 }
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', ...tKey, text: 't' })
  await waitFor(`!!document.querySelector('.xr-time')`, 2000)
  await move(600, 500); await sleep(120)
  const t0 = await text('.xr-time-t')
  await move(800, 500); await sleep(250)
  const held = await text('.xr-time-t')
  check('hold T and move the pointer: it scrubs the clock', held !== t0, `${t0} → ${held}`)
  await js(`(dispatchEvent(new Event('blur')), 1)`)
  await move(600, 500); await sleep(120); await move(1100, 500); await sleep(250)
  const after = await text('.xr-time-t')
  check('hold T, the window loses focus: the pointer no longer scrubs', after === held, `${held} → ${after}`)
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...tKey })
  await js(`document.activeElement?.blur()`)
  await key(' ')
}
