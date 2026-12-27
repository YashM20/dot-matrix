/** The theme picker probe under reduced motion (scripts/site/theme-picker.ts): the OS setting and the ⌘K override. */
import { cdp, check, click, js, key, open, sleep, waitFor, type Box } from './theme-picker-kit'

export async function motionChecks(btn: Box): Promise<void> {
  // ── reduced motion: instant, no transition ──
  await open('/', { reduce: true })
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop [data-accent=phosphor]")', 3000)
  const instant = await js(`(() => { const n = window.__vt.length; document.querySelector('.theme-pop [data-accent=phosphor]').click(); return { now: document.documentElement.dataset.accent, vt: window.__vt.length - n, wipe: document.documentElement.classList.contains('theme-wipe') } })()`) as { now: string; vt: number; wipe: boolean }
  check('reduced motion (OS): the switch is instant, with no view transition', instant.now === 'phosphor' && instant.vt === 0 && !instant.wipe, JSON.stringify(instant))
  const seg = await js(`(() => { const n = window.__vt.length; document.querySelector('.theme-pop .theme-seg [role=radio]:nth-child(2)').click(); return { now: document.documentElement.dataset.scheme, vt: window.__vt.length - n } })()`) as { now: string; vt: number }
  check('reduced motion (OS): a scheme pick is instant too', seg.now === 'light' && seg.vt === 0, JSON.stringify(seg))
  // the ⌘K setting wins over the OS both ways (#351), in JS (the view transition) and in CSS (<html data-motion>,
  // which zeroes a card's border fade under reduce)
  const motionCmd = async (s: 'on' | 'off' | 'system') => {
    await key('k', 'KeyK', 75, 2)
    // the palette focuses its input once it has painted: type after that (ALL keeps the main thread busier on `/`, #315)
    await waitFor('document.activeElement === document.querySelector(".pal input")', 4000)
    await cdp('Input.insertText', { text: `reduced motion: ${s}` })
    // the palette ranks as you type: Enter once the command leads (on `/`, ALL mounts its cards meanwhile, #315)
    check(`⌘K "reduced motion: ${s}" ranks the command first`, await waitFor(`/reduced motion: ${s}/i.test(document.querySelector('.pal-item')?.textContent ?? '')`, 4000), await js(`document.querySelector('.pal-item')?.textContent ?? ''`) as string)
    await key('Enter', 'Enter', 13); await sleep(200)
    await waitFor('!!document.querySelector(".dot-card")', 4000)
    return await js(`({ motion: document.documentElement.dataset.motion, card: getComputedStyle(document.querySelector('.dot-card')).transitionDuration })`) as { motion: string; card: string }
  }
  const fades = (d: string) => d.split(',').some(v => parseFloat(v) > 0)
  const pickVite = async () => {
    await click(btn.x, btn.y)
    await waitFor('!!document.querySelector(".theme-pop [data-accent=vite]")', 3000)
    // `now` right after the click (an instant switch has landed); the wipe starts a frame after the click (#578), so count it then
    return await js(`(async () => { const n = window.__vt.length; document.querySelector('.theme-pop [data-accent=vite]').click(); const now = document.documentElement.dataset.accent; await new Promise(r => requestAnimationFrame(() => setTimeout(r, 50))); return { now, vt: window.__vt.length - n } })()`) as { now: string; vt: number }
  }
  await open('/')
  await waitFor('!!document.querySelector(".dot-card")', 4000)
  const full = await js(`({ motion: document.documentElement.dataset.motion, card: getComputedStyle(document.querySelector('.dot-card')).transitionDuration })`) as { motion: string; card: string }
  // nothing asks to reduce, so the CSS's media fallback already shows full motion: no data-motion is written (#794)
  check('no reduce asked: no data-motion on <html> and the card border fades', full.motion === undefined && fades(full.card), JSON.stringify(full))
  const on = await motionCmd('on')
  check('⌘K "reduced motion: on" (OS no preference): data-motion="reduce" and CSS transitions drop to 0 s', on.motion === 'reduce' && !fades(on.card), JSON.stringify(on))
  const over = await pickVite()
  check('reduced motion (the ⌘K override): instant, no view transition', over.now === 'vite' && over.vt === 0, JSON.stringify(over))
  // the setting persists (dot480:motion) and is read before the first paint: a reload keeps "on" with no OS preference
  await open('/', { keep: true })
  const kept = await js(`({ motion: document.documentElement.dataset.motion, stored: localStorage.getItem('dot480:motion') })`) as { motion: string; stored: string | null }
  check('⌘K "reduced motion: on" survives a reload: data-motion="reduce" with no OS preference', kept.motion === 'reduce' && kept.stored === 'on', JSON.stringify(kept))
  await open('/', { reduce: true })
  const off = await motionCmd('off')
  check('⌘K "reduced motion: off" (OS reduce): data-motion="full" and the card border fades again', off.motion === 'full' && fades(off.card), JSON.stringify(off))
  const back = await pickVite()
  // with a transition the accent lands inside its callback, a moment after the click
  const landed = await waitFor(`document.documentElement.dataset.accent === 'vite'`, 3000)
  check('⌘K "reduced motion: off" (OS reduce): a pick runs the view transition again', back.vt >= 1 && landed, JSON.stringify(back))
  const sys = await motionCmd('system')
  const cleared = await js(`localStorage.getItem('dot480:motion')`)
  check('⌘K "reduced motion: system" removes the key and follows the OS again (reduce)', sys.motion === 'reduce' && cleared === null, JSON.stringify({ ...sys, cleared }))
}
