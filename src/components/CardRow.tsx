/**
 * The quiet row under a card (owner feedback, 2026-11-10; it replaces the ⋯ of #181): the card's name on the left (on ALL
 * its board after it); three small icon buttons on the right: open (a real link to the card's page), copy link and more,
 * each with the site's tooltip. The name is a link to the card's page too (#540), so a board's page carries every card's
 * name as link text; OPEN, which says the name, stays the row's keyboard and screen reader way in. The smallest
 * mono and `--mute` at rest, so the card stays the focus. MORE opens the card's menu under the row, never over the
 * card. The row sits outside the card's tree (a sibling in its grid slot), so the card's own pointer and keys
 * stay the card's; its actions reach the mounted card through `cardActs`. Copy link needs no card: it takes the
 * site's one path (`copyLink`, #353), so a card ALL hasn't mounted yet copies the same link as a mounted one.
 * The row is a toolbar with one Tab stop (#43): OPEN holds it at first, then whichever action was focused last, and
 * ← → Home End move between the actions (ALL's board link is one of them), so a grid of cards costs a stop per row.
 * A card a recent release added or reworked shows NEW or UPDATED on the left (#498, src/widgets/fresh.ts), and its
 * actions say it after the name ("Open Crest, new").
 */
import { useEffect, useId, useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject } from 'react'
import { useMenuPanel, warmMenuWiring, type MenuOpen } from '../hooks/useMenuButton'
import { useRoving } from '../hooks/useRoving'
import type { CardAction } from './xray/store'
import { cardActs, type CardActs } from './cardActs'
import { copyLink } from './copyLink'
import { CopiedIcon, LinkIcon, MoreIcon, OpenIcon } from './icons'
import { CardTagMark } from './CardTag'
import { cardTag, TAG_TEXT } from '../widgets/fresh'
import './CardRow.css'

export interface CardRowProps {
  /** The card's id (its slug). */
  id: string
  name: string
  /** The card page's path (`widgetPath`), passed in so a lazy view needn't import the routes module. */
  href: string
  /** Open the card's page in place (ALL); without it OPEN runs the card's own action (a view transition). */
  onOpen?: (id: string) => void
  /** The left side: the card's name, then this (ALL: the card's board, a link). Without it the row is only the
   * name and the actions (a board). */
  meta?: ReactNode
}

/** The menu: the widget page's wording (its MORE menu). Open and copy link are in the row itself; Copy link shows here
 * only while the card isn't mounted (the rest need it). Make wallpaper opens the lazy maker (#133). */
const MORE: [CardAction, string][] = [['png', 'Download PNG'], ['wallpaper', 'Make wallpaper'], ['link', 'Copy link'], ['remix', 'Remix in MAKE'], ['how', 'X-ray: how it works']]
const plain = (e: MouseEvent) => e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey
/** The row's actions: OPEN, LINK, MORE and (ALL) the board link; not MORE's menu items or the name (OPEN repeats it). */
const ACTS = ':scope > a, :scope > button, :scope > .dot-card-row-meta a:not(.dot-card-row-name)'
const ICON_OPEN = <OpenIcon />, ICON_LINK = <LinkIcon />, ICON_COPIED = <CopiedIcon />, ICON_MORE = <MoreIcon />

/** Mounted only while this card's MORE menu is open: keeps 287 closed rows on ALL free of menu effects and placement refs. */
function CardRowMenu({ id, name, open, btn, own, onPick, onClose }: {
  id: string; name: string; open: Exclude<MenuOpen, false>; btn: RefObject<HTMLButtonElement | null>
  own: CardActs | null; onPick: (a: CardAction) => void; onClose: (focus?: boolean) => void
}) {
  const menu = useMenuPanel(open, btn, onClose, id)
  const items = MORE.filter(([a]) => (a === 'link' ? !own : own) && (a !== 'how' || own?.xray) && (a !== 'remix' || own?.make))
  return <div {...menu} className="dot-card-menu" aria-label={`${name}: more`}>
    {items.map(([a, label]) => a === 'how'
      ? <button key={a} type="button" className="menu-row" tabIndex={-1} role="menuitemcheckbox" aria-checked={!!own?.xrOn} onClick={() => onPick(a)}>{label}</button>
      : <button key={a} type="button" className="menu-row" tabIndex={-1} role="menuitem" data-act={a} onClick={() => onPick(a)}>{label}</button>)}
  </div>
}

