/** The theme picker probe's custom hue (T6), CONTRAST: MORE and `?hue=` links (scripts/site/theme-picker.ts). */
import { centreOf, check, click, copyLink, html, js, key, open, stored, waitFor, type Box } from './theme-picker-kit'

export async function customHueChecks(btn: Box): Promise<void> {
  // ── T6: the custom hue ──
  await open('/')
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop .theme-custom")', 3000)
  check('the custom swatch is the 8th option, a rim before any hue is set', await js(`(() => { const o = [...document.querySelectorAll('.theme-pop [role=option]')]; return o.length === 8 && o[7].classList.contains('theme-custom') && !!o[7].querySelector('.theme-disc--ring') })()`) === true)
  const cu = (await centreOf('.theme-pop .theme-custom'))!
  await click(cu.x, cu.y)
  check('a click picks custom at the current accent\'s hue (signal, 29°) and opens the hue slider', await waitFor(`document.documentElement.dataset.accent === 'custom' && !!document.getElementById('theme-custom') && !!document.querySelector('.theme-pop .theme-hue input')`, 6000) && await js(`document.querySelector('.theme-pop .theme-hue input').value`) === '29', String(await stored())?.slice(0, 80))
  const track = await js(`document.querySelectorAll('.theme-pop .theme-hue-track circle').length`)
  check('the slider track is 36 dots in their own generated colours', track === 36, String(track))
  const red0 = await js(`getComputedStyle(document.documentElement).getPropertyValue('--red').trim()`)
  // the range is a native control: set it as the browser would on a drag, then let the rAF apply it
  await js(`(() => { const i = document.querySelector('.theme-pop .theme-hue input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(i, '212'); i.dispatchEvent(new Event('input', { bubbles: true })) })()`)
  check('moving the slider re-generates the theme (the page --red changes, hue 212 is stored with its CSS)', await waitFor(`getComputedStyle(document.documentElement).getPropertyValue('--red').trim() !== ${JSON.stringify(red0)} && (localStorage.getItem('dot480:theme') || '').includes('"hue":212')`, 4000))
  const s1 = JSON.parse((await stored())!) as { accent: string; css: string }
  check('the stored custom theme scopes both schemes', s1.accent === 'custom' && s1.css.includes('[data-scheme="dark"][data-accent="custom"]') && s1.css.includes('[data-scheme="light"][data-accent="custom"]'))
  await open('/', { keep: true })
  check('a reload boots the custom hue before first paint (the boot script writes its style)', await html('accent') === 'custom' && await js(`!!document.getElementById('theme-custom')`) === true)
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop [data-accent=cobalt][role=option]")', 3000)
  await js(`document.querySelector('.theme-pop [data-accent=cobalt][role=option]').click()`)
  check('a preset pick leaves custom, and the stored hue stays for the custom swatch', await waitFor(`document.documentElement.dataset.accent === 'cobalt'`, 3000) && (await stored())?.includes('"hue":212') === true)
  await key('Escape', 'Escape', 27)

  // ── CONTRAST: MORE and ?hue= links (issue #34) ──
  const roles = () => js(`(() => { const c = getComputedStyle(document.documentElement); return ['--label', '--mute', '--dim', '--red-text', '--line', '--line-dot'].map(v => c.getPropertyValue(v).trim()).join(' ') })()`) as Promise<string>
  await open('/', { keep: true, more: true })
  const osRoles = await roles()
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop .theme-contrast")', 3000)
  check('contrast: under the OS prefers-contrast: more the switch shows ON · SYSTEM and is locked', await js(`(() => { const b = document.querySelector('.theme-pop .theme-contrast'); return b.getAttribute('role') === 'switch' && b.getAttribute('aria-checked') === 'true' && b.getAttribute('aria-disabled') === 'true' && b.textContent.includes('SYSTEM') })()`) === true)
  await key('Escape', 'Escape', 27)
  await js(`localStorage.setItem('dot480:share-theme', '1')`)
  await open('/', { keep: true })
  const plainRoles = await roles()
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop .theme-contrast")', 3000)
  check('contrast: off by default (aria-checked false, no data-contrast)', await js(`document.querySelector('.theme-pop .theme-contrast').getAttribute('aria-checked') === 'false' && !document.documentElement.dataset.contrast`) === true)
  await js(`document.querySelector('.theme-pop .theme-contrast').click()`)
  check('contrast: a click sets <html data-contrast="more"> and stores it with the theme', await waitFor(`document.documentElement.dataset.contrast === 'more' && (localStorage.getItem('dot480:theme') || '').includes('"contrast":"more"')`, 3000))
  const moreRoles = await roles()
  check('contrast: the switch gives the same roles and materials as the OS setting (dark_cobalt)', moreRoles === osRoles && moreRoles !== plainRoles, `${moreRoles} | os ${osRoles} | plain ${plainRoles}`)
  await key('Escape', 'Escape', 27)
  const conLink = await copyLink()
  check('contrast: a shared link carries ?theme=dark_cobalt&contrast=more', !!conLink && new URL(conLink).searchParams.get('theme') === 'dark_cobalt' && new URL(conLink).searchParams.get('contrast') === 'more', String(conLink))
  await open('/', { keep: true })
  check('contrast: a reload keeps it', await waitFor(`document.documentElement.dataset.contrast === 'more'`, 3000) && await roles() === moreRoles)
  await click(btn.x, btn.y)
  await waitFor('!!document.querySelector(".theme-pop .theme-contrast")', 3000)
  await js(`document.querySelector('.theme-pop .theme-contrast').click()`)
  check('contrast: a second click turns it off', await waitFor(`!document.documentElement.dataset.contrast && !(localStorage.getItem('dot480:theme') || '').includes('"contrast":')`, 3000) && await roles() === plainRoles)
  // a custom hue's link: ?scheme= + ?hue=, and a fresh profile opens the same theme
  await js(`document.querySelector('.theme-pop .theme-custom').click()`)
  await waitFor(`document.documentElement.dataset.accent === 'custom'`, 4000)
  await key('Escape', 'Escape', 27)
  // the wipe's end puts the page back under the mouse (still on THEME), and hover intent reopens the popover: let it end
  // before ⌘K, or the reopened popover closes the palette mid-command
  await waitFor(`!document.documentElement.classList.contains('theme-wipe')`, 4000)
  const sent = await js(`getComputedStyle(document.documentElement).getPropertyValue('--red').trim() + ' ' + getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`)
  const hueLink = await copyLink()
  check('hue: a custom theme\'s link carries ?scheme=dark&hue=212', !!hueLink && new URL(hueLink).searchParams.get('scheme') === 'dark' && new URL(hueLink).searchParams.get('hue') === '212' && !new URL(hueLink).searchParams.has('theme'), String(hueLink))
  const u = new URL(hueLink!)
  await open(`${u.pathname}${u.search}`)
  const got = await waitFor(`document.documentElement.dataset.accent === 'custom'`, 6000) && await js(`getComputedStyle(document.documentElement).getPropertyValue('--red').trim() + ' ' + getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()`)
  check('hue: the link opened in a fresh profile shows the same theme (accent and tinted bg), and stores nothing', got === sent && await stored() === null, `${got} vs ${sent}`)
  await open('/?hue=junk&scheme=light')
  check('hue: a junk ?hue= is ignored', await html('accent') === 'signal' && await html('scheme') === 'light')
}
