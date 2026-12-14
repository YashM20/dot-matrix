/**
 * ⌘K / Ctrl-K command palette: fuzzy search over actions, views, boards and cards. Keyboard-first
 * (↑ ↓ Home End, Enter runs, Esc closes) and an ARIA combobox: the input owns a listbox and points
 * at the highlighted option with `aria-activedescendant`, so focus never leaves the input. Rows sit under a heading per
 * group (Categories, Boards, Pages, Actions, Cards; ARIA groups named by it), each with one name, a quiet line for a board's blurb
 * and quiet meta at the right (#682). The scrim is a non-modal `<dialog>` (`useModal`, #352, #683): focus stays inside
 * and goes back to the opener on close. On phones it is a sheet, and a history entry while open, so Back closes it
 * (src/site/history.ts, #38).
 */
import { startTransition, useCallback, useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent, type ReactNode, type RefObject } from 'react'
import { byGroup, rank } from './fuzzy'
import { PALETTE_GROUP_HEAD, sortedPaletteItems, type CommandApi } from './api'
import { peekBlurbs, useBlurbs } from '../useBlurbs'
import { emptyPaletteResults, PALETTE_MAX_ROWS, peekEmptyPaletteResults } from './viewCache'
import { navStart, navStep } from './nav'
import { useSwipeDown } from '../../hooks/useSwipeDown'
import { TopLayer, useModal } from '../Modal'
import { flag } from '../../site/flags'
import { track } from '../../site/analytics'
import { sheetEntry } from '../../site/history'
import { lockScroll } from '../../site/scroll-lock'
import { isPro, subscribePro } from '../../site/pro'
import { forPlatform } from '../../site/keys'

function Highlight({ text, hits }: { text: string; hits: number[] }): ReactNode {
  if (!hits.length) return text
  const set = new Set(hits), out: ReactNode[] = []
  let run = '', inHit = false
  const flush = (k: number) => { if (run) out.push(inHit ? <mark key={k}>{run}</mark> : run); run = '' }
  for (let i = 0; i < text.length; i++) { const h = set.has(i); if (h !== inHit) { flush(i); inHit = h } run += text[i] }
  flush(text.length)
  return out
}

// touch: open on the list, not the keyboard (cached media queries avoid re-parsing on each open, #683)
const coarseMql = typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)') : null
const coarse = () => coarseMql?.matches ?? false
/** Where the palette is a bottom sheet (src/site/mobile/phone.css). */
const phoneMql = typeof window !== 'undefined' ? window.matchMedia('(max-width: 760px), (max-height: 500px) and (pointer: coarse)') : null
const MOD_K = forPlatform('Ctrl K')
const MID_ROWS = 15
const MAX_ROWS = PALETTE_MAX_ROWS

/** Touch swipe-down helper mounted only after frame 1 on touch/phone screens so desktop open skips its listeners (#683). */
function PhoneSheetBindings({ palRef, onClose }: { palRef: RefObject<HTMLDivElement | null>; onClose: () => void }) {
  useSwipeDown(palRef, onClose)
  return null
}

function BlurbLoader({ onLoad }: { onLoad: (b: Record<string, string>) => void }) {
  const m = useBlurbs()
  useEffect(() => { if (m) onLoad(m.boardBlurbs as Record<string, string>) }, [m, onLoad])
  return null
}

interface NavHandler {
  onKey: (e: KeyboardEvent) => void
  reset: () => void
}