export function CardRow({ id, name, href, onOpen, meta }: CardRowProps) {
  const [menuOpen, setMenuOpen] = useState<MenuOpen>(false), opened = !!menuOpen
  const [own, setOwn] = useState<CardActs | null>(null)
  const menuId = useId()
  // LINK's confirmation: for as long as the site's "link copied" toast stays up (2.4 s), LINK's tooltip says "Copied"
  // and its icon is a check. It follows this click's own outcome; the toast (a polite live region) says it for screen
  // readers, and a copy that fails toasts "copy failed" with the link while LINK stays as it was
  const [copied, setCopied] = useState(0)
  useEffect(() => {
    if (!copied) return
    const t = window.setTimeout(() => setCopied(0), 2400)
    return () => window.clearTimeout(t)
  }, [copied])
  const row = useRef<HTMLDivElement>(null), moreBtn = useRef<HTMLButtonElement>(null)
  // initial tabIndex is declared in JSX (OPEN = 0, others = -1), avoiding 287 useLayoutEffect DOM queries on ALL mount
  const onFocus = (e: FocusEvent<HTMLDivElement>) => {
    const stops = [...(row.current?.querySelectorAll<HTMLElement>(ACTS) ?? [])]
    if (stops.includes(e.target)) for (const el of stops) el.tabIndex = el === e.target ? 0 : -1
  }
  const onKey = useRoving({ items: ACTS })
  // the card in the same slot (the row's previous sibling), and its actions once it is mounted
  const acts = () => cardActs(row.current?.parentElement?.querySelector<HTMLElement>(':scope > [data-xr-key]')?.dataset.xrKey)
  const run = (a: CardAction) => {
    if (a === 'link') return void copyLink(href, { card: id }).then(r => { if (r.outcome === 'copied') setCopied(c => c + 1) })
    acts()?.act(a)
  }
  const open = (e: MouseEvent) => {
    if (!plain(e)) return
    if (onOpen) { e.preventDefault(); onOpen(id) } else if (acts()) { e.preventDefault(); run('open') }
  }
  const closeMenu = (focus = true) => { setMenuOpen(false); if (focus) moreBtn.current?.focus({ preventScroll: true }) }
  const openMenu = (mode: Exclude<MenuOpen, false>) => { setOwn(acts() ?? null); setMenuOpen(mode) }
  const onMoreKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault(); e.stopPropagation()
    openMenu(e.key === 'ArrowUp' ? 'last' : 'first')
  }
  const tag = cardTag(id), said = tag ? `${name}, ${TAG_TEXT[tag].toLowerCase()}` : name
  const pick = (a: CardAction) => { closeMenu(true); run(a) }
  return <div ref={row} className={`dot-card-row${opened ? ' open' : ''}`} role="toolbar" aria-label={`${said}: actions`} onFocus={onFocus} onKeyDown={onKey}>
    {/* the name: a link for crawlers and the pointer, out of the Tab order and hidden from screen readers (OPEN says it); a
        press never focuses it (a focused aria-hidden node would be read with no name) */}
    <p className="dot-card-row-meta"><a className="dot-card-row-name" href={href} tabIndex={-1} aria-hidden="true" onMouseDown={e => e.preventDefault()} onClick={open}>{name}</a>{meta}{tag && <CardTagMark tag={tag} />}</p>
    <a className="dot-card-row-open" href={href} tabIndex={0} aria-label={`Open ${said}`} data-tip="Open" onClick={open}>{ICON_OPEN}</a>
    <button type="button" className={`dot-card-row-link${copied ? ' copied' : ''}`} tabIndex={-1} aria-label={`Copy link to ${name}`} data-tip={copied ? 'Copied' : 'Copy link'}
      onClick={() => run('link')}>{copied ? ICON_COPIED : ICON_LINK}</button>
    <button ref={moreBtn} type="button" className="dot-card-row-more" tabIndex={-1} aria-haspopup="menu" aria-expanded={opened} aria-controls={opened ? menuId : undefined}
      aria-label={`More for ${name}`} data-tip={opened ? undefined : 'More'} onKeyDown={onMoreKey} onPointerEnter={warmMenuWiring} onFocus={warmMenuWiring} onPointerDown={warmMenuWiring}
      onClick={() => { if (opened) setMenuOpen(false); else openMenu('first') }}>{ICON_MORE}</button>
    {menuOpen && <CardRowMenu id={menuId} name={name} open={menuOpen} btn={moreBtn} own={own} onPick={pick} onClose={closeMenu} />}
  </div>
}