/** Full grouped results, footer and live region: mounted right after frame 1 paints so the click frame stays minimal (#683). */
function PaletteBody({ api, hoveredCard, query, listId, base, palRef, touch, navRef, startKeys, onActiveId, onClose }: {
  api: CommandApi; hoveredCard?: string; query: string; listId: string; base: string
  palRef: RefObject<HTMLDivElement | null>; touch: boolean
  /** Arrow keys pressed before this list mounted: it starts where they lead (#726). */
  navRef: RefObject<NavHandler | null>; startKeys: readonly string[]; onActiveId: (id: string | undefined) => void; onClose: () => void
}) {
  const [limit, setLimit] = useState(MID_ROWS)
  const listRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const raf = requestAnimationFrame(() => startTransition(() => setLimit(MAX_ROWS)))
    return () => cancelAnimationFrame(raf)
  }, [])
  // Pro switched in the help sheet or another tab: the open list follows
  const pro = useSyncExternalStore(subscribePro, isPro, () => false)
  const items = useMemo(() => sortedPaletteItems(hoveredCard, pro), [hoveredCard, pro])
  const results = useMemo(() => (query.trim() ? byGroup(rank(items, query, MAX_ROWS)) : emptyPaletteResults(items)), [items, query])
  const [index, setIndex] = useState(() => navStart(startKeys, results.length))
  const [loadedBlurbs, setLoadedBlurbs] = useState<Record<string, string> | undefined>(() => peekBlurbs()?.boardBlurbs as Record<string, string> | undefined)
  const blurbs = loadedBlurbs ?? (peekBlurbs()?.boardBlurbs as Record<string, string> | undefined)
  const sel = Math.min(index, Math.max(0, results.length - 1))
  const shown = query.length > 0 || sel >= limit ? results : results.slice(0, limit)
  const optionId = useCallback((i: number) => `${base}-o${i}`, [base])
  const activeId = results.length ? optionId(sel) : undefined
  useEffect(() => { onActiveId(activeId) }, [activeId, onActiveId])

  const mounted = useRef(false)
  useEffect(() => {
    if (!mounted.current) { mounted.current = true; return }
    listRef.current?.querySelector(`[id="${CSS.escape(optionId(sel))}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel, optionId])

  const run = useCallback((i: number) => {
    const r = results[i]
    if (!r) return
    onClose()
    track('palette_command', { id: r.item.id })
    r.item.run(api)
  }, [api, onClose, results])

  useEffect(() => {
    navRef.current = {
      reset: () => setIndex(0),
      onKey: (e: KeyboardEvent) => {
        const step = navStep(e.key, e.ctrlKey, sel, results.length)
        if (step !== null) { e.preventDefault(); setIndex(step) }
        else if (e.key === 'Enter') { e.preventDefault(); run(sel) }
        else if (e.key === 'Escape') { e.preventDefault(); onClose() }
        else if (e.key === 'Tab') e.preventDefault()
      },
    }
    return () => { navRef.current = null }
  }, [navRef, onClose, results.length, run, sel])

  const sections: { group: keyof typeof PALETTE_GROUP_HEAD; rows: { row: (typeof shown)[number]; i: number }[] }[] = []
  shown.forEach((row, i) => {
    const last = sections[sections.length - 1], group = row.section as keyof typeof PALETTE_GROUP_HEAD
    if (last?.group === group) last.rows.push({ row, i }); else sections.push({ group, rows: [{ row, i }] })
  })
  return <>
    <div ref={listRef} id={listId} className={`pal-list${!query && limit < MAX_ROWS && results.length > MID_ROWS ? ' pal-list--growing' : ''}`} role="listbox" aria-label="Results" data-sheet-scroll>
      {sections.map(({ group, rows }) => {
        const headId = `${base}-${group}`
        return <div key={group} className="pal-sec" role="presentation">
          <div className="pal-head" id={headId} aria-hidden="true">{PALETTE_GROUP_HEAD[group]}</div>
          <div role="group" aria-labelledby={headId}>
            {rows.map(({ row: { item, hits }, i }) => {
              const id = optionId(i), blurb = item.blurb ?? (item.board && blurbs?.[item.board])
              // the name is the option's text (no aria-labelledby, so axe's label-content-name-mismatch holds): the
              // blurb, the meta and the key are hidden from it and describe the option instead
              const more = [blurb && `${id}-b`, item.meta && `${id}-m`, item.hint && `${id}-k`].filter(Boolean).join(' ')
              return <div key={item.id} id={id} role="option" aria-selected={i === sel} aria-describedby={more || undefined}
                className={`pal-item${i === sel ? ' pal-item--sel' : ''}`} onMouseMove={() => { if (i !== sel) setIndex(i) }} onMouseDown={e => e.preventDefault()} onClick={() => run(i)}>
                <span className="pal-main">
                  <span className="pal-text" id={`${id}-n`}>{hits.length ? <Highlight text={item.text} hits={hits} /> : item.text}</span>
                  {blurb && <span className="pal-sub" id={`${id}-b`} aria-hidden="true">{blurb}</span>}
                </span>
                {item.meta && <span className="pal-meta" id={`${id}-m`} aria-hidden="true">{item.meta}</span>}
                {item.hint && <kbd className="pal-hint" id={`${id}-k`} aria-hidden="true">{item.hint}</kbd>}
              </div>
            })}
          </div>
        </div>
      })}
      {!results.length && <div className="pal-empty" role="option" aria-selected="false" aria-disabled="true">No match. Try a board (“levels”), a card (“queen”) or an action (“{flag('xray') ? 'xray' : 'skin'}”).</div>}
    </div>
    {/* one quiet line of keys, words and no keycaps (#682): the rows' own keys keep theirs */}
    <footer className="pal-foot" aria-hidden="true"><span><b>↑ ↓</b> move</span><span><b>ENTER</b> run</span><span><b>ESC</b> close</span><span><b>`</b> dot shell</span></footer>
    <div className="sr-only" aria-live="polite">{results.length} results</div>
    {(touch || phoneMql?.matches) && <PhoneSheetBindings palRef={palRef} onClose={onClose} />}
    {!blurbs && <BlurbLoader onLoad={setLoadedBlurbs} />}
  </>
}

export function Palette({ api, hoveredCard, opener, deferFocus = false, onClose }: { api: CommandApi; hoveredCard?: string; opener?: HTMLElement | null; deferFocus?: boolean; onClose: () => void }) {
  const [query, setQuery] = useState('')
  const [full, setFull] = useState(false)
  const [startKeys, setStartKeys] = useState<readonly string[]>([])
  const palRef = useRef<HTMLDivElement>(null), navRef = useRef<NavHandler | null>(null)
  const base = useId()
  const listId = `${base}-l`, firstId = `${base}-o0`
  const [activeId, setActiveId] = useState<string | undefined>(firstId)
  const dialog = useModal(onClose, { modal: false, opener, deferFocus })
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  // Register phone Back history at mount so pressing Back before PaletteBody finishes mounting closes the palette (#726)
  useEffect(() => (phoneMql?.matches ? sheetEntry(() => close.current()) : undefined), [])
  useEffect(() => {
    let timer = 0, unlock: (() => void) | undefined
    const raf = requestAnimationFrame(() => {
      timer = window.setTimeout(() => {
        timer = 0
        unlock = lockScroll({ scrim: true })
        startTransition(() => setFull(true))
      }, 0)
    })
    return () => { cancelAnimationFrame(raf); if (timer) window.clearTimeout(timer); unlock?.() }
  }, [])
  const touch = coarse()
  const first = !full && !query.length ? (peekEmptyPaletteResults(isPro())?.[0] ?? null) : null
  const showFull = full || query.length > 0
  const onKey = (e: KeyboardEvent) => {
    if (navRef.current) { navRef.current.onKey(e); return }
    if (e.key === 'Escape') { e.preventDefault(); onClose() }
    else if (e.key === 'Enter' && first) { e.preventDefault(); onClose(); track('palette_command', { id: first.item.id }); first.item.run(api) }
    else if (e.key === 'Tab') e.preventDefault()
    // an arrow before the full list is in: it mounts now and starts from this key, so the key still moves the row (#726)
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setStartKeys(k => [...k, e.key]); setFull(true) }
  }
  return (
    <TopLayer>
      <dialog ref={dialog} open aria-modal="true" className="pal-backdrop" aria-label="Command menu" onPointerDown={e => { if (e.target === e.currentTarget) onClose() }}>
        <div ref={palRef} className={showFull ? 'pal pal--glass' : 'pal'} tabIndex={-1} data-autofocus={touch ? '' : undefined}>
          <div className="sheet-grab pal-grab" data-sheet-grab aria-hidden="true"><i /></div>
          <div className="pal-field">
            <span className="pal-prompt" aria-hidden="true">{MOD_K}</span>
            <input className="pal-input" data-autofocus={touch ? undefined : ''} role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list"
              aria-activedescendant={showFull ? activeId : first ? firstId : undefined} aria-label="Search boards, cards and actions"
              placeholder="Search boards, cards, actions…" value={query} onChange={e => { setQuery(e.target.value); navRef.current?.reset() }} onKeyDown={onKey} spellCheck={false} autoComplete="off" enterKeyHint="go" />
            <button type="button" className="pal-cancel" onClick={onClose}>CANCEL</button>
          </div>
          {showFull ? (
            <PaletteBody api={api} hoveredCard={hoveredCard} query={query} listId={listId} base={base} palRef={palRef} touch={touch} navRef={navRef} startKeys={startKeys} onActiveId={setActiveId} onClose={onClose} />
          ) : (
            <div id={listId} className="pal-list pal-list--growing" role="listbox" aria-label="Results" data-sheet-scroll>
              {first && (
                <div className="pal-sec" role="presentation">
                  <div className="pal-head" id={`${base}-${first.section}`} aria-hidden="true">{PALETTE_GROUP_HEAD[first.section as keyof typeof PALETTE_GROUP_HEAD]}</div>
                  <div role="group" aria-labelledby={`${base}-${first.section}`}>
                    <div id={firstId} role="option" aria-selected="true" className="pal-item pal-item--sel" onMouseDown={e => e.preventDefault()} onClick={() => { onClose(); track('palette_command', { id: first.item.id }); first.item.run(api) }}>
                      <span className="pal-main"><span className="pal-text" id={`${firstId}-n`}>{first.item.text}</span></span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </dialog>
    </TopLayer>
  )
}
